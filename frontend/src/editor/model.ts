import type {Element, Layout} from '../types';

/** Elements the detector was unsure about are queued in Review mode. */
export const REVIEW_THRESHOLD = 0.7;
export const needsReview = (e: Element) => e.confidence !== undefined && e.confidence < REVIEW_THRESHOLD;

export const TYPE_LABELS: Record<string, string> = {
  text: 'Text', button: 'Button', input: 'Input', container: 'Box', image: 'Image',
};

/** Style fields copied by "apply to similar" and kept when an element changes type. */
export const STYLE_KEYS = ['background', 'border', 'border_width', 'radius', 'geometry', 'color', 'font_size',
  'font_weight', 'font_family', 'line_height', 'text_align'] as const;

/** Same type and roughly the same size: likely repeats of one component (cards, buttons). */
export function similarTo(layout: Layout, target: Element): Element[] {
  // Labels change a button's width, so width may vary more than height.
  const close = (a: number, b: number, share: number) => Math.abs(a - b) <= Math.max(4, b * share);
  return layout.elements.filter(e => e.id !== target.id && e.type === target.type
    && close(e.width, target.width, .15) && close(e.height, target.height, .08));
}

/** The page's most used colours, for one-click swatches. */
export function palette(layout: Layout, limit = 6): string[] {
  const counts = new Map<string, number>();
  const add = (c?: string) => { if (c && /^#[0-9a-f]{6}$/i.test(c)) counts.set(c.toLowerCase(), (counts.get(c.toLowerCase()) ?? 0) + 1); };
  add(layout.background);
  for (const e of layout.elements) { add(e.background); add(e.color); add(e.border); }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([c]) => c);
}

/** Change an element's type without losing its geometry or look. */
export function retype(e: Element, type: string): Element {
  const next: Element = {...e, type, confidence: 1};
  if (type !== 'image') delete next.src;
  if (type === 'input' && !next.placeholder && e.text) { next.placeholder = e.text; next.text = ''; }
  if (type !== 'input' && next.placeholder && !next.text) { next.text = next.placeholder; delete next.placeholder; }
  if (type === 'container') next.text = '';
  if ((type === 'button' || type === 'input' || type === 'container') && !next.background) next.background = '#ffffff';
  return next;
}

export type TreeNode = {element: Element; depth: number; childCount: number};

/** Flatten parent_id links into an indented list, keeping paint order inside each level. */
export function layerTree(layout: Layout, collapsed: Set<string>): TreeNode[] {
  const ids = new Set(layout.elements.map(e => e.id));
  const children = new Map<string, Element[]>();
  const roots: Element[] = [];
  for (const e of layout.elements) {
    if (e.parent_id && ids.has(e.parent_id) && e.parent_id !== e.id) {
      const list = children.get(e.parent_id) ?? [];
      list.push(e); children.set(e.parent_id, list);
    } else roots.push(e);
  }
  const out: TreeNode[] = [], seen = new Set<string>();
  const walk = (e: Element, depth: number) => {
    if (seen.has(e.id)) return; // guards against parent cycles in imported projects
    seen.add(e.id);
    const kids = children.get(e.id) ?? [];
    out.push({element: e, depth, childCount: kids.length});
    if (!collapsed.has(e.id)) kids.forEach(k => walk(k, depth + 1));
  };
  roots.forEach(r => walk(r, 0));
  // Anything only reachable through a cycle still gets listed.
  layout.elements.forEach(e => { if (!seen.has(e.id) && !isHiddenByCollapse(e, layout, collapsed)) walk(e, 0); });
  return out;
}

function isHiddenByCollapse(e: Element, layout: Layout, collapsed: Set<string>) {
  const byId = new Map(layout.elements.map(x => [x.id, x]));
  let parent = e.parent_id ? byId.get(e.parent_id) : undefined, guard = 0;
  while (parent && guard++ < 500) {
    if (collapsed.has(parent.id)) return true;
    parent = parent.parent_id ? byId.get(parent.parent_id) : undefined;
  }
  return false;
}

export const layerName = (e: Element) => e.text || e.placeholder || TYPE_LABELS[e.type] || e.type;

/** Ids of every layer nested (directly or not) inside `id`. */
export function descendants(layout: Layout, id: string): Set<string> {
  const out = new Set<string>();
  let frontier = [id];
  while (frontier.length) {
    const next: string[] = [];
    for (const e of layout.elements) if (e.parent_id && frontier.includes(e.parent_id) && !out.has(e.id) && e.id !== id) { out.add(e.id); next.push(e.id); }
    frontier = next;
  }
  return out;
}
