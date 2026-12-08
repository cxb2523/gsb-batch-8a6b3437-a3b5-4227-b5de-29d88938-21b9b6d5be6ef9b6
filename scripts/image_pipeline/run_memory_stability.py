"""Terminal harness: memory stability over many rounds at fixed scale.

Runs a larger fixed-size batch repeatedly inside ONE process (the case where
an unbounded accumulation would actually show up), recording tracemalloc
peaks and RSS after each round. The working set must stay flat: every round
after the first performs only journal/output scans, and per-sample arrays are
released before the next iteration.
"""

from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import psutil

from generate_dataset import generate
from harness_common import RUNS_ROOT
from image_pipeline.config import BatchConfig
from image_pipeline.pipeline import BatchProcessor


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--workdir", type=Path, default=RUNS_ROOT / "memory")
    parser.add_argument("--count", type=int, default=120)
    parser.add_argument("--rounds", type=int, default=8)
    args = parser.parse_args()

    workdir: Path = args.workdir
    if workdir.exists():
        shutil.rmtree(workdir)
    input_dir = workdir / "input"
    output_dir = workdir / "output"
    info = generate(input_dir, count=args.count)
    expected_good = info["count"] - 3

    config = BatchConfig(
        input_dir=input_dir,
        output_dir=output_dir,
        target_height=224,
        target_width=224,
        min_side=256,
        run_seed=1234,
    )
    proc = psutil.Process()
    rss_series: list[float] = []
    peak_series: list[float] = []

    for round_idx in range(args.rounds):
        result = BatchProcessor(config).run()
        rss_mb = proc.memory_info().rss / (1024 * 1024)
        rss_series.append(rss_mb)
        peak_series.append(result.tracemalloc_peak_mb)
        print(
            f"[round {round_idx + 1}] processed={result.processed} "
            f"failed={result.failed} already_done={result.skipped_already_done} "
            f"rss_mb={rss_mb:.2f} traced_peak_mb={result.tracemalloc_peak_mb:.3f}"
        )
        if round_idx == 0:
            assert result.processed == expected_good
            assert result.failed == 3
        else:
            assert result.processed == 0
            assert result.failed == 0

    # Traced Python allocations in scan-only rounds must stay bounded and
    # return to the baseline (an occasional spike from the manifest rebuild
    # is fine as long as it does not accumulate). Compare the median-level
    # baseline and the final round rather than demanding identical peaks.
    scan_peaks = peak_series[1:]
    baseline = sorted(scan_peaks)[len(scan_peaks) // 2]
    assert peak_series[-1] <= baseline + 0.5, peak_series
    assert max(scan_peaks) < 3.0, peak_series
    # RSS must not grow unboundedly across rounds; allow a small slack for
    # interpreter/allocator behavior but reject monotonic large growth.
    rss_growth = rss_series[-1] - rss_series[1]
    print(f"[memory] rss series (MB): {[round(v, 2) for v in rss_series]}")
    print(f"[memory] scan-round RSS growth (MB): {round(rss_growth, 3)}")
    assert rss_growth < 25.0, f"RSS grew by {rss_growth} MB across rounds"

    print("MEMORY-STABILITY HARNESS: PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
