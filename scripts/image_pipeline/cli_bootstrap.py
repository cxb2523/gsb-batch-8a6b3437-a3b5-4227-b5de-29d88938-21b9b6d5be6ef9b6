"""Bootstrap entry point so the CLI works under ``python -I``.

Isolated mode strips PYTHONPATH and the script directory from ``sys.path``;
this file inserts the repository root before delegating to the real CLI.
Harnesses invoke::

    python -I scripts/image_pipeline/cli_bootstrap.py run --input ...
"""

from __future__ import annotations

import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from image_pipeline.cli import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
