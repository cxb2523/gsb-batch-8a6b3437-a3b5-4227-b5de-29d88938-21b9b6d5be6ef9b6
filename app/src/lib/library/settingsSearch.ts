/**
 * Token-based substring matcher for settings search. Every whitespace-separated
 * word in `query` must appear somewhere in the combined `fields` (case-insensitive).
 */
export function matchesSetting(query: string, ...fields: (string | null | undefined)[]): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = fields.filter(Boolean).join(" ").toLowerCase();
  return terms.every((t) => haystack.includes(t));
}

export interface SectionMetric<Id extends string = string> {
  id: Id;
  /** Section top minus the scroll container's top, in CSS pixels. */
  offsetTop: number;
}

/**
 * Picks which settings category should be highlighted in the sidebar for the
 * current scroll position. Returns `null` when no section is visible.
 */
export function pickActiveCategory<Id extends string>(
  sections: readonly SectionMetric<Id>[],
  opts: { atBottom: boolean; threshold?: number },
): Id | null {
  if (sections.length === 0) return null;
  if (opts.atBottom) return sections[sections.length - 1]!.id;
  const threshold = opts.threshold ?? 80;
  let current: Id = sections[0]!.id;
  for (const s of sections) {
    if (s.offsetTop <= threshold) current = s.id;
  }
  return current;
}
