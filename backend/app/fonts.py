"""Font families the layout supports, and how each is written in CSS for the exports."""

GENERIC = {'sans-serif': 'Arial,sans-serif', 'serif': '"Times New Roman",serif', 'monospace': '"Courier New",monospace'}
WEB = {'Inter': 'sans-serif', 'Roboto': 'sans-serif', 'Open Sans': 'sans-serif',
       'Montserrat': 'sans-serif', 'Poppins': 'sans-serif', 'Lato': 'sans-serif'}
FAMILIES = tuple(GENERIC) + tuple(WEB)
WEIGHTS = (400, 500, 600, 700)


def css_stack(family):
    """CSS font-family value, with a safe fallback when the web font is unavailable."""
    if family in WEB:
        return f'"{family}",Arial,{WEB[family]}'
    return GENERIC.get(family, GENERIC['sans-serif'])


def google_fonts_link(layout):
    """A Google Fonts stylesheet link for the web fonts a layout uses, or '' if none."""
    used = sorted({e.get('font_family') for e in layout.get('elements', [])} & set(WEB))
    if not used:
        return ''
    families = '&'.join('family=' + name.replace(' ', '+') + ':wght@' + ';'.join(map(str, WEIGHTS if name != 'Lato' else (400, 700)))
                        for name in used)
    return f'<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?{families}&display=swap">'
