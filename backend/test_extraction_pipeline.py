"""Regressions for the large-screenshot read -> separate -> layer -> export chain.

Covers:
  * strip seam duplicates: the complete interior reading wins over a confident but
    edge-degraded one, and a line is emitted exactly once;
  * cleaned backgrounds keep their natural dimensions and stay under the encoding cap;
  * repeated and back-to-back extractions are stable and cannot cross-contaminate.
"""
import base64
import io
import unittest
from unittest.mock import patch

import numpy as np
from PIL import Image, ImageDraw, ImageFont

from app import ocr
from app.media import LARGE_SOURCE_LIMIT, image_source
from app.text_extraction import extract_text

FONT = "C:/Windows/Fonts/arial.ttf"


def rect(x0, y0, x1, y1):
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]


def item(points, text, confidence, edge):
    return {"points": points, "text": text, "confidence": confidence, "edge": edge}


class SeamDedupTests(unittest.TestCase):
    def test_interior_reading_beats_confident_edge_reading(self):
        # The edge box is more confident but garbled; the interior box is the whole line.
        garbled = item(rect(0, 100, 300, 130), "Garb@led cut", 0.97, True)
        clean = item(rect(0, 100, 300, 131), "Clean whole line", 0.80, False)
        for order in ((garbled, clean), (clean, garbled)):  # input order must not matter
            with self.subTest(order=order):
                out = ocr._deduplicate(list(order))
                self.assertEqual(len(out), 1)
                self.assertEqual(out[0]["text"], "Clean whole line")
                self.assertFalse(out[0]["edge"])

    def test_two_edge_readings_keep_higher_confidence_once(self):
        # Same physical line seen in two strips; boxes must overlap beyond the 0.5 bar.
        a = item(rect(0, 100, 300, 130), "Same line", 0.90, True)
        b = item(rect(0, 101, 300, 130), "Same line", 0.70, True)
        self.assertGreater(ocr._overlap(ocr._box(a["points"]), ocr._box(b["points"])), 0.5)
        out = ocr._deduplicate([a, b])
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]["confidence"], 0.90)

    def test_distinct_nearby_lines_are_both_kept(self):
        a = item(rect(0, 100, 300, 128), "Line one", 0.9, False)
        b = item(rect(0, 132, 300, 160), "Line two", 0.9, False)
        out = ocr._deduplicate([a, b])
        self.assertEqual(sorted(x["text"] for x in out), ["Line one", "Line two"])

    def test_edge_margin_is_wider_than_the_old_two_px_band(self):
        self.assertGreaterEqual(ocr.EDGE_MARGIN, 8)
        self.assertLess(ocr.EDGE_MARGIN, ocr.OVERLAP)


class BackgroundDimensionTests(unittest.TestCase):
    def decode(self, src):
        return Image.open(io.BytesIO(base64.b64decode(src.split(",", 1)[1])))

    def test_keep_dimensions_preserves_full_size_on_noise(self):
        rng = np.random.default_rng(4)
        arr = rng.integers(0, 256, (1200, 1600, 3), dtype=np.uint8)
        src = image_source(arr, limit=LARGE_SOURCE_LIMIT, keep_dimensions=True)
        self.assertTrue(src.startswith("data:image/jpeg;base64,"))
        self.assertEqual(self.decode(src).size, (1600, 1200))  # natural dimensions kept
        # The whole data URI (not just its base64 payload) must fit the layout cap.
        self.assertLessEqual(len(src), LARGE_SOURCE_LIMIT)

    def test_full_uri_never_overflow_across_worst_case_seeds(self):
        # Near-limit JPEGs must still leave room for the data-URI prefix so schema
        # validation never rejects a cleaned background at the size boundary.
        for seed in range(4):
            arr = np.random.default_rng(seed).integers(0, 256, (1900, 2100, 3), dtype=np.uint8)
            src = image_source(arr, limit=LARGE_SOURCE_LIMIT, keep_dimensions=True)
            self.assertLessEqual(len(src), LARGE_SOURCE_LIMIT)

    def test_default_path_can_still_downscale_small_crops(self):
        # Legacy behaviour for ordinary crops: a tiny cap forces a downscale.
        rng = np.random.default_rng(4)
        arr = rng.integers(0, 256, (400, 400, 3), dtype=np.uint8)
        src = image_source(arr, limit=20_000)  # far too small for any full-size JPEG
        decoded = self.decode(src)
        self.assertLess(decoded.size[0] * decoded.size[1], 400 * 400)
        self.assertLessEqual(len(src.split(",", 1)[1]), 20_000)


