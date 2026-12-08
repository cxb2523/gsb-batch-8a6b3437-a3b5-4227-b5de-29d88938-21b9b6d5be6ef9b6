import type { Page, Point } from "#lib/tauri/bindings.ts";

export interface ZoomBoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Right-most fraction of the box that triggers auto-advance. */
export const ADVANCE_ZONE = 0.25;

/** Fraction of box width shifted on right-advance (keeps 35 % left overlap). */
export const ADVANCE_STEP = 0.65;

/** Default box for a page, placed near the top-left margin. */
export function defaultZoomBox(page: Pick<Page, "width" | "height" | "pattern_scale">): ZoomBoxRect {
  const fixedW = page.width > 0 ? page.width : 1587;
  const width = Math.max(240, Math.min(540, Math.round(fixedW * 0.42)));
  const height = Math.round(width * 0.34);
  const x = page.width > 0 ? Math.min(80, Math.max(0, page.width - width)) : 0;
  const y = page.height > 0 ? Math.min(120, Math.max(0, page.height - height)) : 0;
  return clampZoomBox({ x, y, width, height }, page);
}

/** Keeps `box` inside fixed page dimensions; endless/infinite axes stay free. */
export function clampZoomBox(
  box: ZoomBoxRect,
  page: Pick<Page, "width" | "height">,
): ZoomBoxRect {
  let { x, y, width, height } = box;
  if (page.width > 0) {
    width = Math.min(width, page.width);
    x = Math.max(0, Math.min(x, page.width - width));
  }
  if (page.height > 0) {
    height = Math.min(height, page.height);
    y = Math.max(0, Math.min(y, page.height - height));
  }
  return { x, y, width, height };
}

/** Line vertical step: follows ruling scale when present, else 80 % of box height. */
export function lineStep(
  box: ZoomBoxRect,
  page: Pick<Page, "pattern" | "pattern_scale">,
): number {
  const ruled =
    page.pattern === "Lines" ||
    page.pattern === "Squares" ||
    page.pattern === "Dots" ||
    page.pattern === "Margin" ||
    page.pattern === "Cornell";
  if (ruled && page.pattern_scale > 8) {
    // Advance by the nearest whole number of ruling rows (~60% of box height).
    const rows = Math.max(1, Math.round((box.height * 0.6) / page.pattern_scale));
    return rows * page.pattern_scale;
  }
  return Math.round(box.height * 0.8);
}

/** Moves the box left by one step, clamped to the page. */
export function stepZoomBoxLeft(
  box: ZoomBoxRect,
  page: Pick<Page, "width" | "height">,
): ZoomBoxRect {
  return clampZoomBox({ ...box, x: box.x - box.width * ADVANCE_STEP }, page);
}

/**
 * Moves the box right by one step; if already at the right edge of a fixed
 * page, wraps to `leftMargin` on the next line.
 */
export function stepZoomBoxRight(
  box: ZoomBoxRect,
  page: Pick<Page, "width" | "height" | "pattern" | "pattern_scale">,
  leftMargin: number,
): ZoomBoxRect {
  const step = box.width * ADVANCE_STEP;
  if (page.width > 0 && box.x + box.width >= page.width - 4) {
    return newlineZoomBox(box, page, leftMargin);
  }
  const nextX = box.x + step;
  if (page.width > 0 && nextX + box.width > page.width) {
    return clampZoomBox({ ...box, x: page.width - box.width }, page);
  }
  return clampZoomBox({ ...box, x: nextX }, page);
}

/** Moves the box to `leftMargin` on the next line down. */
export function newlineZoomBox(
  box: ZoomBoxRect,
  page: Pick<Page, "width" | "height" | "pattern" | "pattern_scale">,
  leftMargin: number,
): ZoomBoxRect {
  return clampZoomBox(
    { ...box, x: leftMargin, y: box.y + lineStep(box, page) },
    page,
  );
}

/**
 * Page x where the auto-advance zone starts. The strip shows more than the
 * box, so its tint must be drawn from here, not from a fraction of the strip.
 */
export function advanceThreshold(box: ZoomBoxRect): number {
  return box.x + box.width * (1 - ADVANCE_ZONE);
}

/** True when any point of a finished stroke reached the right advance zone. */
export function shouldAutoAdvance(box: ZoomBoxRect, points: readonly Point[]): boolean {
  if (points.length === 0) return false;
  const threshold = advanceThreshold(box);
  for (let i = 0; i < points.length; i++) {
    if (points[i].x >= threshold) return true;
  }
  return false;
}
