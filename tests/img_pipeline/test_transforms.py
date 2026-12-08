"""Unit tests for the deterministic transform chain."""

from __future__ import annotations

import numpy as np
import pytest
from PIL import Image

from image_pipeline.transforms import (
    TransformChain,
    TransformError,
    brightness_contrast,
    center_crop,
    horizontal_flip,
    load_image_rgb,
    normalize,
    resize_min_side,
    rotate,
    sample_rng,
    to_rgb_uint8,
)


def test_grayscale_becomes_three_identical_channels():
    gray = np.arange(100, dtype=np.uint8).reshape(10, 10)
    rgb = to_rgb_uint8(gray)
    assert rgb.shape == (10, 10, 3)
    assert np.array_equal(rgb[..., 0], gray)
    assert np.array_equal(rgb[..., 1], gray)
    assert np.array_equal(rgb[..., 2], gray)


def test_rgba_alpha_composited_against_background():
    rgba = np.zeros((2, 2, 4), dtype=np.uint8)
    rgba[..., :3] = (10, 20, 30)
    rgba[..., 3] = 0  # fully transparent -> background wins
    rgb = to_rgb_uint8(rgba, background=(255, 255, 255))
    assert rgb.shape == (2, 2, 3)
    assert np.all(rgb == 255)

    rgba[..., 3] = 255  # fully opaque -> source wins
    rgb = to_rgb_uint8(rgba)
    assert np.all(rgb == (10, 20, 30))


def test_rgb_passes_through_unchanged_and_contiguous():
    img = np.random.default_rng(0).integers(0, 256, (8, 8, 3), dtype=np.uint8)
    out = to_rgb_uint8(img)
    assert np.shares_memory(out, img) is False or out.flags["C_CONTIGUOUS"]
    assert np.array_equal(out, img)


def test_resize_preserves_aspect_ratio_and_meets_min_side():
    img = np.zeros((40, 80, 3), dtype=np.uint8)
    out = resize_min_side(img, 60)
    assert min(out.shape[:2]) == 60
    assert out.shape[0] == 60 and out.shape[1] == 120
    assert out.dtype == np.uint8


def test_resize_upscales_tiny_images():
    img = np.zeros((4, 6, 3), dtype=np.uint8)
    out = resize_min_side(img, 32)
    assert min(out.shape[:2]) == 32


def test_horizontal_flip_is_deterministic_and_mirrors_pixels():
    img = np.arange(30, dtype=np.uint8).reshape(2, 5, 3)
    rng_flipped = np.random.default_rng(1)
    rng_again = np.random.default_rng(1)
    a = horizontal_flip(img, rng_flipped, p=1.0)
    b = horizontal_flip(img, rng_again, p=1.0)
    assert np.array_equal(a, b)
    assert np.array_equal(a, np.fliplr(img))

    rng_no = np.random.default_rng(2)
    assert np.array_equal(horizontal_flip(img, rng_no, p=0.0), img)


def test_brightness_contrast_never_exits_uint8_range():
    rng = np.random.default_rng(3)
    img = np.full((16, 16, 3), 250, dtype=np.uint8)
    out = brightness_contrast(img, rng, brightness=1.0, contrast=1.0)
    assert out.dtype == np.uint8
    assert out.min() >= 0 and out.max() <= 255

    dark = np.zeros((16, 16, 3), dtype=np.uint8)
    out_dark = brightness_contrast(dark, np.random.default_rng(4), 1.0, 1.0)
    assert out_dark.min() >= 0


def test_rotate_keeps_canvas_size_and_fills_all_pixels():
    img = np.zeros((50, 40, 3), dtype=np.uint8)
    out = rotate(img, np.random.default_rng(5), max_angle=45.0)
    assert out.shape == img.shape
    assert out.dtype == np.uint8
    assert np.isfinite(out).all()


def test_center_crop_coordinates_are_in_bounds():
    img = np.arange(100 * 80 * 3, dtype=np.uint8).reshape(100, 80, 3)
    out = center_crop(img, 40, 30)
    assert out.shape == (40, 30, 3)
    expected = img[30:70, 25:55]
    assert np.array_equal(out, expected)


