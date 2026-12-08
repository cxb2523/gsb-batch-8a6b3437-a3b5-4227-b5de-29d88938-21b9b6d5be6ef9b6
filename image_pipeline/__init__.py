"""Deterministic, failure-safe image preprocessing pipeline.

The package turns a heterogeneous input directory (grayscale / RGB / RGBA
images of arbitrary resolutions, possibly containing unreadable or invalid
files) into a directory of uniformly sized, fixed-channel, normalized arrays.

Public entry points:

* :class:`~image_pipeline.config.BatchConfig` -- batch configuration
* :class:`~image_pipeline.pipeline.BatchProcessor` -- resumable, concurrency
  safe batch driver
* :data:`~image_pipeline.transforms.TRANSFORM_NAMES` -- the transform chain
"""

from image_pipeline.config import BatchConfig
from image_pipeline.pipeline import BatchProcessor, BatchResult
from image_pipeline.transforms import TRANSFORM_NAMES, TransformChain, TransformError

__all__ = [
    "BatchConfig",
    "BatchProcessor",
    "BatchResult",
    "TransformChain",
    "TransformError",
    "TRANSFORM_NAMES",
]

__version__ = "1.0.0"
