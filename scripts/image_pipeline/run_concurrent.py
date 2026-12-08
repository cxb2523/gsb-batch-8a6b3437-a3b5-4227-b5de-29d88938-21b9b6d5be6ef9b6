"""Terminal harness: concurrent batch submissions against one output dir.

Two (then three) independent ``python -m image_pipeline.cli run`` processes
are launched simultaneously with the *same* input and output directories.
Assertions:

* every valid sample is processed exactly once overall;
* the processes never clobber each other -- no partial/temp outputs remain,
  no sample appears in both success and failure sets;
* a process that loses a lock records the sample as "locked", not "failed";
* rerunning after the storm finds everything already done (zero work).
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

# Bootstrap imports before any sibling-module import (python -I strips paths).
sys.path.insert(0, str(Path(__file__).resolve().parent))

from harness_common import (
    REPO_ROOT,
    RUNS_ROOT,
    check_output_spec,
    load_manifest,
    parse_result,
    run_cli,
)
from generate_dataset import generate

EXPECTED_SHAPE = (3, 224, 224)


def _launch(input_dir: Path, output_dir: Path, extra: list[str] | None = None):
    bootstrap = REPO_ROOT / "scripts" / "image_pipeline" / "cli_bootstrap.py"
    cmd = [
        sys.executable, "-I", str(bootstrap), "run",
        "--input", str(input_dir),
        "--output", str(output_dir),
        "--seed", "1234",
        *(extra or []),
    ]
    import os
    env = dict(os.environ)
    env["PYTHONPATH"] = str(REPO_ROOT)
    return subprocess.Popen(
        cmd, cwd=str(REPO_ROOT), env=env,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
    )


def _drain(proc) -> dict:
    stdout, stderr = proc.communicate(timeout=300)
    if proc.returncode != 0 and not stdout.strip():
        raise AssertionError(f"worker failed: {stderr}")
    from json import JSONDecoder
    result, _ = JSONDecoder().raw_decode(stdout.lstrip())
    result["_stderr"] = stderr
    return result


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--workdir", type=Path, default=RUNS_ROOT / "concurrent")
    parser.add_argument("--count", type=int, default=48)
    args = parser.parse_args()

    workdir: Path = args.workdir
    if workdir.exists():
        shutil.rmtree(workdir)
    input_dir = workdir / "input"
    output_dir = workdir / "output"
    info = generate(input_dir, count=args.count)
    expected_good = info["count"] - 3
    print(f"[setup] {info['count']} input files ({expected_good} valid)")

    # ---- storm 1: two processes at once -----------------------------------
    procs = [_launch(input_dir, output_dir) for _ in range(2)]
    results = [_drain(p) for p in procs]
    for i, r in enumerate(results):
        print(f"[storm1 worker {i}] processed={r['processed']} "
              f"failed={r['failed']} locked={r['skipped_locked']} "
              f"already_done={r['skipped_already_done']}")

    manifest = load_manifest(output_dir)
    assert manifest["counts"]["success"] == expected_good, manifest["counts"]
    assert manifest["counts"]["failed"] == 3, manifest["counts"]
    check_output_spec(output_dir, EXPECTED_SHAPE)

    # Exactly-once accounting across workers (successes).
    total_processed = sum(r["processed"] for r in results)
    assert total_processed == expected_good, (
        f"samples processed {total_processed} != {expected_good} -- "
        "two workers duplicated work"
    )
    # Corrupt samples may be split between workers, but each must be recorded
    # by exactly one owner (locks prevent double-booking).
    total_failed = sum(r["failed"] for r in results)
    assert total_failed == 3, f"failure accounting wrong: {total_failed}"
    failed_ids = [d["sample_id"] for r in results for d in r["failure_details"]]
    assert sorted(failed_ids) == sorted(set(failed_ids)), (
        f"a failing sample was double-booked: {failed_ids}"
    )
    total_locked = sum(r["skipped_locked"] for r in results)
    print(f"[storm1] lock contention skipped {total_locked} sample(s) cleanly")

    # No leftover temp/partial files and no stale sample locks.
    leftovers = list((output_dir / "tmp").glob("*"))
    assert not leftovers, f"temp files leaked: {leftovers}"
    sample_locks = [
        p.name for p in (output_dir / "locks").glob("*.lock")
        if not p.name.startswith("__")
    ]
    assert not sample_locks, f"sample locks leaked: {sample_locks}"
    tombstones = list((output_dir / "locks").glob("*.released"))
    assert not tombstones, f"lock tombstones leaked: {tombstones}"

    # ---- storm 2: three more processes on the warm directory --------------
    procs = [_launch(input_dir, output_dir) for _ in range(3)]
    warm_results = [_drain(p) for p in procs]
    for i, r in enumerate(warm_results):
        print(f"[storm2 worker {i}] processed={r['processed']} "
              f"failed={r['failed']} locked={r['skipped_locked']} "
              f"already_done={r['skipped_already_done']}")
    assert sum(r["processed"] for r in warm_results) == 0
    assert sum(r["failed"] for r in warm_results) == 0
    manifest = load_manifest(output_dir)
    assert manifest["counts"]["success"] == expected_good
    assert manifest["counts"]["failed"] == 3

    # ---- storm 3: retry-failed concurrently; failures stay failures -------
    procs = [
        _launch(input_dir, output_dir, ["--retry-failed"]),
        _launch(input_dir, output_dir, ["--retry-failed"]),
    ]
    retry_results = [_drain(p) for p in procs]
    total_retry_fail = sum(r["failed"] for r in retry_results)
    # The three corrupt samples may be split between the two workers, but no
    # sample may be double-booked (locks + snapshot check enforce it).
    assert total_retry_fail == 3, retry_results
    assert sum(r["processed"] for r in retry_results) == 0
    retried_ids = [
        d["sample_id"] for r in retry_results for d in r["failure_details"]
    ]
    assert sorted(retried_ids) == sorted(set(retried_ids)), (
        f"a failing sample was retried by both workers: {retried_ids}"
    )
    manifest = load_manifest(output_dir)
    assert manifest["counts"] == {
        "success": expected_good,
        "failed": 3,
        "total_discovered": info["count"],
    }, manifest["counts"]
    print(f"[storm3] concurrent retry: {total_retry_fail} failures, "
          "success set untouched")

    # Final sequential rerun: everything resolved, zero pending work.
    final = parse_result(run_cli(
        "run", "--input", str(input_dir), "--output", str(output_dir),
        "--seed", "1234",
    ))
    assert final["processed"] == 0 and final["failed"] == 0, final
    verify = run_cli("verify", "--output", str(output_dir))
    assert verify.returncode == 0, verify.stderr
    print(f"[verify] {verify.stdout.strip()}")
    print("CONCURRENCY HARNESS: PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
