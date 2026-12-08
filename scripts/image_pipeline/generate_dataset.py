"""Generate a heterogeneous, deterministic image dataset for pipeline tests.

The dataset deliberately mixes:

* modes: grayscale (L), RGB and RGBA
* resolutions: tiny, portrait, landscape and oversized images
* formats: PNG and JPEG (plus one BMP)
* bad inputs: a truncated file, a non-image with an image extension, and a
  zero-byte file -- these exercise per-sample failure isolation

Run::

    python scripts/image_pipeline/generate_dataset.py --out <dir> [--count N]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import numpy as np
from PIL import Image


def _gradient(h: int, w: int, channels: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    base = np.zeros((h, w, channels), dtype=np.uint8)
    row = np.linspace(0, 255, w, dtype=np.uint8)
    base[..., 0] = row[np.newaxis, :]
    if channels >= 2:
        col = np.linspace(0, 255, h, dtype=np.uint8)
        base[..., 1] = col[:, np.newaxis]
    if channels >= 3:
        base[..., 2] = rng.integers(0, 256, dtype=np.uint8)
    if channels == 4:
        # A real alpha gradient, including fully transparent pixels.
        base[..., 3] = np.tile(
            np.linspace(0, 255, w, dtype=np.uint8), (h, 1)
        )
    return base


def generate(out_dir: Path, count: int = 48) -> dict:
    out_dir = Path(out_dir)
    (out_dir / "grayscale").mkdir(parents=True, exist_ok=True)
    (out_dir / "rgb").mkdir(parents=True, exist_ok=True)
    (out_dir / "rgba").mkdir(parents=True, exist_ok=True)
    (out_dir / "corrupt").mkdir(parents=True, exist_ok=True)

    sizes = [(31, 47), (64, 64), (120, 200), (333, 177), (512, 512), (48, 96)]
    written: list[str] = []

    for i in range(count):
        h, w = sizes[i % len(sizes)]
        seed = 1000 + i
        bucket = i % 3
        if bucket == 0:
            arr = _gradient(h, w, 1, seed)[..., 0]
            im = Image.fromarray(arr, mode="L")
            path = out_dir / "grayscale" / f"gray_{i:03d}.png"
        elif bucket == 1:
            arr = _gradient(h, w, 3, seed)
            im = Image.fromarray(arr, mode="RGB")
            suffix = ".jpg" if i % 2 == 0 else ".png"
            path = out_dir / "rgb" / f"rgb_{i:03d}{suffix}"
        else:
            arr = _gradient(h, w, 4, seed)
            im = Image.fromarray(arr, mode="RGBA")
            path = out_dir / "rgba" / f"rgba_{i:03d}.png"
        im.save(path)
        written.append(str(path.relative_to(out_dir)))

    # One BMP grayscale image to cover an extra codec.
    bmp_arr = _gradient(80, 120, 1, 777)[..., 0]
    Image.fromarray(bmp_arr, mode="L").save(out_dir / "grayscale" / "extra.bmp")
    written.append("grayscale/extra.bmp")

    # ---- intentionally broken samples -------------------------------------
    good = np.asarray(Image.fromarray(_gradient(64, 64, 3, 42), mode="RGB"))
    trunc_path = out_dir / "corrupt" / "truncated.png"
    Image.fromarray(good, mode="RGB").save(trunc_path)
    raw = trunc_path.read_bytes()
    trunc_path.write_bytes(raw[: max(1, len(raw) // 3)])  # cut the file early
    written.append("corrupt/truncated.png")

    fake_path = out_dir / "corrupt" / "not_an_image.png"
    fake_path.write_bytes(b"this is definitely not PNG content\n")
    written.append("corrupt/not_an_image.png")

    empty_path = out_dir / "corrupt" / "empty.jpg"
    empty_path.write_bytes(b"")
    written.append("corrupt/empty.jpg")

    return {"count": len(written), "files": sorted(written)}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--count", type=int, default=48)
    args = parser.parse_args()
    info = generate(args.out, args.count)
    print(f"wrote {info['count']} files under {args.out}")


if __name__ == "__main__":
    main()
