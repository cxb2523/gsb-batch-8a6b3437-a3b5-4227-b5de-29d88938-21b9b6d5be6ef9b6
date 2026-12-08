"""On-disk state: per-sample locks, atomic writes and JSONL journals.

All concurrency control is file based so it works across processes on
Windows as well as POSIX:

* a sample lock is a directory created with :func:`os.mkdir`, which fails
  atomically if another process got there first;
* every output goes first to a unique temp file and is then moved into place
  with :func:`os.replace`, so readers never observe a half-written result;
* success/failure state is append-only JSONL, and the aggregate manifest is
  rebuilt under a short-lived global lock at the end of each run.
"""

from __future__ import annotations

import json
import os
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

import numpy as np
import psutil

_OWNER_FILE = "owner.json"
# Suffix used when a lock is detached: on Windows an rmdir of a freshly
# emptied directory can transiently fail while another process is probing it,
# so release first atomically renames the lock aside and then best-effort
# removes it; tombstones are swept up by later acquire() calls.
_TOMBSTONE_SUFFIX = ".released"
# Two-layer locking:
#   * within one process, a per-path threading.Lock serializes threads (file
#     system directory locks cannot tell threads sharing a PID apart, and
#     Windows directory renames race under concurrent access);
#   * across processes, the atomic mkdir directory lock still provides
#     mutual exclusion plus stale-lock adoption after a crash.
_LOCAL_LOCKS_GUARD = threading.Lock()
_LOCAL_LOCKS: dict[str, threading.RLock] = {}


def _local_lock_for(path: Path) -> threading.RLock:
    key = str(Path(path).resolve())
    with _LOCAL_LOCKS_GUARD:
        lock = _LOCAL_LOCKS.get(key)
        if lock is None:
            lock = threading.RLock()
            _LOCAL_LOCKS[key] = lock
        return lock


def _pid_alive(pid: int) -> bool:
    if pid == os.getpid():
        return True
    try:
        return psutil.Process(pid).is_running()
    except (psutil.NoSuchProcess, psutil.AccessDenied, ValueError):
        return False


def _rmtree_quiet(path: Path) -> None:
    """Remove a directory tree, tolerating transient Windows sharing errors."""
    for attempt in range(5):
        try:
            for child in path.iterdir():
                child.unlink(missing_ok=True)
            path.rmdir()
            return
        except FileNotFoundError:
            return
        except OSError:
            # Antivirus/indexer or a concurrent stat can briefly hold the
            # directory. The tombstone sweep will reclaim it later.
            time.sleep(0.02 * (attempt + 1))


class SampleLockBusy(Exception):
    """Raised when a sample lock is held by another, still-running process."""


class SampleLock:
    """Cross-process, per-sample directory lock.

    Acquire is a single atomic :func:`os.mkdir`. A stale lock (owner process
    gone, or older than the configured timeout even if the PID was recycled)
    can be adopted instead of blocking forever after a crash.
    """

    def __init__(self, locks_dir: Path, sample_id: str, stale_seconds: float):
        self.path = Path(locks_dir) / f"{sample_id}.lock"
        self.sample_id = sample_id
        self.stale_seconds = stale_seconds
        self._held = False
        self._local = _local_lock_for(self.path)

    def acquire(self) -> bool:
        """Return True if acquired, False if a live owner still holds it."""
        # Non-blocking in-process gate first. Threads sharing this PID can
        # never hold the same sample lock concurrently, eliminating both the
        # same-PID stale-adoption race and Windows rename collisions.
        if not self._local.acquire(blocking=False):
            return False
        try:
            return self._acquire_fs_lock()
        except BaseException:
            self._local.release()
            raise

    def _acquire_fs_lock(self) -> bool:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._sweep_tombstones()
        try:
            os.mkdir(self.path)
        except FileExistsError:
            if not self._is_stale():
                return False
            # Adopt an abandoned lock from a crashed/killed *process*. Local
            # threads are already excluded by the in-process gate above.
            _rmtree_quiet(self.path)
            try:
                os.mkdir(self.path)
            except FileExistsError:
                return False
        owner = {"pid": os.getpid(), "created_at": time.time()}
        (self.path / _OWNER_FILE).write_text(
            json.dumps(owner), encoding="utf-8"
        )
        self._held = True
        return True

    def release(self) -> None:
        # Only the owner that acquired the lock may release it.
        if not self._held:
            return
        self._held = False
        # Detach atomically (rename) before removing: a process in another
        # PID then never observes a half-deleted lock, while local threads
        # are already serialized by the in-process gate.
        tombstone = self.path.with_name(
            f"{self.path.name}.{os.getpid()}.{os.urandom(4).hex()}"
            f"{_TOMBSTONE_SUFFIX}"
        )
        try:
            os.rename(self.path, tombstone)
        except FileNotFoundError:
            self._local.release()
            return
        except OSError:
            _rmtree_quiet(self.path)
            self._local.release()
            return
        _rmtree_quiet(tombstone)
        self._local.release()

    def _sweep_tombstones(self) -> None:
        for stale in self.path.parent.glob(f"{self.path.name}*{_TOMBSTONE_SUFFIX}"):
            _rmtree_quiet(stale)

    def _is_stale(self) -> bool:
        owner_file = self.path / _OWNER_FILE
        try:
            age = time.time() - owner_file.stat().st_mtime
            owner = json.loads(owner_file.read_text(encoding="utf-8"))
            pid = int(owner.get("pid", -1))
        except (FileNotFoundError, json.JSONDecodeError, OSError, ValueError):
            # A lock directory without a usable owner file is treated as stale.
            return True
        # Both conditions are required:
        # * a fresh lock is never stale even if its PID looks dead;
        # * an aged lock whose owner is still alive is still held -- this is
        #   essential for threads inside one process (same PID), which would
        #   otherwise steal each other's locks.
        if age < self.stale_seconds:
            return False
        return not _pid_alive(pid)

    def __enter__(self) -> "SampleLock":
        if not self.acquire():
            raise SampleLockBusy(self.sample_id)
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.release()


