"""Give the exported markup meaning: headings, paragraphs, a navigation bar and lists.

Elements stay absolutely positioned. Grouping wrappers (<nav>, <ul>, <li>) use
display: contents, so they add structure for screen readers and search engines
without changing where anything is drawn.
"""
import statistics

TEXT_TAGS = ('h1', 'h2', 'h3', 'p', 'a', 'div')


def _size(e):
    return e.get('font_size') or e['height'] * .95


def _words(e):
    return len((e.get('text') or '').split())


def _wordy(e):
    """Headings are words; big numbers and prices ("$49", "98%") are values, not headings."""
    return sum(c.isalpha() for c in e.get('text') or '') >= 3


def _sentence(e):
    text = (e.get('text') or '').strip()
    return _words(e) >= 3 and text[-1:] in '.!?'


def infer_tags(elements):
    """Suggest a tag for every text element that has none yet."""
    texts = [e for e in elements if e['type'] == 'text']
    if not texts:
        return {}
    # Body size: the size most of the words on the page are set in.
    weighted = [s for e in texts for s in [_size(e)] * max(1, _words(e))]
    body = statistics.median(weighted)
    tags = {}
    headings = []
    for e in texts:
        size, words = _size(e), _words(e)
        bold = e.get('font_weight', 400) >= 600
        if words and words <= 12 and _wordy(e) and not _sentence(e) and not e.get('wrap') and (size >= body * 1.3 or (size >= body * 1.12 and bold)):
            headings.append(e)
        elif e.get('wrap') or words >= 6 or _sentence(e):
            tags[e['id']] = 'p'
        else:
            tags[e['id']] = 'div'
    # Rank heading sizes: the single largest becomes h1 when it clearly leads the page.
    levels = sorted({round(_size(e)) for e in headings}, reverse=True)
    def level(e):
        return next(i for i, s in enumerate(levels) if abs(s - _size(e)) <= max(1.5, s * .1))
    top = [e for e in headings if level(e) == 0]
    for e in headings:
        rank = level(e)
        if rank == 0:
            tags[e['id']] = 'h1' if len(top) == 1 and _size(e) >= body * 1.5 else 'h2'
        else:
            tags[e['id']] = 'h2' if rank == 1 and tags.get(top[0]['id']) == 'h1' else 'h3'
    return tags


def _navigation(elements, viewport):
    """A row of three or more short, evenly spaced, same-size labels outside any card."""
    # Anywhere on the page: menus also appear in footers and side bars.
    texts = [e for e in elements if e['type'] == 'text' and 1 <= _words(e) <= 3 and _wordy(e)]
    # Group by line (centres within a third of the text height), then keep the labels whose size is
    # close to the line's typical size, which drops a larger brand name beside the menu.
    lines = []
    for e in sorted(texts, key=lambda e: e['y'] + e['height'] / 2):
        centre = e['y'] + e['height'] / 2
        if lines and abs(lines[-1][0] - centre) <= max(4, e['height'] / 3):
            lines[-1][1].append(e)
        else:
            lines.append((centre, [e]))
    rows = {}
    for index, (_, line) in enumerate(lines):
        typical = statistics.median(_size(e) for e in line)
        rows[index] = [e for e in line if abs(_size(e) - typical) <= max(2, typical * .25)]
    # Menu links sit side by side in one place; labels each inside their own card do not.
    rows = [[e for e in row if e.get('parent_id') == parent] for row in rows.values() for parent in {e.get('parent_id') for e in row}]
    best = max(rows, key=len, default=[])
    if len(best) < 3:
        return []
    best.sort(key=lambda e: e['x'])
    gaps = [b['x'] - (a['x'] + a['width']) for a, b in zip(best, best[1:])]
    # Links are spaced fairly evenly; a sentence split into words is not a menu.
    if min(gaps) < 8 or max(gaps) > 4 * max(8, statistics.median(gaps)):
        return []
    return [e['id'] for e in best]


def _descendants(elements, root):
    out, frontier = [], {root}
    while frontier:
        children = [e['id'] for e in elements if e.get('parent_id') in frontier and e['id'] not in out]
        out.extend(children)
        frontier = set(children)
    return out


def _lists(elements):
    """Three or more same-size boxes stacked in a column or lined up in a row."""
    boxes = [e for e in elements if e['type'] == 'container' and e['height'] > 8]
    used, groups = set(), []
    for e in boxes:
        if e['id'] in used:
            continue
        same = [b for b in boxes if b['id'] not in used and abs(b['width'] - e['width']) <= max(4, e['width'] * .06)
                and abs(b['height'] - e['height']) <= max(4, e['height'] * .06) and b.get('parent_id') == e.get('parent_id')]
        column = [b for b in same if abs(b['x'] - e['x']) <= 4]
        row = [b for b in same if abs(b['y'] - e['y']) <= 4]
        members = max(column, row, key=len)
        if len(members) >= 3:
            members.sort(key=lambda b: (b['y'], b['x']))
            groups.append([b['id'] for b in members])
            used.update(b['id'] for b in members)
    return groups


def structure(layout):
    """Tags for text elements, and the order to emit markup in, with nav and list groups.

    Returns (tags, nodes). Each node is {"id": ...} or {"group": "nav" | "list", "items": [[ids...], ...]}.
    """
    elements = layout['elements']
    inferred = infer_tags(elements)
    tags = {e['id']: e.get('tag') or inferred.get(e['id'], 'div') for e in elements if e['type'] == 'text'}
    nav = _navigation(elements, layout['viewport'])
    for identity in nav:
        tags[identity] = 'a'
    if nav:
        # The name beside a menu is a brand or logo, not a heading.
        items = [e for e in elements if e['id'] in nav]
        centre = statistics.median(e['y'] + e['height'] / 2 for e in items)
        for e in elements:
            if e['type'] == 'text' and e['id'] not in nav and not e.get('tag') and _words(e) <= 2 \
                    and abs(e['y'] + e['height'] / 2 - centre) <= e['height'] / 2:
                tags[e['id']] = 'div'
    groups = [('nav', [[i] for i in nav])] if nav else []
    for members in _lists(elements):
        if not set(members) & set(nav):
            groups.append(('list', [[m] + [d for d in _descendants(elements, m) if d not in nav] for m in members]))
    owner = {}
    for index, (_, items) in enumerate(groups):
        for item in items:
            for identity in item:
                owner.setdefault(identity, index)
    nodes, emitted = [], set()
    for e in elements:
        if e['id'] in emitted:
            continue
        index = owner.get(e['id'])
        if index is None:
            nodes.append({'id': e['id']})
            emitted.add(e['id'])
            continue
        kind, items = groups[index]
        items = [[i for i in item if i not in emitted and owner.get(i) == index] for item in items]
        nodes.append({'group': kind, 'items': [item for item in items if item]})
        emitted.update(i for item in items for i in item)
    return tags, nodes
