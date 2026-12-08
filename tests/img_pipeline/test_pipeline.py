"""Unit tests for batch state, resume, failure isolation and locking."""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from image_pipeline.config import BatchConfig
from image_pipeline.pipeline import BatchProcessor, discover_samples
from image_pipeline.state import (
    SampleLock,
    SampleLockBusy,
    atomic_write_bytes,
    read_jsonl,
    save_numpy_atomic,
)


def _make_dataset(root: Path, n_valid: int = 6, corrupt: bool = True) -> Path:
    input_dir = root / "input"
    input_dir.mkdir(parents=True)
    for i in range(n_valid):
        mode = "L" if i % 3 == 0 else ("RGBA" if i % 3 == 2 else "RGB")
        h, w = 40 + i * 8, 60 + i * 6
        if mode == "L":
            arr = np.full((h, w), i * 10, dtype=np.uint8)
        else:
            arr = np.zeros((h, w, 4 if mode == "RGBA" else 3), dtype=np.uint8)
            arr[..., 0] = i
        Image.fromarray(arr, mode).save(input_dir / f"img_{i:02d}.png")
    if corrupt:
        (input_dir / "broken.png").write_text("nonsense", encoding="utf-8")
        (input_dir / "empty.jpg").write_bytes(b"")
    return input_dir


def _config(input_dir: Path, output_dir: Path, **kwargs) -> BatchConfig:
    return BatchConfig(
        input_dir=input_dir,
        output_dir=output_dir,
        target_height=32,
        target_width=32,
        min_side=40,
        **kwargs,
    )


def test_config_rejects_impossible_crop_and_zero_std():
    with pytest.raises(ValueError):
        BatchConfig(
            input_dir=Path("in"), output_dir=Path("out"),
            target_height=100, target_width=100, min_side=50,
        )
    with pytest.raises(ValueError):
        BatchConfig(
            input_dir=Path("in"), output_dir=Path("out"),
            std=(0.0, 1.0, 1.0),
        )


def test_first_run_succeeds_and_isolates_failures(tmp_path):
    input_dir = _make_dataset(tmp_path)
    config = _config(input_dir, tmp_path / "out")
    result = BatchProcessor(config).run()

    assert result.processed == 6
    assert result.failed == 2
    assert len(result.failure_details) == 2
    assert {d["stage"] for d in result.failure_details} == {"load"}

    outputs = list((config.outputs_dir).glob("*.npy"))
    assert len(outputs) == 6
    for path in outputs:
        arr = np.load(path)
        assert arr.shape == (3, 32, 32)
        assert arr.dtype == np.float32
        assert np.isfinite(arr).all()

    manifest = json.loads(
        (config.state_dir / "manifest.json").read_text(encoding="utf-8")
    )
    assert manifest["counts"] == {
        "success": 6, "failed": 2, "total_discovered": 8
    }
    assert set(manifest["failure_ids"]) == {"broken", "empty"}


def test_rerun_skips_everything_and_is_byte_stable(tmp_path):
    input_dir = _make_dataset(tmp_path)
    config = _config(input_dir, tmp_path / "out")
    first = BatchProcessor(config).run()
    before = {
        p.name: p.read_bytes() for p in config.outputs_dir.glob("*.npy")
    }
    mtimes = {name: (config.outputs_dir / name).stat().st_mtime_ns
              for name in before}

    second = BatchProcessor(config).run()
    assert second.processed == 0
    assert second.failed == 0
    assert second.skipped_already_done == first.processed

    after = {p.name: p.read_bytes() for p in config.outputs_dir.glob("*.npy")}
    assert after == before
    for name, mtime in mtimes.items():
        assert (config.outputs_dir / name).stat().st_mtime_ns == mtime


def test_retry_failed_reprocesses_only_failures(tmp_path):
    input_dir = _make_dataset(tmp_path)
    config = _config(input_dir, tmp_path / "out")
    BatchProcessor(config).run()

    # Repair one of the corrupt files; retry-failed must pick it up while the
    # other failure stays failed and successes stay untouched.
    good_arr = np.zeros((48, 48, 3), dtype=np.uint8)
    Image.fromarray(good_arr, "RGB").save(input_dir / "broken.png")

    retry_cfg = _config(input_dir, tmp_path / "out", retry_failed=True)
    result = BatchProcessor(retry_cfg).run()
    assert result.processed == 1
    assert result.failed == 1
    assert result.skipped_already_done == 6

    manifest = json.loads(
        (config.state_dir / "manifest.json").read_text(encoding="utf-8")
    )
    assert manifest["counts"]["success"] == 7
    assert manifest["counts"]["failed"] == 1
    assert manifest["failure_ids"] == ["empty"]


def test_limit_stops_partway_and_resume_finishes(tmp_path):
    input_dir = _make_dataset(tmp_path, corrupt=False)
    config = _config(input_dir, tmp_path / "out", limit=3)
    first = BatchProcessor(config).run()
    assert first.processed == 3

    full_cfg = _config(input_dir, tmp_path / "out")
    second = BatchProcessor(full_cfg).run()
    assert second.processed == 3
    assert second.skipped_already_done == 3
    manifest = json.loads(
        (config.state_dir / "manifest.json").read_text(encoding="utf-8")
    )
    assert manifest["counts"]["success"] == 6


