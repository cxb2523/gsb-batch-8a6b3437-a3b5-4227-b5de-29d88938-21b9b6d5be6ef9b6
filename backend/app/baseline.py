"""Upload safety checks shared by every endpoint that accepts an image."""

from io import BytesIO

import numpy as np
from PIL import Image, UnidentifiedImageError

MAX_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 4_000_000


def inspect_image(payload: bytes) -> dict:
    """Reject empty, oversized, non-PNG/JPEG or malformed images and return their size."""
    if not payload or len(payload) > MAX_BYTES:
        raise ValueError("Image must contain between 1 byte and 5 MiB.")
    try:
        with Image.open(BytesIO(payload)) as source:
            if source.format not in {"PNG", "JPEG"}:
                raise ValueError("Only PNG and JPEG images are supported.")
            if source.width * source.height > MAX_PIXELS:
                raise ValueError("Image exceeds the 4 megapixel limit.")
            source.load()
            rgb = np.asarray(source.convert("RGB"))
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise ValueError("Invalid or unsafe image.") from exc
    return {"width": rgb.shape[1], "height": rgb.shape[0]}
