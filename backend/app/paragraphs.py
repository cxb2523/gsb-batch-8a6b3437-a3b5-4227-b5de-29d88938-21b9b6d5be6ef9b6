"""Join OCR lines that belong to one wrapped paragraph into a single text element.

OCR returns one box per line. A wrapped paragraph should be one editable text block, so
it re-flows when the text changes. Lines are joined only when they look like the same
paragraph: same style, aligned edges, line-spaced gaps, and a break that a browser would
have made (the next line's first word would not have fitted on the previous line).
"""
import statistics


def _colour_distance(a, b):
    if not a or not b:
        return 0
    return max(abs(int(a[i:i + 2], 16) - int(b[i:i + 2], 16)) for i in (1, 3, 5))


def _same_style(a, b):
    # Font estimates are noisy on short lines (few letters), so only clear differences split.
    size_a, size_b = a.get("font_size") or a["height"], b.get("font_size") or b["height"]
    return (abs(size_a - size_b) <= max(2, .22 * max(size_a, size_b))
            and .7 <= a["height"] / max(1, b["height"]) <= 1.43
            and _colour_distance(a.get("color"), b.get("color")) <= 64)


def _continues(block, line):
    """Could `line` be the next line of the paragraph `block` (a list of lines)?"""
    last = block[-1]
    if not _same_style(last, line):
        return None
    height = statistics.median(l["height"] for l in block + [line])
    gap = line["y"] - (last["y"] + last["height"])
    if gap < -height * .2 or gap > height * .9:
        return None
    if len(block) > 1:  # keep the rhythm of an existing paragraph
        pitch = statistics.median(b["y"] - a["y"] for a, b in zip(block, block[1:]))
        if abs((line["y"] - last["y"]) - pitch) > max(3, pitch * .2):
            return None
    left = abs(line["x"] - block[0]["x"]) <= max(4, height * .5)
    centre_of = lambda l: l["x"] + l["width"] / 2
    centre = abs(centre_of(line) - centre_of(block[0])) <= max(4, height * .5)
    if not (left or centre):
        return None
    # Paragraph lines are long, and the break must be one a browser would make.
    if len(last["text"]) < 12 or len(line["text"].split()) == 0:
        return None
    right = max(l["x"] + l["width"] for l in block + [line])
    room = right - (last["x"] + last["width"]) if left else (right - min(l["x"] for l in block + [line])) - last["width"]
    first_word = line["text"].split()[0]
    first_word_width = line["width"] * len(first_word) / max(1, len(line["text"]))
    space = line["width"] / max(1, len(line["text"]))
    if first_word_width + space <= room:
        return None
    return "left" if left else "center"


def merge_lines(lines):
    """Group lines into paragraphs. Returns text dicts; merged ones get wrap, line height and alignment."""
    order = sorted(range(len(lines)), key=lambda i: (lines[i]["y"], lines[i]["x"]))
    blocks, used = [], set()
    for i in order:
        if i in used:
            continue
        block, align = [lines[i]], "left"
        used.add(i)
        while True:
            candidates = [(j, _continues(block, lines[j])) for j in order if j not in used and lines[j]["y"] > block[-1]["y"]]
            nxt = next(((j, a) for j, a in candidates if a), None)
            if not nxt:
                break
            used.add(nxt[0])
            block.append(lines[nxt[0]])
            align = nxt[1] if len(block) == 2 else align
        blocks.append((block, align))
    merged = []
    for block, align in blocks:
        if len(block) == 1:
            merged.append(block[0])
            continue
        merged.append(_paragraph(block, align))
    return merged


def _paragraph(block, align):
    pitch = statistics.median(b["y"] - a["y"] for a, b in zip(block, block[1:]))
    first = block[0]
    size = statistics.median(l.get("font_size") or l["height"] for l in block)
    # The OCR box hugs the glyphs; a CSS line box adds half the leading above and below.
    top = max(0, round(first["y"] - (pitch - first["height"]) / 2))
    x0 = min(l["x"] for l in block)
    x1 = max(l["x"] + l["width"] for l in block)
    paragraph = {**first, "x": x0, "y": top, "width": x1 - x0, "height": round(pitch * len(block)),
                 "text": " ".join(l["text"] for l in block), "wrap": True,
                 "line_height": round(min(3.0, max(.5, pitch / size)), 2), "font_size": size,
                 "confidence": min(l.get("confidence", 1) for l in block)}
    if align == "center":
        paragraph["text_align"] = "center"
    return paragraph
