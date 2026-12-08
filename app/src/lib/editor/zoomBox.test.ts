import { describe, expect, it } from "vitest";
import {
  ADVANCE_STEP,
  advanceThreshold,
  clampZoomBox,
  defaultZoomBox,
  newlineZoomBox,
  shouldAutoAdvance,
  stepZoomBoxLeft,
  stepZoomBoxRight,
} from "./zoomBox";

const A4 = { width: 1587, height: 2245, pattern: "Lines" as const, pattern_scale: 48 };
const INF = { width: -1, height: -1, pattern: "None" as const, pattern_scale: 48 };

describe("zoomBox", () => {
  it("clamps inside fixed pages and leaves infinite pages free", () => {
    const b = defaultZoomBox(A4);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(A4.width);
    expect(clampZoomBox({ ...b, x: 5000, y: 5000 }, A4).x + b.width).toBe(A4.width);
    expect(clampZoomBox({ ...b, x: -300, y: -200 }, INF).x).toBe(-300);
  });

  it("advances right with overlap and wraps to leftMargin at the right edge", () => {
    const start = { x: 80, y: 120, width: 500, height: 170 };
    const next = stepZoomBoxRight(start, A4, 80);
    expect(next.x).toBeCloseTo(80 + 500 * ADVANCE_STEP, 5);
    expect(next.y).toBe(120);

    const atEdge = { x: A4.width - 500, y: 120, width: 500, height: 170 };
    const wrapped = stepZoomBoxRight(atEdge, A4, 80);
    expect(wrapped.x).toBe(80);
    expect(wrapped.y).toBeGreaterThan(120);
    expect((wrapped.y - 120) % A4.pattern_scale).toBe(0);
  });

  it("steps left and newlines cleanly", () => {
    const box = { x: 400, y: 120, width: 500, height: 170 };
    expect(stepZoomBoxLeft(box, A4).x).toBeLessThan(400);
    const nl = newlineZoomBox(box, A4, 80);
    expect(nl.x).toBe(80);
    expect(nl.y).toBeGreaterThan(120);
  });

  it("triggers auto-advance only when a stroke enters the right 25% zone", () => {
    const box = { x: 100, y: 100, width: 400, height: 140 };
    expect(shouldAutoAdvance(box, [{ x: 350, y: 150, pressure: 0.5 }])).toBe(false);
    expect(shouldAutoAdvance(box, [{ x: 410, y: 150, pressure: 0.5 }])).toBe(true);
    expect(shouldAutoAdvance(box, [])).toBe(false);
  });

  it("puts the advance threshold in page space, independent of the strip's view", () => {
    const box = { x: 100, y: 100, width: 400, height: 140 };
    expect(advanceThreshold(box)).toBe(400);
    // A point just right of the threshold advances, one just left does not.
    expect(shouldAutoAdvance(box, [{ x: 401, y: 150, pressure: 0.5 }])).toBe(true);
    expect(shouldAutoAdvance(box, [{ x: 399, y: 150, pressure: 0.5 }])).toBe(false);
  });
});
