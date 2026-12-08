"""Command line entry point for the image preprocessing pipeline.

Examples
--------
Process a batch, resuming automatically on rerun::

    python -m image_pipeline.cli run --input data/raw --output data/processed

Retry only the samples that failed in earlier rounds::

    python -m image_pipeline.cli run --input data/raw --output data/processed \\
        --retry-failed

Independently validate the output contract (shape, dtype, finiteness,
manifest/journal agreement)::

    python -m image_pipeline.cli verify --output data/processed
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

from image_pipeline.config import BatchConfig
from image_pipeline.pipeline import (
    BatchProcessor,
    MANIFEST_FILE,
    discover_samples,
    rebuild_manifest,
)
from image_pipeline.state import read_jsonl


def _build_config(args: argparse.Namespace) -> BatchConfig:
    mean = tuple(float(v) for v in args.mean.split(","))
    std = tuple(float(v) for v in args.std.split(","))
    return BatchConfig(
        input_dir=Path(args.input),
        output_dir=Path(args.output),
        target_height=args.height,
        target_width=args.width,
        min_side=args.min_side,
        flip_prob=args.flip_prob,
        brightness=args.brightness,
        contrast=args.contrast,
        max_rotation=args.max_rotation,
        mean=mean,
        std=std,
        run_seed=args.seed,
        retry_failed=args.retry_failed,
        limit=args.limit,
        stale_lock_seconds=args.stale_lock_seconds,
    )


def _cmd_run(args: argparse.Namespace) -> int:
    config = _build_config(args)
    result = BatchProcessor(config).run()
    print(json.dumps(result.as_dict(), indent=2))
    manifest = json.loads(
        (config.state_dir / MANIFEST_FILE).read_text(encoding="utf-8")
    )
    print(
        "manifest counts: "
        f"{json.dumps(manifest['counts'])} "
        f"(shape={manifest['output_shape']}, dtype={manifest['dtype']}, "
        f"channel_order={manifest['channel_order']})"
    )
    # Exit non-zero only when requested -- a batch with recorded-but-isolated
    # failures is otherwise a successful run of the pipeline itself.
    if args.fail_on_error and result.failed:
        return 2
    return 0


def _cmd_verify(args: argparse.Namespace) -> int:
    output_dir = Path(args.output)
    manifest_path = output_dir / "state" / MANIFEST_FILE
    if not manifest_path.exists():
        print(f"ERROR: manifest not found at {manifest_path}", file=sys.stderr)
        return 1
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    expected_shape = tuple(manifest["output_shape"])

    success_records = read_jsonl(output_dir / "state" / "success.jsonl")
    errors: list[str] = []

    for rec in success_records:
        sample_id = str(rec["sample_id"])
        out_path = output_dir / "outputs" / f"{sample_id}.npy"
        if not out_path.exists():
            errors.append(f"{sample_id}: success record but missing output")
            continue
        array = np.load(out_path, mmap_mode="r")
        if array.dtype != np.float32:
            errors.append(f"{sample_id}: dtype {array.dtype} != float32")
        if tuple(array.shape) != expected_shape:
            errors.append(
                f"{sample_id}: shape {tuple(array.shape)} != {expected_shape}"
            )
        # Finite check on a memory-mapped array does not force a copy of the
        # whole batch at once beyond numpy's chunked reduction.
        if not np.isfinite(np.asarray(array)).all():
            errors.append(f"{sample_id}: NaN/Inf present")

    manifest_ids = set(manifest["success_ids"])
    journal_ids = {str(r["sample_id"]) for r in success_records}
    if manifest_ids != journal_ids:
        errors.append(
            "manifest/journal mismatch: "
            f"manifest-only={sorted(manifest_ids - journal_ids)}, "
            f"journal-only={sorted(journal_ids - manifest_ids)}"
        )

    if errors:
        print(f"VERIFY FAILED with {len(errors)} error(s):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1
    print(
        f"VERIFY OK: {len(success_records)} outputs, all shape "
        f"{expected_shape} float32 finite; "
        f"{manifest['counts']['failed']} failed sample(s) recorded"
    )
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="image_pipeline",
        description="Deterministic, resumable batch image preprocessing.",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    run = sub.add_parser("run", help="process (or resume) a batch")
    run.add_argument("--input", required=True, help="input image directory")
    run.add_argument("--output", required=True, help="working/output directory")
    run.add_argument("--height", type=int, default=224)
    run.add_argument("--width", type=int, default=224)
    run.add_argument("--min-side", type=int, default=256)
    run.add_argument("--flip-prob", type=float, default=0.5)
    run.add_argument("--brightness", type=float, default=0.2)
    run.add_argument("--contrast", type=float, default=0.2)
    run.add_argument("--max-rotation", type=float, default=15.0)
    run.add_argument("--mean", default="0.485,0.456,0.406")
    run.add_argument("--std", default="0.229,0.224,0.225")
    run.add_argument("--seed", type=int, default=1234)
    run.add_argument(
        "--retry-failed",
        action="store_true",
        help="reprocess samples recorded as failures in earlier rounds",
    )
    run.add_argument("--limit", type=int, default=None)
    run.add_argument("--stale-lock-seconds", type=float, default=600.0)
    run.add_argument(
        "--fail-on-error",
        action="store_true",
        help="exit code 2 if any sample failed during this invocation",
    )
    run.set_defaults(func=_cmd_run)

    verify = sub.add_parser("verify", help="validate every output against the spec")
    verify.add_argument("--output", required=True)
    verify.set_defaults(func=_cmd_verify)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
