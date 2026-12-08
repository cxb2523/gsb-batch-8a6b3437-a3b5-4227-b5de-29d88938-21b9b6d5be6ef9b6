"""Deterministic image transform chain.

Every random decision is driven by a per-sample :class:`numpy.random.Generator`
derived from ``run_seed`` and the sample id, so results are reproducible
regardless of worker count or scheduling order.

The chain always produces a ``float32`` CHW array with a fixed number of
channels (3 RGB) and a fixed spatial size, regardless of whether the source
image is grayscale, RGB or RGBA.
"""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Sequence

import numpy as np
from PIL import Image, UnidentifiedImageError

# Ordered names of the stages applied by :class:`TransformChain`.
TRANSFORM_NAMES = (
    "load",
    "to_rgb",
    "resize",
    "horizontal_flip",
    "brightness_contrast",
    "rotate",
    "center_crop",
    "normalize",
)

# ImageNet statistics; outputs are normalized tensors, not values in [0, 1].
DEFAULT_MEAN = (0.485, 0.456, 0.406)
DEFAULT_STD = (0.229, 0.224, 0.225)

SUPPORTED_SUFFIXES = {".png", ".jpg", ".jpeg", ".bmp", ".gif", ".tif", ".tiff", ".webp"}


class TransformError(Exception):
    """Raised when a single image cannot be processed.

    The stage name is preserved so batch drivers can record where the failure
    happened without aborting the whole run.
    """

    def __init__(self, stage: str, message: str):
        self.stage = stage
        super().__init__(f"[stage={stage}] {message}")


def sample_rng(sample_id: str, run_seed: int) -> np.random.Generator:
    """Derive a deterministic, per-sample RNG.

    Two samples never share a stream, and the same ``(sample_id, run_seed)``
    pair always yields the same sequence -- independent of process count.
    """
    digest = hashlib.blake2b(
        f"{run_seed}:{sample_id}".encode("utf-8"), digest_size=16
    ).digest()
    child_seed = int.from_bytes(digest, "big")
    return np.random.default_rng(child_seed)


def load_image_rgb(path) -> np.ndarray:
    """Load any supported image as an HWC numpy array.

    Palette / CMYK / other modes are converted by Pillow first. RGBA images
    keep their alpha channel here; :func:`to_rgb_uint8` composites it.
    """
    try:
        with Image.open(path) as im:
            im.load()
            if im.mode not in ("RGB", "RGBA", "L", "I", "I;16", "F"):
                im = im.convert("RGBA" if "A" in im.getbands() else "RGB")
            arr = np.asarray(im)
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise TransformError("load", f"cannot read {path!s}: {exc}") from exc

    if arr.dtype == np.uint16:
        arr = (arr.astype(np.uint32) >> 8).astype(np.uint8)
    elif arr.dtype == np.int32:
        arr = np.clip(arr, 0, 255).astype(np.uint8)
    elif arr.dtype == np.float32:
        arr = np.clip(arr * 255.0, 0, 255).astype(np.uint8)
    elif arr.dtype != np.uint8:
        raise TransformError("load", f"unsupported dtype {arr.dtype} for {path!s}")

    if arr.ndim not in (2, 3):
        raise TransformError("load", f"unexpected ndim={arr.ndim} for {path!s}")
    return arr


def to_rgb_uint8(
    image: np.ndarray, background: Sequence[int] = (255, 255, 255)
) -> np.ndarray:
    """Normalize channel layout to HWC RGB uint8.

    * grayscale (HW) is broadcast to three identical channels -- no channel
      reordering can occur;
    * RGB passes through unchanged;
    * RGBA is alpha-composited onto ``background`` so information on
      transparent pixels is defined instead of dropping the alpha silently.
    """
    if image.ndim == 2:
        return np.repeat(image[..., np.newaxis], 3, axis=2)

    channels = image.shape[2]
    if channels == 3:
        return np.ascontiguousarray(image)
    if channels == 4:
        rgb = image[..., :3].astype(np.float32)
        alpha = image[..., 3:4].astype(np.float32) / 255.0
        bg = np.asarray(background, dtype=np.float32).reshape(1, 1, 3)
        composited = rgb * alpha + bg * (1.0 - alpha)
        return np.round(composited).clip(0, 255).astype(np.uint8)
    if channels == 1:
        return np.repeat(image, 3, axis=2)
    raise TransformError("to_rgb", f"unsupported channel count: {channels}")


def resize_min_side(
    image: np.ndarray, min_side: int
) -> np.ndarray:
    """Resize so the shorter side equals ``min_side``, aspect ratio preserved.

    Upscaling is allowed so the subsequent center crop can always satisfy the
    target size. Output stays uint8, so no range drift is introduced.
    """
    h, w = image.shape[:2]
    if min(h, w) == min_side:
        return image
    scale = min_side / float(min(h, w))
    new_w = max(min_side, int(round(w * scale)))
    new_h = max(min_side, int(round(h * scale)))
    pil = Image.fromarray(image, mode="RGB").resize(
        (new_w, new_h), Image.BILINEAR
    )
    return np.asarray(pil, dtype=np.uint8)