def test_different_seeds_change_outputs_same_seed_reproduces(tmp_path):
    input_dir = _make_dataset(tmp_path, corrupt=False)
    cfg_a = _config(input_dir, tmp_path / "out_a", run_seed=1)
    cfg_b = _config(input_dir, tmp_path / "out_b", run_seed=2)
    cfg_a2 = _config(input_dir, tmp_path / "out_a2", run_seed=1)
    BatchProcessor(cfg_a).run()
    BatchProcessor(cfg_b).run()
    BatchProcessor(cfg_a2).run()

    # Pick an RGB sample with spatial structure: constant grayscale inputs
    # are invariant under flip/color jitter, so they cannot distinguish seeds.
    name = "img_01.npy"
    a = np.load(cfg_a.outputs_dir / name)
    b = np.load(cfg_b.outputs_dir / name)
    a2 = np.load(cfg_a2.outputs_dir / name)
    assert not np.array_equal(a, b)
    assert np.array_equal(a, a2)


def test_sample_lock_mutual_exclusion_and_stale_adoption(tmp_path):
    locks = tmp_path / "locks"
    first = SampleLock(locks, "s1", stale_seconds=600)
    assert first.acquire() is True

    second = SampleLock(locks, "s1", stale_seconds=600)
    assert second.acquire() is False
    with pytest.raises(SampleLockBusy):
        with second:
            pass

    # A lock owned by a dead PID and older than the timeout is adoptable.
    stale = SampleLock(locks, "s2", stale_seconds=0.01)
    assert stale.acquire()
    owner = locks / "s2.lock" / "owner.json"
    owner.write_text('{"pid": 2147001, "created_at": 0}', encoding="utf-8")
    os.utime(owner, (1, 1))
    adopter = SampleLock(locks, "s2", stale_seconds=0.01)
    import time
    time.sleep(0.05)
    assert adopter.acquire() is True
    adopter.release()
    first.release()


def test_atomic_writes_never_leave_partial_targets(tmp_path):
    target = tmp_path / "data" / "file.bin"
    atomic_write_bytes(target, b"payload", tmp_path / "tmp")
    assert target.read_bytes() == b"payload"
    assert list((tmp_path / "tmp").glob("*")) == []

    arr = np.arange(12, dtype=np.float32).reshape(3, 4)
    npy_target = tmp_path / "data" / "arr.npy"
    save_numpy_atomic(npy_target, arr, tmp_path / "tmp")
    assert np.array_equal(np.load(npy_target), arr)
    assert list((tmp_path / "tmp").glob("*")) == []


def test_jsonl_journals_are_append_only(tmp_path):
    journal = tmp_path / "events.jsonl"
    for i in range(3):
        from image_pipeline.state import append_jsonl
        append_jsonl(journal, {"i": i})
    records = read_jsonl(journal)
    assert [r["i"] for r in records] == [0, 1, 2]
    assert read_jsonl(tmp_path / "missing.jsonl") == []


def test_threaded_workers_share_state_without_duplication(tmp_path):
    """Threads stand in for processes against the same file-based protocol."""
    input_dir = _make_dataset(tmp_path, corrupt=False)
    config = _config(input_dir, tmp_path / "out")

    outcomes: list = []

    def worker() -> None:
        outcomes.append(BatchProcessor(config).run())

    threads = [threading.Thread(target=worker) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    total_processed = sum(r.processed for r in outcomes)
    assert total_processed == 6
    assert sum(r.failed for r in outcomes) == 0
    assert len(list(config.outputs_dir.glob("*.npy"))) == 6

    journal = read_jsonl(config.state_dir / "success.jsonl")
    ids = [r["sample_id"] for r in journal]
    assert sorted(ids) == sorted(set(ids))
    manifest = json.loads(
        (config.state_dir / "manifest.json").read_text(encoding="utf-8")
    )
    assert manifest["counts"]["success"] == 6


def test_manifest_repairs_orphan_success_record(tmp_path):
    input_dir = _make_dataset(tmp_path, corrupt=False)
    config = _config(input_dir, tmp_path / "out")
    BatchProcessor(config).run()

    # Delete one output but keep its success journal line; the manifest must
    # stop counting it as a success.
    victim = next(config.outputs_dir.glob("*.npy"))
    victim.unlink()
    from image_pipeline.pipeline import rebuild_manifest
    manifest = rebuild_manifest(config)
    assert manifest["counts"]["success"] == 5

    # A fresh run recomputes the missing sample and reconciles back to 6.
    result = BatchProcessor(config).run()
    assert result.processed == 1
    manifest = json.loads(
        (config.state_dir / "manifest.json").read_text(encoding="utf-8")
    )
    assert manifest["counts"]["success"] == 6


def test_discover_samples_is_sorted_and_id_stable(tmp_path):
    input_dir = _make_dataset(tmp_path)
    config = _config(input_dir, tmp_path / "out")
    samples = discover_samples(config)
    ids = [sid for sid, _ in samples]
    assert ids == sorted(ids)
    assert all("/" not in sid and "\\" not in sid for sid in ids)