def textured_payload(width, height, marker, seed, tint=0):
    rng = np.random.default_rng(seed)
    base = rng.integers(0, 255, (height // 10, width // 10, 3), dtype=np.uint8)
    blocks = np.repeat(np.repeat(base, 10, 0), 10, 1)
    canvas = np.zeros((height, width, 3), np.uint8)
    canvas[:blocks.shape[0], :blocks.shape[1]] = blocks[:height, :width]
    # A per-channel tint gives each image a distinct, deterministic mean colour so the
    # two cleaned backgrounds can be told apart even though both are high-entropy.
    shift = np.array([tint, -tint, 0], dtype=int)
    canvas = np.clip(canvas.astype(int) + shift, 0, 255).astype(np.uint8)
    image = Image.fromarray(canvas)
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype(FONT, 30)
    box = draw.textbbox((40, 120), marker, font=font)
    draw.rectangle((box[0] - 8, box[1] - 6, box[2] + 8, box[3] + 6), fill=(255, 255, 255))
    draw.text((40, 120), marker, font=font, fill=(11, 17, 32))
    stream = io.BytesIO()
    image.save(stream, format="JPEG", quality=90)
    return stream.getvalue(), box


class ExtractionPipelineTests(unittest.TestCase):
    def build(self, marker, seed, tint=0):
        width, height = 1200, 2000
        payload, box = textured_payload(width, height, marker, seed, tint)
        polygon = [[box[0], box[1]], [box[2], box[1]], [box[2], box[3]], [box[0], box[3]]]
        return payload, (width, height), polygon, marker

    def run_extract(self, payload, polygon, marker):
        with patch("app.text_extraction.RapidOCR") as engine:
            engine.return_value.return_value = ([(polygon, marker, 0.98)], None)
            return extract_text(payload)

    def test_background_keeps_size_and_text_aligns(self):
        payload, (w, h), polygon, marker = self.build("MARKERALPHA", 1)
        layout = self.run_extract(payload, polygon, marker)
        self.assertEqual(layout["viewport"], {"width": w, "height": h})
        bg = next(e for e in layout["elements"] if e["type"] == "image")
        self.assertEqual((bg["width"], bg["height"]), (w, h))
        decoded = Image.open(io.BytesIO(base64.b64decode(bg["src"].split(",", 1)[1])))
        self.assertEqual(decoded.size, (w, h))  # background pixels match the viewport
        self.assertLessEqual(len(bg["src"]), LARGE_SOURCE_LIMIT)
        # The marker is represented by one or more text layers, each inside the viewport.
        text_layers = [e for e in layout["elements"] if e["type"] == "text"]
        self.assertGreaterEqual(len(text_layers), 1)
        for layer in text_layers:
            self.assertGreaterEqual(layer["x"], 0)
            self.assertGreaterEqual(layer["y"], 0)
            self.assertLessEqual(layer["x"] + layer["width"], w)
            self.assertLessEqual(layer["y"] + layer["height"], h)

    def test_repeated_extraction_is_stable(self):
        payload, _, polygon, marker = self.build("MARKERREPEAT", 2)
        first = self.run_extract(payload, polygon, marker)
        second = self.run_extract(payload, polygon, marker)
        signature = lambda layout: [
            (e["id"], e["type"], round(e["x"], 2), round(e["y"], 2),
             round(e["width"], 2), round(e["height"], 2), e.get("text"))
            for e in layout["elements"]
        ]
        self.assertEqual(signature(first), signature(second))

    def test_consecutive_images_do_not_cross_contaminate(self):
        payload_a, _, polygon_a, marker_a = self.build("MARKERA", 3, tint=60)
        payload_b, _, polygon_b, marker_b = self.build("MARKERB", 4, tint=-60)
        layout_a = self.run_extract(payload_a, polygon_a, marker_a)
        layout_b = self.run_extract(payload_b, polygon_b, marker_b)
        text_a = " ".join(e.get("text", "") for e in layout_a["elements"])
        text_b = " ".join(e.get("text", "") for e in layout_b["elements"])
        self.assertIn(marker_a, text_a)
        self.assertNotIn(marker_b, text_a)
        self.assertIn(marker_b, text_b)
        self.assertNotIn(marker_a, text_b)
        # backgrounds reflect their own image, not the previous one: compare per-channel
        # colour (a grayscale mean would cancel an opposing red/green tint).
        def bg_channels(layout):
            src = next(e for e in layout["elements"] if e["type"] == "image")["src"]
            return np.asarray(Image.open(io.BytesIO(base64.b64decode(src.split(",", 1)[1])))).reshape(-1, 3).mean(0)
        channels_a, channels_b = bg_channels(layout_a), bg_channels(layout_b)
        self.assertGreater(np.abs(channels_a - channels_b).max(), 20.0)


if __name__ == "__main__":
    unittest.main()
