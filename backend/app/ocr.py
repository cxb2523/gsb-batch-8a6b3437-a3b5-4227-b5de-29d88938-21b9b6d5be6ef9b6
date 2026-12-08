"""Shared OCR: one loaded engine per process, and full-resolution reading of large screenshots.

Downscaling a 1920 px screenshot to the detector's usual 960 px turns 12 px text into
6 px text, which OCR mostly misses. Reading at full resolution fixes that, but one
large pass needs far more memory than the free server has. So large images are read
in overlapping horizontal strips, each small enough to keep memory near the old level.
"""
import threading

import numpy as np

MAX_SIDE = 2000            # longest side the detector works at; wider images are scaled down to this
PIXEL_BUDGET = 1_000_000   # pixels per detector pass, roughly the old 960 x 960 memory peak
OVERLAP = 120              # strip overlap in working pixels; taller than a typical text line
# A detection box this close to an inner strip edge is treated as possibly degraded.
# Measured on the real detector: boxes within ~10 working px of a hard slice can be
# truncated or garbled even at high confidence, while the overlapping neighbour reads
# them whole. 8 px is inside that band and well below the 120 px overlap.
EDGE_MARGIN = 8
_engines = {}
_lock = threading.Lock()


def get_engine(factory):
    """Return a cached engine built by `factory` (the RapidOCR class, or a test double)."""
    with _lock:
        engine = _engines.get(factory)
        if engine is None:
            engine = factory(intra_op_num_threads=2, inter_op_num_threads=1,
                             max_side_len=MAX_SIDE, det_limit_side_len=MAX_SIDE, det_limit_type="max")
            _engines[factory] = engine
        return engine


def _box(polygon):
    points = np.asarray(polygon, dtype=float)
    (x0, y0), (x1, y1) = points.min(axis=0), points.max(axis=0)
    return x0, y0, x1, y1


def _overlap(a, b):
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0.0
    smaller = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
    return w * h / max(smaller, 1e-6)


