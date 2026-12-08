import { describe, expect, it } from "vitest";
import type { Point, Stroke } from "#lib/tauri/bindings.ts";
import { centerLine, inputToPath, simplifyLine, smoothedToPath, strokeToPath } from "./svg";
import { svgPathToPdf } from "./export/vectorPdf";
import { formatSize } from "#lib/util/format.ts";

// A curvy, unevenly sampled stroke, like fast handwriting.
const raw: Point[] = Array.from({ length: 40 }, (_, i) => ({
  x: i * 7 + (i % 3) * 2,
  y: Math.sin(i / 3) * 30,
  pressure: 0.5,
}));

const stroke = (points: Point[], smoothed: boolean): Stroke => ({
  id: "s",
  points,
  color: "#000",
  thickness: 4,
  opacity: 1,
  smoothed,
});

describe("pressure", () => {
  it("leaves a mouse stroke (constant 0.5) exactly as wide as without it", () => {
    expect(inputToPath(raw, 4, false, 0.65)).toBe(inputToPath(raw, 4, false, 0));
  });

  it("changes a pen stroke's outline when the pressure varies", () => {
    const pressed = raw.map((p, i) => ({ ...p, pressure: i < 20 ? 0.15 : 0.95 }));
    expect(inputToPath(pressed, 4, false, 0.65)).not.toBe(inputToPath(pressed, 4, false, 0));
  });
});

describe("formatSize", () => {
  it("shows whole sizes plainly and half sizes with one decimal", () => {
    expect(formatSize(4)).toBe("4");
    expect(formatSize(2.5)).toBe("2.5");
  });
});

describe("smoothed strokes", () => {
  it("draw their centre line exactly like the raw input", () => {
    const line = centerLine(raw, 4);
    expect(strokeToPath(stroke(line, true))).toBe(inputToPath(raw, 4, false));
  });

  it("keep their outline with pressure, too", () => {
    const pressed = raw.map((p, i) => ({ ...p, pressure: 0.2 + 0.6 * Math.sin(i / 8) ** 2 }));
    const line = centerLine(pressed, 4);
    expect(strokeToPath({ ...stroke(line, true), thinning: 0.65 })).toBe(
      inputToPath(pressed, 4, false, 0.65),
    );
  });

  it("are not smoothed again (a piece keeps its points)", () => {
    const line = centerLine(raw, 4);
    // Re-smoothing would move the points; drawing as-is must not.
    expect(centerLine(line, 4)).not.toEqual(line);
    expect(strokeToPath(stroke(line, true))).not.toBe(inputToPath(line, 4, false));
  });
});

describe("simplifyLine", () => {
  // Distance from p to the polyline `line`.
  const distTo = (p: Point, line: Point[]) => {
    let best = Infinity;
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
      best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
    }
    return best;
  };

  it("stores far fewer points than the resampled centre line, within the tolerance", () => {
    const line = centerLine(raw, 4);
    const simple = simplifyLine(line, 4);
    // 281 points down to about 80 on this tight curve (the raw input had 40).
    expect(simple.length).toBeLessThan(line.length / 3);
    expect(simple[0]).toBe(line[0]);
    expect(simple.at(-1)).toBe(line.at(-1));
    for (const p of line) expect(distTo(p, simple)).toBeLessThanOrEqual(4 * 0.04 + 1e-9);
  });

  it("keeps the points where the width changes with pressure", () => {
    const straight: Point[] = Array.from({ length: 50 }, (_, i) => ({
      x: i,
      y: 0,
      pressure: i < 25 ? 0.1 : 0.9,
    }));
    expect(simplifyLine(straight, 4, 0).length).toBe(2);
    expect(simplifyLine(straight, 4, 0.65).length).toBeGreaterThan(2);
  });
});

describe("stroke outline edge cases", () => {
  it("handles empty, single-point, and all-duplicate strokes without NaN or SVG arcs", () => {
    expect(inputToPath([], 4, false)).toBe("");
    for (const pts of [
      [{ x: 10, y: 20, pressure: 0.5 }],
      [
        { x: 10, y: 20, pressure: 0.5 },
        { x: 10, y: 20, pressure: 0.5 },
        { x: 10, y: 20, pressure: 0.5 },
      ],
    ]) {
      const d = inputToPath(pts, 4, false);
      expect(d).not.toBe("");
      expect(d).not.toContain("NaN");
      expect(d).not.toContain(" A ");
      const pdf = svgPathToPdf(d);
      expect(pdf).not.toBe("");
      expect(pdf).not.toContain("NaN");
    }
  });

  it("outlines sharp geometric shapes and hairpins cleanly for SVG and vector PDF", () => {
    const shapes: Point[][] = [
      // Rectangle
      [
        { x: 0, y: 0, pressure: 0.5 },
        { x: 60, y: 0, pressure: 0.5 },
        { x: 60, y: 40, pressure: 0.5 },
        { x: 0, y: 40, pressure: 0.5 },
        { x: 0, y: 0, pressure: 0.5 },
      ],
      // Hairpin V
      [
        { x: 0, y: 0, pressure: 0.5 },
        { x: 10, y: 40, pressure: 0.5 },
        { x: 12, y: 0, pressure: 0.5 },
      ],
      // 2-point line
      [
        { x: 0, y: 0, pressure: 0.5 },
        { x: 50, y: 25, pressure: 0.5 },
      ],
    ];
    for (const pts of shapes) {
      const d = smoothedToPath(pts, 4, 0);
      expect(d).not.toBe("");
      expect(d).not.toContain("NaN");
      const pdf = svgPathToPdf(d);
      expect(pdf).not.toBe("");
      expect(pdf).not.toContain("NaN");
    }
  });
});
