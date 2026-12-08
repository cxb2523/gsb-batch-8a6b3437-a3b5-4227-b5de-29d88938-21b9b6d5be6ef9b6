"""Resumable, concurrency-safe batch driver.

Guarantees:

* one bad image never aborts the batch -- the exception is captured and the
  sample is appended to ``state/failures.jsonl``;
* completed outputs are reused on rerun (only missing / previously failed
  samples are processed, depending on ``retry_failed``);
* two processes pointed at the same output directory work on disjoint
  samples thanks to per-sample locks, never overwrite each other's results,
  and never mark each other's samples as failures;
* only one image is held in memory at a time and every per-sample object is
  released before the next iteration, so repeated rounds do not grow memory.
"""

from __future__ import annotations

import os
import time
import tracemalloc
import uuid
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import psutil

from image_pipeline.config import BatchConfig
from image_pipeline.state import (
    SampleLock,
    SampleLockBusy,
    append_jsonl,
    atomic_write_json,
    global_state_lock,
    read_jsonl,
    save_numpy_atomic,
)
from image_pipeline.transforms import (
    TransformError,
    sample_rng,
    to_rgb_uint8,
    resize_min_side,
    horizontal_flip,
    brightness_contrast,
    rotate,
    center_crop,
    normalize,
    load_image_rgb,
)

SUCCESS_JOURNAL = "success.jsonl"
FAILURE_JOURNAL = "failures.jsonl"
MANIFEST_FILE = "manifest.json"


@dataclass
class BatchResult:
    """Outcome of one batch invocation (not the whole shared directory)."""

    processed: int = 0
    failed: int = 0
    skipped_already_done: int = 0
    skipped_known_failure: int = 0
    skipped_locked: int = 0
    failure_details: list[dict] = field(default_factory=list)
    elapsed_seconds: float = 0.0
    rss_start_mb: float = 0.0
    rss_end_mb: float = 0.0
    tracemalloc_peak_mb: float = 0.0

    def as_dict(self) -> dict:
        return {
            "processed": self.processed,
            "failed": self.failed,
            "skipped_already_done": self.skipped_already_done,
            "skipped_known_failure": self.skipped_known_failure,
            "skipped_locked": self.skipped_locked,
            "elapsed_seconds": round(self.elapsed_seconds, 4),
            "rss_start_mb": round(self.rss_start_mb, 3),
            "rss_end_mb": round(self.rss_end_mb, 3),
            "tracemalloc_peak_mb": round(self.tracemalloc_peak_mb, 3),
            "failure_details": self.failure_details,
        }