def read_text(engine, rgb):
    """Run OCR on an RGB array. Returns [(polygon, text, confidence)] in source pixels."""
    height, width = rgb.shape[:2]
    scale = min(1.0, MAX_SIDE / max(width, height))
    image = rgb
    if scale < 1.0:
        import cv2
        image = cv2.resize(rgb, (max(1, round(width * scale)), max(1, round(height * scale))), interpolation=cv2.INTER_AREA)
    h, w = image.shape[:2]
    bgr = np.ascontiguousarray(image[:, :, ::-1])
    if w * h <= PIXEL_BUDGET:
        strips = [(0, h)]
    else:
        strip = max(OVERLAP * 3, PIXEL_BUDGET // w)
        starts = list(range(0, max(1, h - OVERLAP), strip - OVERLAP))
        strips = [(y, min(h, y + strip)) for y in starts]
    found = []
    for top, bottom in strips:
        result, _ = engine(bgr[top:bottom], use_cls=False)
        for polygon, text, confidence in result or []:
            points = [[x / scale, (y + top) / scale] for x, y in polygon]
            # A box hugging an inner strip edge may be a degraded/cut reading; the
            # neighbouring strip sees the same line whole and is preferred in dedup.
            _, y0, _, y1 = _box(polygon)
            edge = (top > 0 and y0 <= EDGE_MARGIN) or (bottom < h and y1 >= bottom - top - EDGE_MARGIN)
            found.append({"points": points, "text": text, "confidence": float(confidence), "edge": edge})
    if len(strips) > 1:
        found = _deduplicate(found)
    results = []
    for item in found:
        for points, text, confidence in _split_far_apart(engine, rgb, item):
            results.append((points, _restore_spaces(engine, rgb, points, text), confidence))
    return results


def _ink_runs(rgb, points, min_gap):
    """Column ranges with letters in them, split wherever the gap is at least `min_gap` pixels."""
    x0, y0, x1, y1 = (int(round(v)) for v in _box(points))
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(rgb.shape[1], x1), min(rgb.shape[0], y1)
    if y1 - y0 < 4 or x1 <= x0:
        return x0, y0, x1, y1, []
    crop = rgb[y0:y1, x0:x1].astype(int)
    edge = np.concatenate([crop[0], crop[-1]])
    colours, counts = np.unique(edge, axis=0, return_counts=True)
    ink = (np.abs(crop - colours[counts.argmax()]).max(axis=2) > 40).any(axis=0)
    columns = np.flatnonzero(ink)
    runs = []
    if len(columns):
        start = previous = columns[0]
        for c in columns[1:]:
            if c - previous - 1 >= min_gap:
                runs.append((start, previous + 1))
                start = c
            previous = c
        runs.append((start, previous + 1))
    return x0, y0, x1, y1, runs


def _restore_spaces(engine, rgb, points, text):
    """The OCR model sometimes drops spaces ("Inviteyourteam"). When the letters show more word
    gaps than the text has spaces, read each word separately and join them with spaces."""
    x0, y0, x1, y1, words = _ink_runs(rgb, points, 0)
    height = y1 - y0
    if height < 6 or len(text) < 6:
        return text
    _, _, _, _, words = _ink_runs(rgb, points, max(3, round(height * .3)))
    if len(words) - 1 <= text.count(' ') or len(words) > 40:
        return text
    pieces = []
    for a, b in words:
        pad = max(1, height // 8)
        crop = np.ascontiguousarray(rgb[y0:y1, max(0, x0 + a - pad):min(rgb.shape[1], x0 + b + pad)][:, :, ::-1])
        read, _ = engine(crop, use_det=False, use_cls=False)
        if not read or not read[0][0].strip():
            return text
        pieces.append(read[0][0].strip())
    joined = ' '.join(pieces)
    # Keep the new reading only if it has the same letters as the old one.
    import difflib
    if difflib.SequenceMatcher(None, joined.replace(' ', ''), text.replace(' ', '')).ratio() < .85:
        return text
    return joined


def _split_far_apart(engine, rgb, item):
    """OCR sometimes reads neighbouring labels (nav links, a row of buttons) as one line.
    Split a line where its ink has a gap wider than the text is tall, and read each part again."""
    x0, y0, x1, y1 = (int(round(v)) for v in _box(item["points"]))
    x0, y0, x1, y1 = max(0, x0), max(0, y0), min(rgb.shape[1], x1), min(rgb.shape[0], y1)
    whole = [(item["points"], item["text"], item["confidence"])]
    height = y1 - y0
    if height < 4 or x1 - x0 < height * 3:
        return whole
    crop = rgb[y0:y1, x0:x1].astype(int)
    edge = np.concatenate([crop[0], crop[-1]])
    colours, counts = np.unique(edge, axis=0, return_counts=True)
    background = colours[counts.argmax()]
    ink = (np.abs(crop - background).max(axis=2) > 40).any(axis=0)
    columns = np.flatnonzero(ink)
    if len(columns) == 0:
        return whole
    # Background just above and below the line, per column: a change marks separate controls.
    above, below = rgb[max(0, y0 - 3), x0:x1].astype(int), rgb[min(rgb.shape[0] - 1, y1 + 2), x0:x1].astype(int)
    surround = (above + below) / 2

    def separate(a, b):
        gap = b - a
        if gap > height * .95:  # far apart on the same background: separate labels
            return True
        if gap > height * .5:   # closer, but split if the background changes between them
            left, middle, right = surround[max(0, a - 3):a].mean(0), surround[a:b].mean(0), surround[b:b + 3].mean(0)
            return np.abs(middle - left).max() > 24 or np.abs(middle - right).max() > 24
        return False

    parts, start, previous = [], columns[0], columns[0]
    for c in columns[1:]:
        if separate(previous + 1, c):
            parts.append((start, previous + 1))
            start = c
        previous = c
    parts.append((start, previous + 1))
    if len(parts) < 2:
        return whole
    out = []
    for a, b in parts:
        pad = max(2, height // 4)
        left, right = max(0, x0 + a - pad), min(rgb.shape[1], x0 + b + pad)
        piece = np.ascontiguousarray(rgb[y0:y1, left:right][:, :, ::-1])
        read, _ = engine(piece, use_det=False, use_cls=False)
        text, confidence = (read[0][0], float(read[0][1])) if read else ("", 0.0)
        if not text.strip():
            return whole  # could not read a part; keep the original line rather than lose words
        points = [[x0 + a, y0], [x0 + b, y0], [x0 + b, y1], [x0 + a, y1]]
        out.append((points, text.strip(), min(confidence, item["confidence"])))
    return out


def _deduplicate(found):
    """Drop lines read twice in the overlap between strips.

    When the same line appears more than once, keep the most complete reading: a box
    not hugging a strip edge (``edge=False``) beats an edge-affected one, regardless of
    confidence, because edge-affected detections can be truncated or garbled even when
    the model is confident. Among equally complete readings the higher confidence wins.
    Items are visited in that preference order, so the first reader of a physical line
    is kept and every later overlapping reading of it is discarded.
    """
    kept = []
    boxes = [_box(item["points"]) for item in found]
    order = sorted(range(len(found)),
                   key=lambda i: (found[i]["edge"], -found[i]["confidence"]))
    for i in order:
        if any(_overlap(boxes[i], boxes[j]) > 0.5 for j in kept):
            continue
        kept.append(i)
    return [found[i] for i in sorted(kept, key=lambda i: (boxes[i][1], boxes[i][0]))]
