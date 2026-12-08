import type { Block, Page } from "#lib/tauri/bindings.ts";

/*
 * Dev-time check that every change to a note goes through history. History
 * only sees a change made between `begin` and `commit` (or in `transact`);
 * one made outside, like the zoom strip's strokes once were, cannot be
 * undone and never reaches linked windows, yet nothing fails. So history
 * remembers each layer's `blocks` array and the page list as it left them,
 * and the next `begin` reports what changed since. Identity is enough: a
 * change always assigns a new array (the immutability rule).
 */

export interface Recorded {
  pages: Page[];
  layers: Map<string, Block[]>;
}

/** What history last saw: the page list and every layer's blocks. */
export function record(pages: Page[]): Recorded {
  const layers = new Map<string, Block[]>();
  for (const p of pages) for (const l of p.layers) layers.set(l.id, l.blocks);
  return { pages, layers };
}

/**
 * Names of what changed since `seen` without history noticing: layers whose
 * blocks are a different array, and "pages" for a new page list. Layers
 * history never saw (a page added since) are not reported.
 */
export function unrecorded(seen: Recorded, pages: Page[]): string[] {
  const out: string[] = [];
  if (pages !== seen.pages) out.push("pages");
  for (const p of pages)
    for (const l of p.layers) {
      const was = seen.layers.get(l.id);
      if (was !== undefined && was !== l.blocks) out.push(`layer "${l.name}"`);
    }
  return out;
}
