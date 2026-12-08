"""Estimate text colour, size, weight and font family by drawing candidate fonts and comparing."""
from functools import lru_cache
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

FONT_PATHS = [Path('C:/Windows/Fonts/arial.ttf'), Path('/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf'), Path('/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf')]
BOLD_PATHS = [Path('C:/Windows/Fonts/arialbd.ttf'), Path('/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf'), Path('/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf')]

FONT_FAMILIES = {
    'sans-serif': (FONT_PATHS, BOLD_PATHS),
    'serif': ([Path('C:/Windows/Fonts/times.ttf'), Path('/usr/share/fonts/truetype/liberation2/LiberationSerif-Regular.ttf'), Path('/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf')], [Path('C:/Windows/Fonts/timesbd.ttf'), Path('/usr/share/fonts/truetype/liberation2/LiberationSerif-Bold.ttf'), Path('/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf')]),
    'monospace': ([Path('C:/Windows/Fonts/cour.ttf'), Path('/usr/share/fonts/truetype/liberation2/LiberationMono-Regular.ttf'), Path('/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf')], [Path('C:/Windows/Fonts/courbd.ttf'), Path('/usr/share/fonts/truetype/liberation2/LiberationMono-Bold.ttf'), Path('/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf')]),
}

# Popular web fonts (SIL Open Font License, see fonts/*/OFL.txt), bundled so matching works offline.
FONT_DIR = Path(__file__).resolve().parents[1] / 'fonts'
WEB_FAMILIES = {'Inter': 'inter', 'Roboto': 'roboto', 'Open Sans': 'open-sans', 'Montserrat': 'montserrat', 'Poppins': 'poppins', 'Lato': 'lato'}
WEIGHTS = (400, 500, 600, 700)
# How much closer a web font or a medium/semibold weight must be before it is chosen.
MARGIN = .08


def candidate_fonts():
    """Every (family, weight, path) we can match against on this machine."""
    out = []
    for family, (regular, bold) in FONT_FAMILIES.items():
        for weight, paths in ((400, regular), (700, bold)):
            path = next((p for p in paths if p.is_file()), None)
            if path:
                out.append((family, weight, str(path)))
    for family, slug in WEB_FAMILIES.items():
        for weight in WEIGHTS:
            path = FONT_DIR / slug / f'{weight}.woff'
            if path.is_file():
                out.append((family, weight, str(path)))
    return out


CANDIDATES = candidate_fonts()


@lru_cache(maxsize=4096)
def reference_font(path, size):
    return ImageFont.truetype(path, size)