def horizontal_flip(image: np.ndarray, rng: np.random.Generator, p: float) -> np.ndarray:
    if rng.random() < p:
        return np.ascontiguousarray(np.fliplr(image))
    return image


def brightness_contrast(
    image: np.ndarray,
    rng: np.random.Generator,
    brightness: float,
    contrast: float,
) -> np.ndarray:
    """Apply bounded brightness/contrast jitter.

    Factors are sampled symmetrically around 1.0 / 0.0. Everything is computed
    in float32 and explicitly clipped back to [0, 255] before casting, which
    guarantees no integer wrap-around (the classic cause of out-of-range
    values and inverted colors).
    """
    b_factor = float(rng.uniform(-brightness, brightness))
    c_factor = float(rng.uniform(max(0.0, 1.0 - contrast), 1.0 + contrast))

    work = image.astype(np.float32)
    work = work * c_factor + b_factor * 255.0
    return np.clip(work, 0.0, 255.0).astype(np.uint8)


def rotate(
    image: np.ndarray,
    rng: np.random.Generator,
    max_angle: float,
    background: Sequence[int] = (255, 255, 255),
) -> np.ndarray:
    """Rotate in place around the center.

    The canvas keeps its original dimensions (``expand=False``), so every
    destination pixel is defined -- either by transformed source pixels or by
    the explicit fill color. There is no expand/resize interaction that could
    shift the crop window out of bounds later.
    """
    angle = float(rng.uniform(-max_angle, max_angle))
    if angle == 0.0:
        return image
    pil = Image.fromarray(image, mode="RGB").rotate(
        angle,
        resample=Image.BILINEAR,
        expand=False,
        fillcolor=tuple(int(v) for v in background),
    )
    return np.asarray(pil, dtype=np.uint8)


def center_crop(image: np.ndarray, target_h: int, target_w: int) -> np.ndarray:
    """Deterministic center crop with clamped coordinates.

    The resize stage guarantees the image is at least the target size; the
    explicit guards make an out-of-bounds crop impossible even if that
    assumption is broken by a custom stage.
    """
    h, w = image.shape[:2]
    if h < target_h or w < target_w:
        raise TransformError(
            "center_crop",
            f"image {w}x{h} smaller than crop target {target_w}x{target_h}",
        )
    top = (h - target_h) // 2
    left = (w - target_w) // 2
    return np.ascontiguousarray(image[top : top + target_h, left : left + target_w])


def normalize(
    image: np.ndarray,
    mean: Sequence[float] = DEFAULT_MEAN,
    std: Sequence[float] = DEFAULT_STD,
) -> np.ndarray:
    """Scale uint8 RGB to float32 CHW and apply channel-wise normalization.

    The division happens before normalization, so the mean/std are stated on
    the [0, 1] scale. Channels stay in RGB order; only the axis layout
    changes (HWC -> CHW).
    """
    if image.ndim != 3 or image.shape[2] != 3:
        raise TransformError("normalize", f"expected HWC RGB, got shape {image.shape}")
    if not np.isfinite(image).all():
        raise TransformError("normalize", "non-finite pixel values before normalization")

    work = image.astype(np.float32) / 255.0
    mean_arr = np.asarray(mean, dtype=np.float32).reshape(3, 1, 1)
    std_arr = np.asarray(std, dtype=np.float32).reshape(3, 1, 1)
    if np.any(std_arr == 0):
        raise TransformError("normalize", "std must not contain zeros")
    out = (work.transpose(2, 0, 1) - mean_arr) / std_arr
    return np.ascontiguousarray(out, dtype=np.float32)


@dataclass(frozen=True)
class TransformChain:
    """The full, ordered preprocessing chain with fixed output spec."""

    target_size: tuple[int, int] = (224, 224)  # (height, width)
    min_side: int = 256
    flip_prob: float = 0.5
    brightness: float = 0.2
    contrast: float = 0.2
    max_rotation: float = 15.0
    mean: tuple[float, float, float] = DEFAULT_MEAN
    std: tuple[float, float, float] = DEFAULT_STD
    background: tuple[int, int, int] = (255, 255, 255)

    def apply(self, image: np.ndarray, rng: np.random.Generator) -> np.ndarray:
        """Run every stage on an already-loaded array; return CHW float32."""
        x = to_rgb_uint8(image, self.background)
        x = resize_min_side(x, self.min_side)
        x = horizontal_flip(x, rng, self.flip_prob)
        x = brightness_contrast(x, rng, self.brightness, self.contrast)
        x = rotate(x, rng, self.max_rotation, self.background)
        x = center_crop(x, self.target_size[0], self.target_size[1])
        return normalize(x, self.mean, self.std)

    def process_path(self, path, sample_id: str, run_seed: int) -> np.ndarray:
        """Load a file and run the full chain with its deterministic RNG."""
        raw = load_image_rgb(path)
        return self.apply(raw, sample_rng(sample_id, run_seed))
