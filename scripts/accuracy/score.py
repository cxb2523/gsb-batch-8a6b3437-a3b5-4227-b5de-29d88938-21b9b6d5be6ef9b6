"""Score reconstruction accuracy against the labelled pages from generate.cjs.

Usage (from the repository root, with the OCR environment active):
    python scripts/accuracy/score.py --label current
    python scripts/accuracy/score.py --label after-fix --compare reports/accuracy/current.json

Elements are paired one-to-one by box overlap (IoU >= 0.5, best pairs first).
A found element counts as correct only when its type also matches.
These are synthetic development pages, not a real-world benchmark.
"""
import argparse
import difflib
import json
import statistics
import sys
import time
from pathlib import Path

TYPES = ["text", "button", "input", "container", "image"]
ROOT = Path(__file__).resolve().parents[2]
PLAYWRIGHT = None


def iou(a, b):
    w = min(a["x"] + a["width"], b["x"] + b["width"]) - max(a["x"], b["x"])
    h = min(a["y"] + a["height"], b["y"] + b["height"]) - max(a["y"], b["y"])
    if w <= 0 or h <= 0:
        return 0.0
    inter = w * h
    return inter / (a["width"] * a["height"] + b["width"] * b["height"] - inter)


def pair(truth, predicted, threshold):
    candidates = sorted(((iou(t, p), i, j) for i, t in enumerate(truth) for j, p in enumerate(predicted)), reverse=True)
    used_t, used_p, pairs = set(), set(), []
    for score, i, j in candidates:
        if score < threshold:
            break
        if i in used_t or j in used_p:
            continue
        used_t.add(i); used_p.add(j); pairs.append((i, j, score))
    return pairs


def label_of(e):
    return e.get("placeholder") or e.get("text") or ""


def rgb(value):
    return [int(value[k:k + 2], 16) for k in (1, 3, 5)] if value and len(value) == 7 else None


def mean(values):
    return round(statistics.fmean(values), 3) if values else None


def score(dataset, backend, threshold, render_dir=None):
    sys.path.insert(0, str(Path(backend).resolve()))
    from reconstruct import reconstruct, export  # noqa: E402
    rendered = []

    totals = {"truth": 0, "predicted": 0, "found": 0, "correct": 0}
    per_type = {t: {"truth": 0, "predicted": 0, "correct": 0} for t in TYPES}
    confusion = {t: {p: 0 for p in TYPES + ["missed"]} for t in TYPES}
    ious, offsets, size_errors, text_scores, colour_errors, seconds, pages = [], [], [], [], [], [], []
    family_hits, weight_hits = [], []
    tag_hits, heading = [], {"truth": 0, "predicted": 0, "correct": 0}
    try:
        from app.semantics import structure  # noqa: E402
    except ImportError:  # older backends have no semantic markup
        structure = None
    for truth_file in sorted(Path(dataset).glob("page-*.json")):
        truth = json.loads(truth_file.read_text())
        start = time.perf_counter()
        layout = reconstruct(truth_file.with_suffix(".png").read_bytes())
        seconds.append(time.perf_counter() - start)
        gt, pred = truth["elements"], layout["elements"]
        pairs = pair(gt, pred, threshold)
        tags = structure(layout)[0] if structure else {}
        is_heading = lambda tag: tag in ("h1", "h2", "h3")
        heading["truth"] += sum(is_heading(e.get("tag")) for e in gt if e["type"] == "text")
        heading["predicted"] += sum(is_heading(tags.get(e["id"])) for e in pred if e["type"] == "text")
        if render_dir:
            document, css = export(layout)
            (render_dir / f"{truth['name']}.html").write_text(document.replace('<link rel="stylesheet" href="styles.css">', '<style>' + css + '</style>'))
            rendered.append((truth_file, truth, [(gt[i], pred[j]) for i, j, _ in pairs if gt[i]["type"] == "text" and pred[j]["type"] == "text"]))
        matched = {i for i, _, _ in pairs}
        correct = 0
        totals["truth"] += len(gt); totals["predicted"] += len(pred); totals["found"] += len(pairs)
        for e in gt:
            per_type[e["type"]]["truth"] += 1
        for e in pred:
            per_type.setdefault(e["type"], {"truth": 0, "predicted": 0, "correct": 0})["predicted"] += 1
        for i, j, overlap in pairs:
            t, p = gt[i], pred[j]
            confusion[t["type"]][p["type"] if p["type"] in TYPES else "container"] += 1
            ious.append(overlap)
            offsets.append(statistics.fmean([abs(t["x"] - p["x"]), abs(t["y"] - p["y"]),
                                             abs(t["x"] + t["width"] - p["x"] - p["width"]),
                                             abs(t["y"] + t["height"] - p["y"] - p["height"])]))
            if t["type"] == p["type"]:
                correct += 1
                per_type[t["type"]]["correct"] += 1
            if t["type"] in ("text", "button", "input") and label_of(t):
                text_scores.append(difflib.SequenceMatcher(None, label_of(t).lower(), label_of(p).lower()).ratio())
            if t["type"] == "text" and p["type"] == "text" and t.get("tag"):
                tag_hits.append(tags.get(p["id"], "div") == t["tag"])
                heading["correct"] += is_heading(t["tag"]) and is_heading(tags.get(p["id"]))
            if t["type"] == "text" and p["type"] == "text":
                if p.get("font_size"):
                    size_errors.append(abs(t["font_size"] - p["font_size"]))
                # Family and weight are judged on lines of 4+ characters; a few letters cannot tell fonts apart.
                if len(t.get("text", "")) >= 4 and "\n" not in t.get("text", ""):
                    family_hits.append(p.get("font_family", "sans-serif") == truth.get("family"))
                    weight_hits.append(p.get("font_weight", 400) == t.get("font_weight", 400))
                a, b = rgb(t.get("color")), rgb(p.get("color"))
                if a and b:
                    colour_errors.append(statistics.fmean(abs(x - y) for x, y in zip(a, b)))
        for i, e in enumerate(gt):
            if i not in matched:
                confusion[e["type"]]["missed"] += 1
        totals["correct"] += correct
        pages.append({"name": truth["name"], "truth": len(gt), "predicted": len(pred), "found": len(pairs), "correct": correct,
                      "f1": round(2 * correct / max(1, len(gt) + len(pred)), 3)})

    def prf(correct, truth, predicted):
        p, r = correct / predicted if predicted else 0.0, correct / truth if truth else 0.0
        return {"precision": round(p, 3), "recall": round(r, 3), "f1": round(2 * p * r / (p + r), 3) if p + r else 0.0}

    result = {
        "pages": len(pages), "iou_threshold": threshold,
        "overall": {**prf(totals["correct"], totals["truth"], totals["predicted"]), **totals,
                    "found_recall": round(totals["found"] / max(1, totals["truth"]), 3)},
        "per_type": {t: {**prf(v["correct"], v["truth"], v["predicted"]), **v} for t, v in per_type.items()},
        "confusion": confusion,
        "semantics": {"tag_correct": mean(tag_hits), "headings": prf(heading["correct"], heading["truth"], heading["predicted"])},
        "boxes": {"mean_iou": mean(ious), "mean_edge_error_px": mean(offsets)},
        "text": {"label_similarity": mean(text_scores), "font_size_error_px": mean(size_errors), "colour_error_0_255": mean(colour_errors),
                 "font_family_correct": mean(family_hits), "font_weight_correct": mean(weight_hits)},
        "seconds_per_page": {"median": round(statistics.median(seconds), 3), "max": round(max(seconds), 3)},
        "worst_pages": sorted(pages, key=lambda p: p["f1"])[:5],
    }
    if render_dir:
        result["visual"] = visual(render_dir, rendered)
    return result


