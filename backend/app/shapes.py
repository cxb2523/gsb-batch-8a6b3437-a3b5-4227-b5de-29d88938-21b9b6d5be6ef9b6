"""Estimate rounded geometry; preserve unrecognized small graphics as PNG crops."""
import base64
import io

import cv2
import numpy as np
from PIL import Image
from .media import detect_media, intersection


def dominant(pixels):
    values, counts = np.unique(pixels.reshape(-1, 3), axis=0, return_counts=True)
    return "#" + "".join(f"{int(v):02x}" for v in values[counts.argmax()])


def rounded_mask(width, height, radius):
    yy, xx = np.mgrid[:height, :width]
    dx = np.maximum(np.maximum(radius - xx, xx - (width - 1 - radius)), 0)
    dy = np.maximum(np.maximum(radius - yy, yy - (height - 1 - radius)), 0)
    return (dx * dx + dy * dy <= radius * radius).astype(np.uint8)


def fit_geometry(contour):
    x, y, width, height = cv2.boundingRect(contour)
    scale = min(1.0, 512 / max(width, height))
    w, h = max(2, round(width * scale)), max(2, round(height * scale))
    full = np.zeros((height, width), np.uint8)
    cv2.drawContours(full, [contour - [x, y]], -1, 1, cv2.FILLED)
    target = cv2.resize(full, (w, h), interpolation=cv2.INTER_NEAREST)
    best = (0.0, 0, "rounded-rectangle")
    limit = min(w, h) // 2

    def score_radius(radius):
        mask = rounded_mask(w, h, radius)
        return np.count_nonzero(mask & target) / max(1, np.count_nonzero(mask | target))

    # Coarse pass, then refine around the best radius instead of testing every value.
    step = max(1, limit // 24)
    coarse = max(range(0, limit + 1, step), key=score_radius)
    for radius in range(max(0, coarse - step), min(limit, coarse + step) + 1):
        score = score_radius(radius)
        if score > best[0]:
            best = (score, round(radius / scale), "rounded-rectangle")
    ellipse = np.zeros_like(target)
    cv2.ellipse(ellipse, ((w-1)//2, (h-1)//2), (max(1,(w-1)//2), max(1,(h-1)//2)), 0, 0, 360, 1, -1)
    score = np.count_nonzero(ellipse & target) / max(1, np.count_nonzero(ellipse | target))
    if score > best[0] + 0.015:
        best = (score, min(width, height) // 2, "ellipse")
    return best


def overlap(a, b):
    return max(0, min(a['x']+a['width'], b['x']+b['width'])-max(a['x'], b['x'])) * max(0, min(a['y']+a['height'], b['y']+b['height'])-max(a['y'], b['y']))


def wraps(box, text, padding=2):
    """True when the box fully contains the text with a little room on every side."""
    return (box['x'] + padding <= text['x'] and box['y'] + padding <= text['y']
            and box['x'] + box['width'] - padding >= text['x'] + text['width']
            and box['y'] + box['height'] - padding >= text['y'] + text['height'])


def detect_shapes(rgb, texts):
    media = detect_media(rgb, texts)
    edges = cv2.Canny(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY), 20, 80)
    # Bridge one-pixel gaps caused by antialiased/thin curved borders.
    edges = cv2.morphologyEx(edges, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
    contours, hierarchy = cv2.findContours(edges, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
    candidates = []
    for index, contour in enumerate(contours):
        x, y, w, h = cv2.boundingRect(contour)
        if w < 10 or h < 10:
            continue
        box = {"x": x, "y": y, "width": w, "height": h}
        if any(intersection(box, photo)/(w*h) > .8 for photo in media):
            continue
        # Do not mistake text glyphs or whole words for controls/icons, but keep
        # a tight control (pill button, chip) that fully wraps its label.
        if any(overlap(box, t) / (w*h) > 0.45 and not wraps(box, t) for t in texts):
            continue
        if w > 96 or h > 96:
            if w < 60 or h < 22:
                continue
        score, radius, geometry = fit_geometry(contour)
        if score < 0.94 and (w > 96 or h > 96):
            continue
        candidates.append({**box, "radius": radius, "geometry": geometry,
                           "shape_score": round(score, 3), "contour": contour, "index": index})
    candidates.sort(key=lambda c: -(c['width']*c['height']))
    selected = []
    accepted_indices = set()
    for candidate in candidates:
        if any(max(abs(candidate[k]-b[k]) for k in ('x', 'y', 'width', 'height')) <= 4 for b in selected):
            continue
        # Keep a small icon as one graphic instead of exporting its internal edges.
        ancestor = int(hierarchy[0][candidate['index']][3])
        skip = False
        while ancestor >= 0:
            if ancestor in accepted_indices:
                parent = next(b for b in selected if b['index'] == ancestor)
                if parent['width'] <= 96 and parent['height'] <= 96:
                    skip = True
                    break
            ancestor = int(hierarchy[0][ancestor][3])
        if skip:
            continue
        x, y, w, h = (candidate[k] for k in ('x', 'y', 'width', 'height'))
        mask = np.zeros((h, w), np.uint8)
        cv2.drawContours(mask, [candidate['contour'] - [x, y]], -1, 255, -1)
        interior = cv2.erode(mask, np.ones((7, 7), np.uint8)) > 0
        crop = rgb[y:y+h, x:x+w]
        candidate['background'] = dominant(crop[interior] if interior.any() else crop)
        # A narrow ring just inside the detected contour usually captures its stroke.
        ring = (mask > 0) & ~interior
        background_rgb = np.array([int(candidate['background'][i:i+2], 16) for i in (1, 3, 5)])
        stroke = crop[ring]
        contrasting = stroke[np.linalg.norm(stroke.astype(float) - background_rgb, axis=1) > 18]
        candidate['border'] = dominant(contrasting) if len(contrasting) else candidate['background']
        has_label = any(wraps(candidate, t) for t in texts)
        if w <= 96 and h <= 96 and not has_label and candidate['shape_score'] < 0.94:
            # Preserve the exact curve/details of an icon. This is a raster asset, not editable
            # vector geometry. Small controls with a label or a clean shape stay editable.
            buffer = io.BytesIO()
            Image.fromarray(crop).save(buffer, format='PNG')
            candidate['src'] = 'data:image/png;base64,' + base64.b64encode(buffer.getvalue()).decode('ascii')
        selected.append(candidate)
        accepted_indices.add(candidate['index'])
    shapes = media + [{k: v for k, v in candidate.items() if k not in ('contour', 'index')} for candidate in selected]
    shapes += detect_faint(rgb, shapes)
    shapes += detect_dividers(rgb, shapes, texts)
    return sorted(shapes, key=lambda b: -b['width']*b['height'])


def _page_colour(rgb):
    """The page background: the most common colour around the image's outer edge.
    (A large card can cover more of the image than the page itself does.)"""
    frame = np.concatenate([rgb[:4].reshape(-1, 3), rgb[-4:].reshape(-1, 3), rgb[:, :4].reshape(-1, 3), rgb[:, -4:].reshape(-1, 3)])
    colours, counts = np.unique(frame, axis=0, return_counts=True)
    return colours[counts.argmax()].astype(int)


def detect_faint(rgb, existing):
    """Find cards that edge detection misses: a fill only slightly different from the page
    (white on very light grey), or a card with no border and only a soft shadow."""
    page = _page_colour(rgb)
    height, width = rgb.shape[:2]
    differs = (np.abs(rgb.astype(int) - page).max(axis=2) > 3).astype(np.uint8) * 255
    differs = cv2.morphologyEx(differs, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    contours, _ = cv2.findContours(differs, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    found = []
    for contour in contours:
        x, y, w, h = cv2.boundingRect(contour)
        if w < 60 or h < 24 or w * h > width * height * .9:
            continue
        box = {"x": x, "y": y, "width": w, "height": h}
        if any(max(abs(box[k] - e[k]) for k in ('x', 'y', 'width', 'height')) <= 6 for e in existing + found):
            continue
        # A card's outline differs from the page all the way round; a line of text or an
        # icon only touches its bounding box in a few places.
        band = np.zeros((h, w), bool)
        band[:2, :] = band[-2:, :] = band[:, :2] = band[:, -2:] = True
        inside = differs[y:y + h, x:x + w] > 0
        rounded = cv2.drawContours(np.zeros((h, w), np.uint8), [contour - [x, y]], -1, 1, cv2.FILLED) > 0
        if (inside & band & rounded).sum() / max(1, (band & rounded).sum()) < .9:
            continue
        score, radius, geometry = fit_geometry(contour)
        if score < .9:
            continue
        crop = rgb[y:y + h, x:x + w]
        interior = cv2.erode(rounded.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
        fill = dominant(crop[interior] if interior.any() else crop)
        ring = crop[rounded & ~interior]
        fill_rgb = np.array([int(fill[i:i + 2], 16) for i in (1, 3, 5)])
        edge = ring[np.abs(ring.astype(int) - fill_rgb).max(axis=1) > 3]
        found.append({**box, "radius": radius, "geometry": geometry, "shape_score": round(score, 3),
                      "background": fill, "border": dominant(edge) if len(edge) else fill,
                      "border_width": 1 if len(edge) else 0})
    return found


def detect_dividers(rgb, existing, texts):
    """Thin horizontal or vertical rules (section dividers) that the shape pass drops as too small."""
    page = _page_colour(rgb)
    differs = (np.abs(rgb.astype(int) - page).max(axis=2) > 12).astype(np.uint8)
    found = []
    for kernel in ((60, 1), (1, 60)):
        lines = cv2.morphologyEx(differs, cv2.MORPH_OPEN, np.ones((kernel[1], kernel[0]), np.uint8))
        contours, _ = cv2.findContours(lines, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for contour in contours:
            x, y, w, h = cv2.boundingRect(contour)
            thin, long = min(w, h), max(w, h)
            if thin > 3 or long < 60:
                continue
            box = {"x": x, "y": y, "width": w, "height": h}
            # Edges of cards, inputs and buttons, and streaks inside photos, are not dividers.
            if any(_touches_edge(box, e) or ('src' in e and intersection(box, e) > 0) for e in existing) \
                    or any(overlap(box, t) > 0 for t in texts):
                continue
            pixels = rgb[y:y + h, x:x + w].reshape(-1, 3).astype(float)
            if pixels.std(axis=0).max() > 12:  # a rule is one flat colour
                continue
            colour = dominant(rgb[y:y + h, x:x + w])
            found.append({**box, "radius": 0, "geometry": "rounded-rectangle", "shape_score": 1.0,
                          "background": colour, "border": colour, "border_width": 0, "divider": True})
    # Lines that meet at their ends (allowing for rounded corners) outline a box (an undetected card), not separate dividers.
    def meets(a, b):
        return any(abs(pa[0] - pb[0]) <= 12 and abs(pa[1] - pb[1]) <= 12 for pa in _ends(a) for pb in _ends(b))
    return [line for line in found if not any(other is not line and meets(line, other) for other in found)]


def _ends(line):
    if line['width'] >= line['height']:
        return [(line['x'], line['y']), (line['x'] + line['width'], line['y'])]
    return [(line['x'], line['y']), (line['x'], line['y'] + line['height'])]


def _touches_edge(line, shape, slack=3):
    inside_x = shape['x'] - slack <= line['x'] and line['x'] + line['width'] <= shape['x'] + shape['width'] + slack
    inside_y = shape['y'] - slack <= line['y'] and line['y'] + line['height'] <= shape['y'] + shape['height'] + slack
    near_y = min(abs(line['y'] - shape['y']), abs(line['y'] + line['height'] - shape['y'] - shape['height'])) <= slack
    near_x = min(abs(line['x'] - shape['x']), abs(line['x'] + line['width'] - shape['x'] - shape['width'])) <= slack
    return (inside_x and near_y) or (inside_y and near_x)
