"""Batch configuration objects."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from pathlib import Path

from image_pipeline.transforms import DEFAULT_MEAN, DEFAULT_STD


@dataclass(frozen=True)
class BatchConfig:
    """Everything needed to describe one reproducible batch run.

    Outputs always have shape ``(channels, target_height, target_width)`` and
    dtype ``float32``; the on-disk layout is::

        output_dir/
            outputs/<sample_id>.npy   # atomic write, never half-written
            state/success.jsonl       # one record per finished sample
            state/failures.jsonl      # one record per failed attempt
            state/manifest.json       # aggregate summary
            locks/<sample_id>.lock/   # per-sample cross-process locks
            tmp/                      # staging area for atomic writes
    """

    input_dir: Path
    output_dir: Path
    target_height: int = 224
    target_width: int = 224
    channels: int = 3
    min_side: int = 256
    flip_prob: float = 0.5
    brightness: float = 0.2
    contrast: float = 0.2
    max_rotation: float = 15.0
    mean: tuple[float, ...] = DEFAULT_MEAN
    std: tuple[float, ...] = DEFAULT_STD
    background: tuple[int, ...] = (255, 255, 255)
    run_seed: int = 1234
    # Retry samples that previously failed (default: skip them like successes).
    retry_failed: bool = False
    # Process at most this many pending samples; None means the whole batch.
    limit: int | None = None
    # Seconds before an abandoned lock may be adopted by another process.
    stale_lock_seconds: float = 600.0
    extensions: tuple[str, ...] = field(
        default_factory=lambda: (
            ".png",
            ".jpg",
            ".jpeg",
            ".bmp",
            ".gif",
            ".tif",
            ".tiff",
            ".webp",
        )
    )

    def __post_init__(self) -> None:
        if self.channels != 3:
            raise ValueError("only 3-channel RGB output is supported")
        if self.target_height <= 0 or self.target_width <= 0:
            raise ValueError("target dimensions must be positive")
        if self.min_side < min(self.target_height, self.target_width):
            raise ValueError(
                "min_side must be >= the smallest target dimension so the "
                "center crop can never go out of bounds"
            )
        if not (0.0 <= self.flip_prob <= 1.0):
            raise ValueError("flip_prob must be in [0, 1]")
        if len(self.mean) != self.channels or len(self.std) != self.channels:
            raise ValueError("mean/std length must match channels")
        if any(float(s) == 0.0 for s in self.std):
            raise ValueError("std values must be non-zero")
        if self.limit is not None and self.limit <= 0:
            raise ValueError("limit must be positive or None")

    @property
    def output_shape(self) -> tuple[int, int, int]:
        return (self.channels, self.target_height, self.target_width)

    @property
    def outputs_dir(self) -> Path:
        return Path(self.output_dir) / "outputs"

    @property
    def state_dir(self) -> Path:
        return Path(self.output_dir) / "state"

    @property
    def locks_dir(self) -> Path:
        return Path(self.output_dir) / "locks"

    @property
    def tmp_dir(self) -> Path:
        return Path(self.output_dir) / "tmp"

    def to_dict(self) -> dict:
        data = asdict(self)
        data["input_dir"] = str(self.input_dir)
        data["output_dir"] = str(self.output_dir)
        return data
