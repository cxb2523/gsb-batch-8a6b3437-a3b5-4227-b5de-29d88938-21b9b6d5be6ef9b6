"""Terminal harness: kill-interruption and restart recovery.

Scenario:
  1. start a batch with a small ``--limit`` so it stops partway on its own,
     then kill another run mid-flight with SIGTERM;
  2. restart repeatedly -- finished outputs are reused (never recomputed),
     and each restart makes forward progress until the whole valid set is
     done;
  3. a second process started while the first is still running must wait on
     locks rather than duplicate or overwrite work;
  4. verify no partial outputs survive and every completed sample is usable.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import time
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


def _launch(
    input_dir: Path,
    output_dir: Path,
    limit: int | None,
    stale_seconds: float = 2.0,
):
    bootstrap = REPO_ROOT / "scripts" / "image_pipeline" / "cli_bootstrap.py"
    cmd = [
        sys.executable, "-I", str(bootstrap), "run",
        "--input", str(input_dir),
        "--output", str(output_dir),
        "--seed", "1234",
        # Short stale threshold so locks left by a killed process are adopted
        # promptly on restart rather than blocking the sample for 10 minutes.
        "--stale-lock-seconds", str(stale_seconds),
    ]
    if limit is not None:
        cmd += ["--limit", str(limit)]
    env = dict(os.environ)
    env["PYTHONPATH"] = str(REPO_ROOT)
    return subprocess.Popen(
        cmd, cwd=str(REPO_ROOT), env=env,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--workdir", type=Path, default=RUNS_ROOT / "interrupt")
    parser.add_argument("--count", type=int, default=48)
    args = parser.parse_args()

    workdir: Path = args.workdir
    if workdir.exists():
        shutil.rmtree(workdir)
    input_dir = workdir / "input"
    output_dir = workdir / "output"
    info = generate(input_dir, count=args.count)
    expected_good = info["count"] - 3

    # ---- phase 1: limited run, clean early stop ---------------------------
    proc = _launch(input_dir, output_dir, limit=10)
    stdout, stderr = proc.communicate(timeout=300)
    from json import JSONDecoder
    first, _ = JSONDecoder().raw_decode(stdout.lstrip())
    done_after_limit = first["processed"]
    print(f"[limit-run] processed {done_after_limit} (limit 10), "
          f"failed {first['failed']}")
    assert done_after_limit == 10, first
    # The three corrupt files sort before most valid ones and fail fast, but
    # they must not consume the success budget.
    assert first["failed"] == 3
    check_output_spec(output_dir, EXPECTED_SHAPE)

    # ---- phase 2: kill a run mid-flight -----------------------------------
    victim = _launch(input_dir, output_dir, limit=None)
    time.sleep(0.7)  # let it acquire locks and write a couple of outputs
    victim.terminate()
    try:
        victim.wait(timeout=30)
    except subprocess.TimeoutExpired:
        victim.kill()
        victim.wait(timeout=30)
    print(f"[kill] terminated mid-run (exit {victim.returncode})")

    # Locks of a killed process must be reclaimed, outputs already moved into
    # place must be intact, and no temp file may survive.
    # A process killed mid-write can leave a staged temp file behind. It is
    # not a valid output (the atomic replace never happened) and the next
    # BatchProcessor start sweeps the staging directory, so record it here
    # and assert below that the restart cleaned it up.
    tmp_after_kill = list((output_dir / "tmp").glob("*"))
    print(f"[kill] staged files left by SIGTERM: {len(tmp_after_kill)}")
    check_output_spec(output_dir, EXPECTED_SHAPE)

    # ---- phase 3: restart loop until completion ---------------------------
    # Give the killed process's locks time to cross the stale threshold so
    # the first restart can adopt them.
    time.sleep(2.5)
    rounds = 0
    while True:
        rounds += 1
        proc = _launch(input_dir, output_dir, limit=None, stale_seconds=2.0)
        stdout, stderr = proc.communicate(timeout=300)
        assert proc.returncode == 0, stderr
        result, _ = JSONDecoder().raw_decode(stdout.lstrip())
        manifest = load_manifest(output_dir)
        successes = manifest["counts"]["success"]
        print(f"[restart {rounds}] processed={result['processed']} "
              f"already_done={result['skipped_already_done']} "
              f"failed={result['failed']} total_success={successes}")
        check_output_spec(output_dir, EXPECTED_SHAPE)
        # The first restart must have swept the killed process's staging
        # files; the tmp directory stays bounded across kill cycles.
        assert not list((output_dir / "tmp").glob("*")), (
            "staging directory was not swept after restart"
        )
        if successes == expected_good and manifest["counts"]["failed"] == 3:
            break
        assert rounds < 10, "restart loop failed to converge"

    # The previously finished 10 samples must have been skipped, not redone:
    # their output mtimes predate the final restart. Verify via success
    # journal contents (each successful sample appears exactly once).
    import json
    journal = [
        json.loads(line)
        for line in (output_dir / "state" / "success.jsonl").read_text(
            encoding="utf-8"
        ).splitlines()
        if line.strip()
    ]
    ids = [r["sample_id"] for r in journal]
    assert len(ids) == len(set(ids)) == expected_good, (
        "a completed sample was reprocessed after restart"
    )
    print("[restart] every completed sample reused; no duplicate work")

    # ---- phase 4: live lock -- concurrent restart cannot steal work -------
    # Two runs contend for the same directory; locks guarantee no sample is
    # double-booked regardless of which retry mode each uses.
    runner = _launch(input_dir, output_dir, limit=None, stale_seconds=2.0)
    side_proc = subprocess.run(
        [
            sys.executable, "-I",
            str(REPO_ROOT / "scripts" / "image_pipeline" / "cli_bootstrap.py"),
            "run",
            "--input", str(input_dir), "--output", str(output_dir),
            "--seed", "1234", "--retry-failed",
            "--stale-lock-seconds", "2.0",
        ],
        cwd=str(REPO_ROOT), env={**os.environ, "PYTHONPATH": str(REPO_ROOT)},
        capture_output=True, text=True, check=False,
    )
    runner_stdout, runner_stderr = runner.communicate(timeout=300)
    assert runner.returncode == 0, runner_stderr
    side, _ = JSONDecoder().raw_decode(side_proc.stdout.lstrip())
    print(f"[live-lock] side run: processed={side['processed']} "
          f"failed={side['failed']} locked={side['skipped_locked']} "
          f"already_done={side['skipped_already_done']}")
    manifest = load_manifest(output_dir)
    assert manifest["counts"] == {
        "success": expected_good,
        "failed": 3,
        "total_discovered": info["count"],
    }, manifest["counts"]

    # Prove stale-lock adoption on a REAL, currently-failing sample: fabricate
    # an ancient lock owned by a PID that cannot exist. A retry run must reach
    # the lock (the sample is not "done"), recognize it as abandoned, reclaim
    # it, re-attempt the corrupt file, and leave no lock directory behind.
    manifest = load_manifest(output_dir)
    failed_sample = manifest["failure_ids"][0]
    stale = output_dir / "locks" / f"{failed_sample}.lock"
    stale.mkdir(parents=True, exist_ok=True)
    (stale / "owner.json").write_text(
        # PID that cannot exist on this machine; epoch mtime makes it ancient.
        '{"pid": 2147000, "created_at": 0}', encoding="utf-8"
    )
    os.utime(stale / "owner.json", (1, 1))
    resume = parse_result(run_cli(
        "run", "--input", str(input_dir), "--output", str(output_dir),
        "--seed", "1234", "--retry-failed", "--stale-lock-seconds", "1",
    ))
    # The corrupt file fails again, but the stale lock must not block it and
    # must be gone afterwards.
    assert resume["processed"] == 0, resume
    assert not stale.exists(), "stale lock was not adopted/removed"
    check_output_spec(output_dir, EXPECTED_SHAPE)
    print("[stale-lock] ancient lock reclaimed without disrupting the batch")

    verify = run_cli("verify", "--output", str(output_dir))
    assert verify.returncode == 0, verify.stderr
    print(f"[verify] {verify.stdout.strip()}")
    print("INTERRUPT/RECOVERY HARNESS: PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
