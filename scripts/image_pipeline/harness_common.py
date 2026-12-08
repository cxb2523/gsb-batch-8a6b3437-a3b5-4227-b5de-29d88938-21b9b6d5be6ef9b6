"""Shared helpers for the pipeline terminal test harnesses."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
SCRIPTS_DIR = Path(__file__).resolve().parent
# Harnesses may be launched under ``python -I`` (isolated mode), which strips
# PYTHONPATH and the cwd from sys.path -- make both roots importable anyway.
for _root in (str(REPO_ROOT), str(SCRIPTS_DIR)):
    if _root not in sys.path:
        sys.path.insert(0, _root)

RUNS_ROOT = REPO_ROOT / "_pipeline_runs"


def run_cli(*cli_args: str, cwd: Path | None = None) -> subprocess.CompletedProcess:
    """Invoke the pipeline CLI as a real subprocess (real terminal path).

    Uses the bootstrap entry point so it works under isolated mode, which
    strips PYTHONPATH and the script directory from ``sys.path``.
    """
    bootstrap = REPO_ROOT / "scripts" / "image_pipeline" / "cli_bootstrap.py"
    cmd = [sys.executable, "-I", str(bootstrap), *cli_args]
    env = dict(os.environ)
    # Kept as a belt-and-braces fallback for non-isolated interpreters.
    pythonpath = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = (
        f"{REPO_ROOT}{os.pathsep}{pythonpath}" if pythonpath else str(REPO_ROOT)
    )
    return subprocess.run(
        cmd,
        cwd=str(cwd or REPO_ROOT),
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )


def parse_result(proc: subprocess.CompletedProcess) -> dict:
    if proc.returncode != 0 and not proc.stdout.strip():
        raise AssertionError(
            f"CLI failed (code {proc.returncode}):\n{proc.stderr}"
        )
    # The CLI prints the BatchResult JSON first, then a manifest summary line.
    decoder = json.JSONDecoder()
    text = proc.stdout.lstrip()
    result, _ = decoder.raw_decode(text)
    return result


def load_manifest(output_dir: Path) -> dict:
    return json.loads(
        (Path(output_dir) / "state" / "manifest.json").read_text(encoding="utf-8")
    )


def all_output_arrays(output_dir: Path) -> dict[str, np.ndarray]:
    outputs = Path(output_dir) / "outputs"
    return {
        path.stem: np.load(path)
        for path in sorted(outputs.glob("*.npy"))
    }


def check_output_spec(
    output_dir: Path, expected_shape: tuple[int, int, int]
) -> dict:
    """Assert every output meets the fixed contract; return stats."""
    arrays = all_output_arrays(output_dir)
    assert arrays, "no outputs produced"
    stats: dict[str, dict[str, float]] = {}
    for name, arr in arrays.items():
        assert arr.dtype == np.float32, f"{name}: dtype {arr.dtype}"
        assert tuple(arr.shape) == expected_shape, (
            f"{name}: shape {arr.shape} != {expected_shape}"
        )
        assert np.isfinite(arr).all(), f"{name}: NaN/Inf"
        stats[name] = {
            "mean": float(arr.mean()),
            "min": float(arr.min()),
            "max": float(arr.max()),
        }
    return stats