def visual(render_dir, rendered):
    """Render every export in a browser and compare it with the screenshot."""
    import subprocess
    import numpy as np
    from PIL import Image
    (render_dir / "pages.json").write_text(json.dumps([{"name": t["name"], **t["viewport"]} for _, t, _ in rendered]))
    (render_dir / "fonts.css").write_text(font_faces())
    subprocess.run(["node", str(ROOT / "scripts/accuracy/render.cjs"), PLAYWRIGHT, str(render_dir)], check=True)
    page_errors, offsets, size_errors = [], [], []
    for truth_file, truth, text_pairs in rendered:
        a = np.asarray(Image.open(truth_file.with_suffix(".png")).convert("RGB")).astype(int)
        b = np.asarray(Image.open(render_dir / f"{truth['name']}.png").convert("RGB")).astype(int)
        h, w = min(a.shape[0], b.shape[0]), min(a.shape[1], b.shape[1])
        a, b = a[:h, :w], b[:h, :w]
        page_errors.append(np.abs(a - b).mean())
        for t, _ in text_pairs:
            box = ink_box(a, t), ink_box(b, t)
            if None in box:
                continue
            (ax, ay, aw, ah), (bx, by, bw, bh) = box
            offsets.append((abs(ax - bx) + abs(ay - by)) / 2)
            size_errors.append((abs(aw - bw) + abs(ah - bh)) / 2)
    return {"page_pixel_error": mean(page_errors), "text_offset_px": mean(offsets), "text_size_error_px": mean(size_errors)}


def ink_box(image, t, pad=8):
    """Bounding box of the letters around a labelled text element, in one image."""
    import numpy as np
    y0, x0 = max(0, t["y"] - pad), max(0, t["x"] - pad)
    area = image[y0:t["y"] + t["height"] + pad, x0:t["x"] + t["width"] + pad]
    if area.size == 0:
        return None
    colours, counts = np.unique(area.reshape(-1, 3), axis=0, return_counts=True)
    ys, xs = np.where(np.abs(area - colours[counts.argmax()]).max(axis=2) > 60)
    if len(xs) == 0:
        return None
    return x0 + xs.min(), y0 + ys.min(), xs.max() - xs.min() + 1, ys.max() - ys.min() + 1