def text_style(rgb, box):
    x, y = max(0, int(box['x'])), max(0, int(box['y']))
    crop = rgb[y:min(rgb.shape[0], y+int(box['height'])), x:min(rgb.shape[1], x+int(box['width']))]
    if crop.size == 0:
        return {}
    colors, counts = np.unique(crop.reshape(-1, 3), axis=0, return_counts=True)
    background = colors[counts.argmax()]
    mask = np.linalg.norm(crop.astype(float)-background.astype(float), axis=2) > 35
    if not mask.any():
        return {}
    # Antialiased edges blend text with the background, so small text has many in-between
    # colours. Use only the strongest-contrast pixels (the glyph cores) for the text colour.
    distance = np.linalg.norm(crop.astype(float)-background.astype(float), axis=2)
    core = crop[distance >= distance.max() * .8]
    foreground = np.median(core, axis=0).round().astype(int)
    ys, xs = np.where(mask)
    width, height = int(xs.max()-xs.min()+1), int(ys.max()-ys.min()+1)
    family = 'sans-serif'
    size, weight, best = max(8, round(height*1.3)), 400, float('inf')
    text = box.get('text', '')
    if text:
        # Compare in greyscale at the screenshot's own size: antialiasing carries most of the
        # information about stroke weight and letter shapes in small text.
        distance = np.linalg.norm(crop.astype(float) - background.astype(float), axis=2)
        ink = distance[ys.min():ys.max()+1, xs.min():xs.max()+1] / max(1.0, distance.max())
        fits = []
        for candidate_family, candidate_weight, path in CANDIDATES:
            w100, h100 = _extent(path, 100, text)
            if w100 <= 0 or h100 <= 0:
                continue
            guess = 100 * height / h100
            for candidate in {max(5, min(200, round(guess + d))) for d in (-1, 0, 1)}:
                w, h = _extent(path, candidate, text)
                if w > 0 and h > 0:
                    fits.append((abs(w-width)/max(1,width) + abs(h-height)/max(1,height), candidate, candidate_family, candidate_weight, path))
        # The 24 closest by size get the slower pixel comparison.
        for fit, candidate, candidate_family, candidate_weight, path in sorted(fits)[:24]:
            rendered = _render(path, candidate, text)
            canvas = np.zeros((max(height, rendered.shape[0]), max(width, rendered.shape[1])))
            target = canvas.copy()
            canvas[:rendered.shape[0], :rendered.shape[1]] = rendered
            target[:height, :width] = ink
            # Shape difference plus total ink (weight). Coefficients tuned on the font accuracy set.
            loss = np.abs(canvas - target).mean() + 4 * abs(rendered.mean() * rendered.size - ink.sum()) / max(1.0, ink.size)
            # Small text rarely separates similar fonts, so prefer the common choices (system
            # fonts, regular and bold) unless a web font or medium/semibold is clearly closer.
            if candidate_family not in FONT_FAMILIES:
                loss *= 1 + MARGIN
            if candidate_weight not in (400, 700):
                loss *= 1 + MARGIN
            if loss < best:
                best, size, weight, family = loss, candidate, candidate_weight, candidate_family
    style = {'color':'#'+''.join(f'{int(v):02x}' for v in foreground), 'font_size':size, 'font_weight':weight, 'font_family':family}
    # Where the letters actually are, so the export can place them exactly (see place_text).
    style['ink'] = [x + int(xs.min()), y + int(ys.min()), width, height]
    return style


@lru_cache(maxsize=8192)
def _extent(path, size, text):
    bounds = reference_font(path, size).getbbox(text)
    return bounds[2] - bounds[0], bounds[3] - bounds[1]


@lru_cache(maxsize=8192)
def _render_cached(path, size, text):
    font = reference_font(path, size)
    bounds = font.getbbox(text)
    sample = Image.new('L', (max(1, bounds[2]-bounds[0]), max(1, bounds[3]-bounds[1])), 0)
    ImageDraw.Draw(sample).text((-bounds[0], -bounds[1]), text, font=font, fill=255)
    return np.asarray(sample) / 255.0


def _render(path, size, text):
    return _render_cached(path, size, text)


FONT_PATH = {(family, weight): path for family, weight, path in CANDIDATES}


def place_text(text):
    """Move a single-line text box so the browser draws its letters where the screenshot has them.

    CSS positions the line box, not the letters: the letters start below its top by the font's
    ascent minus the glyph height, and the left side bearing shifts them right. Using the matched
    font's metrics, the box becomes the font's content area (ascent + descent) with line-height to
    match, placed so the letters land on the measured ink.
    """
    ink, label = text.get('ink'), text.get('text', '')
    size, family, weight = text.get('font_size'), text.get('font_family', 'sans-serif'), text.get('font_weight', 400)
    path = FONT_PATH.get((family, weight)) or FONT_PATH.get((family, 400)) or FONT_PATH.get(('sans-serif', 400))
    if not ink or not label or not size or not path:
        return text
    # Use the font at the real pixel size: browsers draw small text with size-specific rounding,
    # which scaling 100 px metrics misses (measured: 0.62 vs 0.70 px average letter offset).
    # Fine-tuning the size to the word's width was also tried; it made matches worse.
    font = reference_font(path, int(size))
    ascent, descent = font.getmetrics()
    left, top, right, bottom = font.getbbox(label)
    if right <= left or bottom <= top:
        return text
    placed = dict(text)
    placed['x'] = max(0, ink[0] - left)
    placed['y'] = max(0, ink[1] - top)
    placed['height'] = ascent + descent
    placed['width'] = max(int(text.get('width', 0)), int(font.getlength(label)) + 2)
    placed['line_height'] = round(min(3.0, max(.5, (ascent + descent) / size)), 3)
    return placed
