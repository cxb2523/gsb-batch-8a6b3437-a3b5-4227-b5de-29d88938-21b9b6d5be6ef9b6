"""Pytest bootstrap: ensure the repository root is importable.

The package under test (``image_pipeline``) lives at the repo root, and the
test suite runs with Python's isolated mode in CI-like invocations where the
working directory is not automatically added to ``sys.path``.
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