def font_faces():
    import base64
    fonts = ROOT / "backend/fonts"
    names = {"inter": "Inter", "roboto": "Roboto", "open-sans": "Open Sans", "montserrat": "Montserrat", "poppins": "Poppins", "lato": "Lato"}
    return "".join(f"@font-face{{font-family:'{names[f.parent.name]}';font-weight:{f.stem};src:url(data:font/woff;base64,{base64.b64encode(f.read_bytes()).decode()}) format('woff')}}"
                   for f in sorted(fonts.glob('*/*.woff')))


def report(result, label, previous=None):
    def delta(path):
        if not previous:
            return ""
        a, b = result, previous
        for key in path:
            a, b = a.get(key) if a else None, b.get(key) if b else None
        if not isinstance(a, (int, float)) or not isinstance(b, (int, float)):
            return ""
        d = a - b
        return f" ({'+' if d >= 0 else ''}{d:.3f})"
    o = result["overall"]
    lines = [f"## Accuracy: {label}", "",
             f"{result['pages']} pages, {o['truth']} labelled elements, {o['predicted']} predicted.", "",
             "| Measure | Value |", "|---|---|",
             f"| Overall F1 (box + type) | {o['f1']}{delta(['overall', 'f1'])} |",
             f"| Precision / recall | {o['precision']}{delta(['overall', 'precision'])} / {o['recall']}{delta(['overall', 'recall'])} |",
             f"| Found, any type (recall) | {o['found_recall']}{delta(['overall', 'found_recall'])} |",
             f"| Mean IoU of found boxes | {result['boxes']['mean_iou']}{delta(['boxes', 'mean_iou'])} |",
             f"| Mean edge error (px) | {result['boxes']['mean_edge_error_px']}{delta(['boxes', 'mean_edge_error_px'])} |",
             f"| Text similarity | {result['text']['label_similarity']}{delta(['text', 'label_similarity'])} |",
             f"| Font size error (px) | {result['text']['font_size_error_px']}{delta(['text', 'font_size_error_px'])} |",
             f"| Text colour error (0-255) | {result['text']['colour_error_0_255']}{delta(['text', 'colour_error_0_255'])} |",
             f"| Font family correct | {result['text'].get('font_family_correct')}{delta(['text', 'font_family_correct'])} |",
             f"| Font weight correct | {result['text'].get('font_weight_correct')}{delta(['text', 'font_weight_correct'])} |",
             f"| Seconds per page (median) | {result['seconds_per_page']['median']} |",
             *([f"| Text tag correct (h1-h3, p, a, div) | {result['semantics']['tag_correct']}{delta(['semantics', 'tag_correct'])} |",
                f"| Headings precision / recall | {result['semantics']['headings']['precision']} / {result['semantics']['headings']['recall']} |"] if result.get('semantics', {}).get('tag_correct') is not None else []),
             *([f"| Rendered page pixel error (0-255) | {result['visual']['page_pixel_error']}{delta(['visual', 'page_pixel_error'])} |",
                f"| Rendered text offset (px) | {result['visual']['text_offset_px']}{delta(['visual', 'text_offset_px'])} |",
                f"| Rendered text size error (px) | {result['visual']['text_size_error_px']}{delta(['visual', 'text_size_error_px'])} |"] if 'visual' in result else []),
             "",
             "| Type | Labelled | Predicted | Precision | Recall | F1 |", "|---|---|---|---|---|---|"]
    for t in TYPES:
        v = result["per_type"][t]
        lines.append(f"| {t} | {v['truth']} | {v['predicted']} | {v['precision']} | {v['recall']} | {v['f1']}{delta(['per_type', t, 'f1'])} |")
    lines += ["", "Rows: labelled type. Columns: what ScreenWeave predicted.", "",
              "| | " + " | ".join(TYPES + ["missed"]) + " |", "|---" * (len(TYPES) + 2) + "|"]
    for t in TYPES:
        lines.append(f"| **{t}** | " + " | ".join(str(result["confusion"][t][p]) for p in TYPES + ["missed"]) + " |")
    return "\n".join(lines)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", default=str(ROOT / "reports/accuracy/dataset"))
    parser.add_argument("--backend", default=str(ROOT / "backend"))
    parser.add_argument("--label", default="current")
    parser.add_argument("--out", default=str(ROOT / "reports/accuracy"))
    parser.add_argument("--compare", help="an earlier result JSON to show changes against")
    parser.add_argument("--iou", type=float, default=0.5)
    parser.add_argument("--render", metavar="PLAYWRIGHT", help="absolute path to node_modules/playwright: also render the exports and compare pixels")
    args = parser.parse_args()
    render_dir = None
    if args.render:
        PLAYWRIGHT = args.render
        render_dir = Path(args.out) / f"{args.label}-render"
        render_dir.mkdir(parents=True, exist_ok=True)
    result = score(args.dataset, args.backend, args.iou, render_dir)
    previous = json.loads(Path(args.compare).read_text()) if args.compare else None
    out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
    (out / f"{args.label}.json").write_text(json.dumps(result, indent=2))
    text = report(result, args.label, previous)
    (out / f"{args.label}.md").write_text(text + "\n")
    print(text)
