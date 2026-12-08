"""Terminal harness: repeated batch rounds, output spec and memory stability.

Scenario:
  1. fresh run over a mixed grayscale/RGB/RGBA dataset (with corrupt files);
  2. two immediate reruns -- every good sample must be skipped, outputs stay
     byte-identical and memory must not grow round over round;
  3. --retry-failed round -- corrupt samples are retried and fail again,
     without disturbing successful outputs.
"""

from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

# Bootstrap imports before any sibling-module import (python -I strips paths).
sys.path.insert(0, str(Path(__file__).resolve().parent))

import numpy as np

from harness_common import (
    RUNS_ROOT,
    all_output_arrays,
    check_output_spec,
    load_manifest,
    parse_result,
    run_cli,
)
from generate_dataset import generate

EXPECTED_SHAPE = (3, 224, 224)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--workdir", type=Path, default=RUNS_ROOT / "multi_round")
    parser.add_argument("--count", type=int, default=48)
    args = parser.parse_args()

    workdir: Path = args.workdir
    if workdir.exists():
        shutil.rmtree(workdir)
    input_dir = workdir / "input"
    output_dir = workdir / "output"
    info = generate(input_dir, count=args.count)
    total_inputs = info["count"]
    expected_good = total_inputs - 3  # three deliberately corrupt files
    print(f"[setup] {total_inputs} input files ({expected_good} valid)")

    rounds: list[dict] = []
    previous_arrays: dict[str, np.ndarray] | None = None

    for round_idx in range(3):
        proc = run_cli(
            "run",
            "--input", str(input_dir),
            "--output", str(output_dir),
            "--seed", "1234",
        )
        result = parse_result(proc)
        manifest = load_manifest(output_dir)
        stats = check_output_spec(output_dir, EXPECTED_SHAPE)
        arrays = all_output_arrays(output_dir)

        if round_idx == 0:
            assert result["processed"] == expected_good, result
            assert result["failed"] == 3, result
        else:
            assert result["processed"] == 0, f"round {round_idx} reprocessed: {result}"
            assert result["failed"] == 0, result
            assert result["skipped_already_done"] == expected_good, result

        assert manifest["counts"]["success"] == expected_good, manifest["counts"]
        assert manifest["counts"]["failed"] == 3, manifest["counts"]
        assert len(arrays) == expected_good

        if previous_arrays is not None:
            assert set(arrays) == set(previous_arrays)
            for name, arr in arrays.items():
                same = np.array_equal(arr, previous_arrays[name])
                assert same, f"{name} changed between rounds"
        previous_arrays = arrays

        rounds.append(
            {
                "round": round_idx + 1,
                "processed": result["processed"],
                "failed": result["failed"],
                "skipped_already_done": result["skipped_already_done"],
                "rss_start_mb": result["rss_start_mb"],
                "rss_end_mb": result["rss_end_mb"],
                "tracemalloc_peak_mb": result["tracemalloc_peak_mb"],
                "elapsed_seconds": result["elapsed_seconds"],
                "output_count": len(arrays),
                "value_mean_first": round(
                    float(next(iter(arrays.values())).mean()), 6
                ),
            }
        )
        print(f"[round {round_idx + 1}] {rounds[-1]}")

    # Determinism across *fresh* directories: same inputs + seed => same bytes.
    rerun_dir = workdir / "output_fresh"
    proc = run_cli(
        "run", "--input", str(input_dir), "--output", str(rerun_dir),
        "--seed", "1234",
    )
    parse_result(proc)
    fresh_arrays = all_output_arrays(rerun_dir)
    assert set(fresh_arrays) == set(previous_arrays or {})
    for name, arr in fresh_arrays.items():
        assert np.array_equal(arr, previous_arrays[name]), f"{name} not deterministic"
    print("[fresh-run] outputs byte-identical to first directory")

    # Retry-failed: failures must be re-attempted and re-recorded, successes
    # must remain untouched (counts and bytes unchanged).
    proc = run_cli(
        "run", "--input", str(input_dir), "--output", str(output_dir),
        "--seed", "1234", "--retry-failed",
    )
    retry_result = parse_result(proc)
    assert retry_result["processed"] == 0, retry_result
    assert retry_result["failed"] == 3, retry_result
    assert retry_result["skipped_already_done"] == expected_good, retry_result
    post_arrays = all_output_arrays(output_dir)
    for name, arr in post_arrays.items():
        assert np.array_equal(arr, previous_arrays[name])
    manifest = load_manifest(output_dir)
    assert manifest["counts"] == {
        "success": expected_good,
        "failed": 3,
        "total_discovered": total_inputs,
    }, manifest["counts"]
    print(f"[retry-failed] {retry_result['failed']} failures retried, no successes touched")

    # Independent CLI verification of the full output contract.
    verify = run_cli("verify", "--output", str(output_dir))
    assert verify.returncode == 0, verify.stderr
    print(f"[verify] {verify.stdout.strip()}")

    # Memory: tracemalloc peaks across the three rounds should stay flat
    # (the second/third rounds do almost no work but still scan the batch,
    # which is the exact situation where leaks would accumulate).
    peaks = [r["tracemalloc_peak_mb"] for r in rounds]
    rss_growth = rounds[-1]["rss_end_mb"] - rounds[0]["rss_start_mb"]
    print(f"[memory] tracemalloc peaks (MB): {peaks}")
    print(f"[memory] rss start->end round delta (MB): {round(rss_growth, 3)}")
    assert max(peaks) <= peaks[0] + 1.0, f"peak memory grew: {peaks}"

    print("MULTI-ROUND HARNESS: PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