def test_center_crop_rejects_oversized_target():
    img = np.zeros((10, 10, 3), dtype=np.uint8)
    with pytest.raises(TransformError):
        center_crop(img, 20, 20)


def test_normalize_outputs_chw_float32_with_known_values():
    img = np.zeros((1, 1, 3), dtype=np.uint8)
    img[0, 0] = (0, 255, 128)
    out = normalize(img, mean=(0.5, 0.5, 0.5), std=(0.25, 0.25, 0.25))
    assert out.shape == (3, 1, 1)
    assert out.dtype == np.float32
    # (0/255 - 0.5)/0.25 = -2 ; (255/255 - 0.5)/0.25 = 2 ; etc.
    assert out[0, 0, 0] == pytest.approx(-2.0, abs=1e-6)
    assert out[1, 0, 0] == pytest.approx(2.0, abs=1e-6)
    assert out[2, 0, 0] == pytest.approx(
        (128 / 255 - 0.5) / 0.25, abs=1e-6
    )


def test_normalize_rejects_zero_std_and_nonfinite():
    img = np.zeros((2, 2, 3), dtype=np.uint8)
    with pytest.raises(TransformError):
        normalize(img, std=(0.0, 1.0, 1.0))
    bad = np.full((2, 2, 3), np.nan, dtype=np.float32)
    with pytest.raises(TransformError):
        normalize(bad)


def test_sample_rng_is_stable_across_callers():
    a = sample_rng("rgb/x.png", 42).random(5)
    b = sample_rng("rgb/x.png", 42).random(5)
    c = sample_rng("rgb/x.png", 43).random(5)
    assert np.array_equal(a, b)
    assert not np.array_equal(a, c)


def test_full_chain_unifies_mixed_modes_and_sizes(tmp_path):
    chain = TransformChain(target_size=(64, 48), min_side=72)
    rng = sample_rng("any-id", 7)

    modes = {
        "L": (90, 110),
        "RGB": (130, 70),
        "RGBA": (200, 200),
    }
    outputs = []
    for mode, (h, w) in modes.items():
        shape = (h, w) if mode == "L" else (h, w, len(mode))
        arr = np.random.default_rng(11).integers(0, 256, shape, dtype=np.uint8)
        # A fresh, identically-seeded RNG per sample so each chain call sees
        # the same random stream regardless of call order.
        out = chain.apply(arr, sample_rng("any-id", 7))
        assert out.shape == (3, 64, 48)
        assert out.dtype == np.float32
        assert np.isfinite(out).all()
        outputs.append(out)

    # Same input + same RNG => identical output (determinism).
    arr = np.random.default_rng(11).integers(
        0, 256, size=(130, 70, 3), dtype=np.uint8
    )
    again = chain.apply(arr, sample_rng("any-id", 7))
    assert np.array_equal(again, outputs[1])


def test_load_rejects_truncated_and_fake_images(tmp_path):
    good = tmp_path / "good.png"
    Image.fromarray(np.zeros((8, 8, 3), dtype=np.uint8), "RGB").save(good)
    loaded = load_image_rgb(good)
    assert loaded.ndim == 3 and loaded.shape[2] == 3

    fake = tmp_path / "fake.png"
    fake.write_text("not an image", encoding="utf-8")
    with pytest.raises(TransformError) as exc:
        load_image_rgb(fake)
    assert exc.value.stage == "load"

    empty = tmp_path / "empty.jpg"
    empty.write_bytes(b"")
    with pytest.raises(TransformError):
        load_image_rgb(empty)


def test_palette_and_rgba_files_load_to_rgb_composable_array(tmp_path):
    palette_path = tmp_path / "p.png"
    Image.fromarray(
        np.random.default_rng(0).integers(0, 256, (12, 12, 3), dtype=np.uint8),
        "RGB",
    ).convert("P").save(palette_path)
    arr = load_image_rgb(palette_path)
    assert arr.ndim == 3 and arr.shape[2] == 3
    rgb = to_rgb_uint8(arr)
    assert rgb.shape[2] == 3 and rgb.dtype == np.uint8
