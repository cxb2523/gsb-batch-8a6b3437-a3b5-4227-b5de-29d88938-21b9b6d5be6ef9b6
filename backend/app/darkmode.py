"""A dark colour scheme worked out from the light design.

Light surfaces become dark and dark text becomes light, keeping each colour's hue. Strong brand
colours (a blue button, say) stay as they are. Every text colour is then checked against the dark
surface behind it and lightened or darkened until it meets WCAG contrast (4.5:1, or 3:1 for large text).
The user can override any element's dark colours in the editor.
"""
import math

SURFACE_TYPES = ('container', 'button', 'input')


def _linear(channel):
    c = channel / 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _gamma(value):
    value = max(0.0, min(1.0, value))
    return round(255 * (12.92 * value if value <= 0.0031308 else 1.055 * value ** (1 / 2.4) - 0.055))


def _rgb(hex_colour):
    return tuple(int(hex_colour[i:i + 2], 16) for i in (1, 3, 5))


def to_oklch(hex_colour):
    r, g, b = (_linear(c) for c in _rgb(hex_colour))
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
    a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
    bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s
    return L, math.hypot(a, bb), math.atan2(bb, a)


def from_oklch(L, C, h):
    # Lower chroma until the colour fits in sRGB, so hue and lightness survive.
    for _ in range(24):
        a, b = C * math.cos(h), C * math.sin(h)
        l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
        m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
        s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3
        rgb = (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
               -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
               -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
        if all(-0.001 <= c <= 1.001 for c in rgb) or C < 1e-4:
            return '#' + ''.join(f'{_gamma(c):02x}' for c in rgb)
        C *= 0.85
    return '#' + ''.join(f'{_gamma(c):02x}' for c in rgb)


def luminance(hex_colour):
    r, g, b = (_linear(c) for c in _rgb(hex_colour))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(one, two):
    a, b = sorted((luminance(one), luminance(two)), reverse=True)
    return (a + 0.05) / (b + 0.05)


def is_accent(hex_colour):
    """A saturated mid-tone colour, such as a brand button, that reads on light and dark alike."""
    L, C, _ = to_oklch(hex_colour)
    return C > 0.07 and 0.35 < L < 0.8


def flip(hex_colour, surface=False):
    """Mirror lightness: white becomes near-black, near-black becomes off-white; hue is kept."""
    L, C, h = to_oklch(hex_colour)
    if is_accent(hex_colour):
        return hex_colour.lower()
    # White -> L 0.19 (dark page), black text (L 0.2) -> L 0.93.
    return from_oklch(max(0.12, min(0.97, 1.115 - 0.925 * L)), C * (0.5 if surface else 0.6), h)


def surface(hex_colour, page_light, page_dark):
    """A box colour for the dark scheme. Boxes only slightly different from the page (cards, panels)
    become slightly lighter than the dark page, whichever way they differed, because raised surfaces
    read as lighter in dark interfaces. Strongly different boxes are mirrored like any colour."""
    if is_accent(hex_colour):
        return hex_colour.lower()
    L, C, h = to_oklch(hex_colour)
    page_L = to_oklch(page_light)[0]
    if abs(L - page_L) < 0.15:
        return from_oklch(min(0.97, to_oklch(page_dark)[0] + 0.035 + abs(L - page_L) * 1.2), C * 0.5, h)
    return flip(hex_colour, surface=True)


def is_dark(hex_colour):
    return to_oklch(hex_colour)[0] < 0.5


def readable(text, background, large=False):
    """Move a text colour's lightness away from its background until the contrast is enough."""
    target = 3.0 if large else 4.5
    if contrast(text, background) >= target:
        return text
    L, C, h = to_oklch(text)
    lighter = luminance(background) < 0.18
    for step in range(1, 41):
        candidate = from_oklch(min(1, L + step * 0.02) if lighter else max(0, L - step * 0.02), C, h)
        if contrast(candidate, background) >= target:
            return candidate
    return '#ffffff' if lighter else '#000000'


def _surface_behind(element, by_id, surfaces, page):
    """Colour directly behind a text: its parent box, the smallest box around it, or the page."""
    parent = by_id.get(element.get('parent_id') or '')
    if parent and parent['type'] in SURFACE_TYPES:
        return parent
    cx, cy = element['x'] + element['width'] / 2, element['y'] + element['height'] / 2
    around = [s for s in surfaces if s['id'] != element['id'] and s['x'] <= cx <= s['x'] + s['width'] and s['y'] <= cy <= s['y'] + s['height']]
    return min(around, key=lambda s: s['width'] * s['height']) if around else page


def dark_colours(layout):
    """{'page': colour, 'elements': {id: {'background'?, 'border'?, 'color'?}}} for the dark scheme.

    Colours the user set (dark_background, dark_border, dark_color) win over the automatic ones.
    A design that is already dark keeps its colours."""
    already_dark = is_dark(layout['background'])
    keep = (lambda colour, *_: colour.lower()) if already_dark else None
    page = layout.get('dark_background') or (layout['background'].lower() if already_dark else flip(layout['background'], surface=True))
    by_id = {e['id']: e for e in layout['elements']}
    surfaces = [e for e in layout['elements'] if e['type'] in SURFACE_TYPES]
    result = {}
    for e in surfaces:
        light_background, light_border = e.get('background', '#ffffff'), e.get('border', '#cbd5e1')
        background = e.get('dark_background') or (keep(light_background) if keep else surface(light_background, layout['background'], page))
        # A border matching its fill stays invisible; others are mirrored.
        border = e.get('dark_border') or (keep(light_border) if keep else background if light_border.lower() == light_background.lower() else flip(light_border, surface=True))
        result[e['id']] = {'background': background, 'border': border}
    for e in layout['elements']:
        if e['type'] not in ('text', 'button', 'input'):
            continue
        if e['type'] == 'text':
            behind = _surface_behind(e, by_id, surfaces, None)
            background = result[behind['id']]['background'] if behind else page
            light_behind = behind.get('background', '#ffffff') if behind else layout['background']
        else:
            background, light_behind = result[e['id']]['background'], e.get('background', '#ffffff')
        light_text = e.get('color') or {'button': '#ffffff', 'input': '#172554'}.get(e['type'], '#172554')
        if e.get('dark_color'):
            colour = e['dark_color']
        elif keep or background.lower() == light_behind.lower():
            colour = light_text.lower()  # The surface kept its colour (a brand button), so its text can too.
        else:
            size = e.get('font_size') or {'input': 16, 'button': 20}.get(e['type'], e['height'] * 0.95)
            large = size >= 24 or (size >= 18.66 and e.get('font_weight', 400) >= 700)
            colour = readable(flip(light_text), background, large)
        result.setdefault(e['id'], {})['color'] = colour
    return {'page': page, 'elements': result, 'already_dark': already_dark}


def dark_css(layout):
    """CSS for the dark scheme, applied when the visitor's system prefers dark."""
    colours = dark_colours(layout)
    types = {e['id']: e['type'] for e in layout['elements']}
    rules = [f"body{{background:{colours['page']}}}"]
    for identity, values in colours['elements'].items():
        parts = []
        if 'background' in values:
            parts.append(f"background:{values['background']}")
        if 'border' in values:
            parts.append(f"border-color:{values['border']}")
        if 'color' in values:
            parts.append(f"color:{values['color']}")
        rules.append(f"#{identity}{{{';'.join(parts)}}}")
        if 'color' in values and types[identity] == 'input':
            rules.append(f"#{identity}::placeholder{{color:{values['color']}}}")
    return ':root{color-scheme:light dark}\n' + DARK_MEDIA + '\n' + '\n'.join(rules) + '\n}'


DARK_MEDIA = '@media (prefers-color-scheme: dark){'

