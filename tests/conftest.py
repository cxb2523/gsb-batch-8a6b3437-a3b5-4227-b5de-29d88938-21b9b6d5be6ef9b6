"""Test bootstrap: make the repo root importable under isolated Python.

Pytest always imports ``conftest.py`` files from the test tree before
collecting test modules, so inserting the repository root here makes the
root-level ``image_pipeline`` package importable even with ``python -I``.
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