def discover_samples(config: BatchConfig) -> list[tuple[str, Path]]:
    """Return deterministically ordered ``(sample_id, path)`` pairs.

    The scan is a single sorted :func:`pathlib.Path.rglob` walk; nothing is
    loaded into memory besides the path list, so discovery cost is flat even
    for large batches.
    """
    input_dir = Path(config.input_dir)
    if not input_dir.is_dir():
        raise FileNotFoundError(f"input directory not found: {input_dir}")

    exts = tuple(e.lower() for e in config.extensions)
    samples: list[tuple[str, Path]] = []
    for path in sorted(input_dir.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in exts:
            continue
        rel = path.relative_to(input_dir)
        sample_id = str(rel).replace("\\", "/").replace("/", "__")
        # Strip the suffix for a cleaner id while staying unique per path.
        sample_id = sample_id[: -len(path.suffix)] if path.suffix else sample_id
        samples.append((sample_id, path))
    return samples


def _load_record_ids(state_dir: Path, journal: str) -> set[str]:
    return {str(rec["sample_id"]) for rec in read_jsonl(state_dir / journal)}


def _failure_snapshot(state_dir: Path) -> dict[str, float]:
    """Latest failure timestamp per sample at invocation start."""
    latest: dict[str, float] = {}
    for rec in read_jsonl(state_dir / FAILURE_JOURNAL):
        sid = str(rec.get("sample_id"))
        latest[sid] = max(latest.get(sid, 0.0), float(rec.get("time", 0.0)))
    return latest


def _should_skip_under_lock(
    config: BatchConfig,
    sample_id: str,
    snapshot: dict[str, float],
    self_run_id: str,
    state_dir: Path,
) -> bool:
    """Decide under the sample lock whether this sample still needs work.

    The decision uses only two facts:

    * ``snapshot`` -- failure timestamps per sample captured before this
      invocation started; these are *historical* failures;
    * the live journal -- which may contain records added by this run or by
      a concurrently running worker.

    Rules:

    * non-retry mode: any live failure record (historical or written by a
      concurrent worker) means the sample is already accounted for -- skip;
    * retry mode: historical failures are re-attempted. A failure that is
      either absent from our snapshot (cold-start concurrent write) or newer
      than the snapshot timestamp, and written by a different run, means a
      concurrent worker just handled it -- skip.
    """
    records = [
        rec
        for rec in read_jsonl(state_dir / FAILURE_JOURNAL)
        if str(rec.get("sample_id")) == sample_id
    ]
    if not records:
        return False

    def _is_foreign(rec: dict) -> bool:
        return bool(rec.get("run_id")) and str(rec.get("run_id")) != self_run_id

    if not config.retry_failed:
        return True

    for rec in records:
        if not _is_foreign(rec):
            continue
        baseline = snapshot.get(sample_id)
        # Cold start (no historical failure at all) or a record newer than
        # the historical one => a concurrent worker owns this attempt.
        if baseline is None or float(rec.get("time", 0.0)) > baseline:
            return True
    return False


def _is_sample_done(config: BatchConfig, sample_id: str) -> bool:
    """Disk-truth check: a sample is done only when journal + valid output
    file both exist. Re-read under the lock so concurrent workers in the same
    process observe each other's freshly journaled results."""
    output = _output_path(config, sample_id)
    if not output.exists():
        return False
    if sample_id not in _load_record_ids(config.state_dir, SUCCESS_JOURNAL):
        return False
    try:
        _verify_output(output, config)
    except (OSError, ValueError):
        return False
    return True


def _output_path(config: BatchConfig, sample_id: str) -> Path:
    return config.outputs_dir / f"{sample_id}.npy"


def process_single(
    config: BatchConfig, sample_id: str, source: Path
) -> np.ndarray:
    """Run the transform chain for one sample (pure, deterministic).

    Stages are invoked individually (rather than via ``TransformChain.apply``)
    so a failure carries the exact stage name into the failure journal.
    """
    rng = sample_rng(sample_id, config.run_seed)
    raw = load_image_rgb(source)
    x = to_rgb_uint8(raw, config.background)
    x = resize_min_side(x, config.min_side)
    x = horizontal_flip(x, rng, config.flip_prob)
    x = brightness_contrast(x, rng, config.brightness, config.contrast)
    x = rotate(x, rng, config.max_rotation, config.background)
    x = center_crop(x, config.target_height, config.target_width)
    return normalize(x, config.mean, config.std)


def _verify_output(path: Path, config: BatchConfig) -> None:
    """Re-open a finished result and assert the full output contract."""
    array = np.load(path, mmap_mode="r")
    if array.dtype != np.float32:
        raise ValueError(f"dtype={array.dtype}, expected float32")
    if tuple(array.shape) != config.output_shape:
        raise ValueError(f"shape={array.shape}, expected {config.output_shape}")
    if not np.isfinite(np.asarray(array)).all():
        raise ValueError("output contains NaN or Inf")


def rebuild_manifest(config: BatchConfig) -> dict:
    """Reconcile journals and outputs on disk into one aggregate manifest.

    Runs under the global manifest lock. A sample counts as successful only
    when its journal record *and* a valid output file both exist. Failure
    records of samples that later succeeded are ignored, so retried samples
    never linger in the failed set.
    """
    state_dir = config.state_dir
    success_records = read_jsonl(state_dir / SUCCESS_JOURNAL)
    failure_records = read_jsonl(state_dir / FAILURE_JOURNAL)

    verified_success: list[dict] = []
    for rec in success_records:
        out_path = _output_path(config, str(rec["sample_id"]))
        if not out_path.exists():
            continue
        try:
            _verify_output(out_path, config)
        except (OSError, ValueError) as exc:
            failure_records.append(
                {
                    "sample_id": rec["sample_id"],
                    "stage": "verify",
                    "error": str(exc),
                    "pid": None,
                    "time": rec.get("time"),
                }
            )
            continue
        verified_success.append(rec)

    success_ids = {str(rec["sample_id"]) for rec in verified_success}
    latest_failure: dict[str, dict] = {}
    for rec in failure_records:
        sid = str(rec["sample_id"])
        if sid not in success_ids:
            latest_failure[sid] = rec  # journals are append ordered

    manifest = {
        "config": config.to_dict(),
        "output_shape": list(config.output_shape),
        "dtype": "float32",
        "channel_order": "RGB",
        "normalization": {"mean": list(config.mean), "std": list(config.std)},
        "counts": {
            "success": len(success_ids),
            "failed": len(latest_failure),
            "total_discovered": len(discover_samples(config)),
        },
        "success_ids": sorted(success_ids),
        "failure_ids": sorted(latest_failure),
        "failures": sorted(latest_failure.values(), key=lambda r: str(r["sample_id"])),
        "updated_at": time.time(),
    }
    atomic_write_json(state_dir / MANIFEST_FILE, manifest, config.tmp_dir)
    return manifest


class BatchProcessor:
    """Drives one pass over the input directory against shared on-disk state."""

    def __init__(self, config: BatchConfig):
        self.config = config
        config.outputs_dir.mkdir(parents=True, exist_ok=True)
        config.state_dir.mkdir(parents=True, exist_ok=True)
        config.locks_dir.mkdir(parents=True, exist_ok=True)
        config.tmp_dir.mkdir(parents=True, exist_ok=True)
        self._sweep_staging()

    def _sweep_staging(self) -> None:
        """Remove temp files left by a process killed mid-write.

        A staged file never reaches ``outputs/`` unless the atomic
        :func:`os.replace` completes, so anything still in ``tmp/`` at startup
        is an incomplete artifact and is safe to delete. This keeps the
        staging directory bounded across kill/restart cycles.
        """
        for child in self.config.tmp_dir.iterdir():
            try:
                if child.is_file():
                    child.unlink(missing_ok=True)
            except OSError:
                # A file still locked by another live worker is left alone;
                # it will be reclaimed on a later start.
                pass

    def run(self) -> BatchResult:
        config = self.config
        result = BatchResult()
        process = psutil.Process()
        result.rss_start_mb = process.memory_info().rss / (1024 * 1024)
        tracemalloc.start()
        started = time.time()

        known_success = _load_record_ids(config.state_dir, SUCCESS_JOURNAL)
        known_failures = _load_record_ids(config.state_dir, FAILURE_JOURNAL)
        # Failure state as it existed before this invocation. Used to tell
        # historical failures (retriable) apart from records a concurrent
        # worker writes while we are running.
        failure_snapshot = _failure_snapshot(config.state_dir)
        # Unique per invocation; used to ignore our own journaled records.
        run_id = uuid.uuid4().hex
        # Samples this invocation has already attempted (success or failure).
        # Multi-pass lock retries must not reprocess them, which would both
        # duplicate work and inflate failure counts in retry storms.
        attempted: set[str] = set()
        # Counter de-duplication across passes: a sample must contribute to a
        # "skipped" counter at most once even though it is re-scanned on every
        # pass while waiting for a contended lock to clear.
        counted_done: set[str] = set()
        counted_known_failure: set[str] = set()
        counted_locked: set[str] = set()

        # Bounded multi-pass scan: samples whose lock is held by another live
        # worker are revisited on the next pass instead of being dropped, so
        # a sample can never end up unaccounted for after a concurrent storm.
        max_passes = 8
        try:
            for _ in range(max_passes):
                locked_this_pass: list[tuple[str, Path]] = []
                for sample_id, source in discover_samples(config):
                    if _is_sample_done(config, sample_id):
                        if sample_id not in counted_done:
                            counted_done.add(sample_id)
                            result.skipped_already_done += 1
                        continue
                    if sample_id in known_failures and not config.retry_failed:
                        if sample_id not in counted_known_failure:
                            counted_known_failure.add(sample_id)
                            result.skipped_known_failure += 1
                        continue
                    # The limit bounds successful work only; failures must not
                    # consume the budget, otherwise a batch of bad early files
                    # would stop the run before any good sample is produced.
                    if (
                        config.limit is not None
                        and result.processed >= config.limit
                    ):
                        break

                    status = self._process_one(
                        sample_id,
                        source,
                        known_success,
                        known_failures,
                        failure_snapshot,
                        run_id,
                        attempted,
                        counted_done,
                        counted_known_failure,
                        counted_locked,
                        result,
                    )
                    if status == "locked":
                        locked_this_pass.append((sample_id, source))

                # A pass with no contention means every reachable sample has
                # a terminal state; further passes would do nothing.
                if not locked_this_pass:
                    break
                # On the next pass only the contended samples are retried;
                # re-discovery still happens so newly finished ones are seen.
                time.sleep(0.05)
        finally:
            _, peak = tracemalloc.get_traced_memory()
            tracemalloc.stop()
            result.tracemalloc_peak_mb = peak / (1024 * 1024)
            result.rss_end_mb = process.memory_info().rss / (1024 * 1024)
            result.elapsed_seconds = time.time() - started

        with global_state_lock(
            config.locks_dir, config.stale_lock_seconds
        ) as acquired:
            if acquired:
                rebuild_manifest(self.config)
            # If another worker holds the manifest lock, its rebuild covers
            # our journaled records too (journals are shared append-only
            # files), so skipping our own rebuild is safe.
        return result

    def _process_one(
        self,
        sample_id: str,
        source: Path,
        known_success: set[str],
        known_failures: set[str],
        failure_snapshot: dict[str, float],
        run_id: str,
        attempted: set[str],
        counted_done: set[str],
        counted_known_failure: set[str],
        counted_locked: set[str],
        result: BatchResult,
    ) -> str:
        """Handle one sample. Returns a terminal-ish status string.

        ``"locked"`` means another live worker owns it and the caller should
        retry on a later pass; all other statuses are final for this run.
        """
        # Already attempted by this invocation in an earlier pass: its result
        # is journaled, so never reprocess within the same run.
        if sample_id in attempted:
            return "already-attempted"
        config = self.config
        lock = SampleLock(
            config.locks_dir, sample_id, config.stale_lock_seconds
        )
        try:
            acquired = lock.acquire()
        except SampleLockBusy:
            acquired = False
        if not acquired:
            # Another live process owns this sample. Do NOT journal a
            # failure -- its outcome belongs to the owning process.
            if sample_id not in counted_locked:
                counted_locked.add(sample_id)
                result.skipped_locked += 1
            return "locked"

        array = None
        try:
            # Re-check under the lock against disk truth: another worker
            # (including another thread in this process) may have finished
            # the sample after our initial snapshot.
            if _is_sample_done(config, sample_id):
                if sample_id not in counted_done:
                    counted_done.add(sample_id)
                    result.skipped_already_done += 1
                return "done"
            # Refresh the failure journal under the lock using the
            # mode-aware rule: historical vs concurrent failures are
            # distinguished so retry semantics and exactly-once accounting
            # in concurrent storms both hold.
            if _should_skip_under_lock(
                config,
                sample_id,
                failure_snapshot,
                run_id,
                config.state_dir,
            ):
                if sample_id not in counted_known_failure:
                    counted_known_failure.add(sample_id)
                    result.skipped_known_failure += 1
                return "skipped"

            # Mark before doing the work so a later pass in this same run
            # never reprocesses the sample even if the attempt raises.
            attempted.add(sample_id)
            array = process_single(config, sample_id, source)
            if tuple(array.shape) != config.output_shape:
                raise TransformError(
                    "verify",
                    f"output shape {array.shape} != {config.output_shape}",
                )
            if not np.isfinite(array).all():
                raise TransformError("verify", "non-finite output values")

            target = _output_path(config, sample_id)
            save_numpy_atomic(target, array, config.tmp_dir)
            _verify_output(target, config)
            append_jsonl(
                config.state_dir / SUCCESS_JOURNAL,
                {
                    "sample_id": sample_id,
                    "source": str(source),
                    "shape": list(array.shape),
                    "run_seed": config.run_seed,
                    "run_id": run_id,
                    "pid": os.getpid(),
                    "time": time.time(),
                },
            )
            known_success.add(sample_id)
            result.processed += 1
            return "processed"
        except Exception as exc:  # per-sample isolation; keep the batch going
            stage = getattr(exc, "stage", exc.__class__.__name__)
            record = {
                "sample_id": sample_id,
                "source": str(source),
                "stage": stage,
                "error": str(exc),
                "run_seed": config.run_seed,
                "run_id": run_id,
                "pid": os.getpid(),
                "time": time.time(),
            }
            append_jsonl(config.state_dir / FAILURE_JOURNAL, record)
            known_failures.add(sample_id)
            result.failed += 1
            result.failure_details.append(record)
            return "failed"
        finally:
            lock.release()
            # Drop the per-sample array explicitly so no accidental reference
            # chain keeps image memory alive across rounds.
            array = None
