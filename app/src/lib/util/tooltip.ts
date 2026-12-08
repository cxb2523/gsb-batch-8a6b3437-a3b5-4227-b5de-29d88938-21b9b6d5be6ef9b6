export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

const SHORTCUT_RE =
  /^(?:(?:Ctrl|Shift|Alt|Cmd|Meta)\+)*(?:Ctrl|Shift|Alt|Cmd|Meta|Esc|Enter|Tab|Space|Del|Delete|Backspace|Home|End|PgUp|PgDn|F(?:1[0-2]|[1-9])|[A-Z0-9+\-/,.\[\]])$/;

/**
 * Splits a trailing keyboard shortcut like `"Save (Ctrl+S)"` from its label.
 * Prose parentheticals like `"Clear (the notebooks stay)"` are kept intact.
 */
export function splitShortcut(text: string): { label: string; shortcut?: string } {
  const m = text.match(/^(.*?)\s+\(([^()]+)\)$/);
  if (!m) return { label: text };
  const candidate = m[2].trim();
  if (!SHORTCUT_RE.test(candidate)) return { label: text };
  return { label: m[1], shortcut: candidate };
}

/**
 * Places a tooltip near `anchor`, preferring below unless there is not enough
 * room, and clamping inside `viewport`.
 */
export function placeTooltip(
  anchor: RectLike,
  tip: Size,
  viewport: Size,
  gap = 8,
  margin = 8,
): { x: number; y: number; side: "top" | "bottom" } {
  const fitsBelow = anchor.bottom + gap + tip.height + margin <= viewport.height;
  const fitsAbove = anchor.top - gap - tip.height - margin >= 0;
  const side: "top" | "bottom" = fitsBelow || !fitsAbove ? "bottom" : "top";

  const rawX = anchor.left + anchor.width / 2 - tip.width / 2;
  const maxX = Math.max(margin, viewport.width - tip.width - margin);
  const x = Math.min(Math.max(margin, rawX), maxX);

  const rawY = side === "bottom" ? anchor.bottom + gap : anchor.top - gap - tip.height;
  const maxY = Math.max(margin, viewport.height - tip.height - margin);
  const y = Math.min(Math.max(margin, rawY), maxY);

  return { x, y, side };
}