def atomic_write_bytes(target: Path, data: bytes, tmp_dir: Path) -> None:
    """Write ``data`` to a unique temp file, then atomically replace target."""
    target = Path(target)
    tmp_dir = Path(tmp_dir)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = tmp_dir / f".{target.name}.{os.getpid()}.{os.urandom(6).hex()}.tmp"
    try:
        with open(tmp_path, "wb") as fh:
            fh.write(data)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_path, target)
    finally:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass


def atomic_write_json(target: Path, payload: Any, tmp_dir: Path) -> None:
    atomic_write_bytes(
        Path(target),
        json.dumps(payload, indent=2, sort_keys=True).encode("utf-8"),
        tmp_dir,
    )


def save_numpy_atomic(target: Path, array: np.ndarray, tmp_dir: Path) -> None:
    """Stage a ``.npy`` file in tmp and move it into place atomically."""
    tmp_dir = Path(tmp_dir)
    tmp_dir.mkdir(parents=True, exist_ok=True)
    tmp_path = tmp_dir / f".{target.name}.{os.getpid()}.{os.urandom(6).hex()}.npy"
    try:
        with open(tmp_path, "wb") as fh:
            np.save(fh, np.ascontiguousarray(array))
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_path, Path(target))
    finally:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass


def append_jsonl(path: Path, record: dict) -> None:
    """Append one JSON record atomically under a cross-process lock.

    A plain ``open(..., "a")`` from two processes can interleave bytes on
    Windows, producing unparseable lines. The append is serialized with a
    per-journal lock and the write is flushed/fsync'd before release.
    """
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    line = json.dumps(record, sort_keys=True) + "\n"
    journal_lock = SampleLock(
        path.parent, f".{path.name}.append", stale_seconds=30.0
    )
    # Spin briefly; journal appends are microseconds, so contention clears
    # almost immediately. Stale locks from a crashed writer self-heal.
    deadline = time.time() + 35.0
    while not journal_lock.acquire():
        if time.time() > deadline:
            raise TimeoutError(f"could not acquire journal lock for {path}")
        time.sleep(0.02)
    try:
        with open(path, "a", encoding="utf-8") as fh:
            fh.write(line)
            fh.flush()
            os.fsync(fh.fileno())
    finally:
        journal_lock.release()


def read_jsonl(path: Path) -> list[dict]:
    """Read a JSONL journal, tolerating a trailing partial line.

    A crash mid-append can leave one truncated final line; complete lines are
    always returned so a recovered run never loses its whole journal.
    """
    path = Path(path)
    if not path.exists():
        return []
    records: list[dict] = []
    with open(path, "r", encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                records.append(json.loads(line))
            except json.JSONDecodeError:
                # Partial final line from an interrupted append. Ignore it;
                # the owning sample will simply be retried on the next run.
                continue
    return records


@contextmanager
def global_state_lock(locks_dir: Path, stale_seconds: float) -> Iterator[None]:
    """Short-lived lock guarding the aggregate manifest rebuild.

    Uses the same stale-adoption rule as sample locks instead of spinning:
    a manifest lock that is fresh and owned by a live process is treated as
    contention, and the caller skips rebuilding (the owner's manifest is
    equally valid). This avoids deadlocks when several workers finish at
    once, including threads inside one process.
    """
    lock = SampleLock(locks_dir, "__manifest__", stale_seconds)
    acquired = lock.acquire()
    try:
        yield acquired
    finally:
        if acquired:
            lock.release()
