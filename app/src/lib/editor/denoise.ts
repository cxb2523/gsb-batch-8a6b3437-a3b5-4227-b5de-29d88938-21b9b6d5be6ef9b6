import type { Point } from "#lib/tauri/bindings.ts";

/*
 * Pen input arrives rounded to whole device pixels: WebView2 on a 150 %
 * display steps in exact multiples of 2/3 CSS px. Sampled densely, a smooth
 * curve becomes a staircase of one-pixel steps; at shallow angles (15°–30°
 * off vertical or horizontal), the staircase jumps once every 3–5 pixels.
 *
 * Corner-aware Gaussian smoothing along arc length removes the staircase and
 * subtle hand tremor while reducing the window locally at sharp intentional
 * corners (e.g. 'A', 'z', 'v') so letter forms stay crisp.
 *
 * Done at render time on the stored input, which is kept as recorded, so
 * the amount can be retuned later without losing anything.
 */

/** How far the smoothing reaches in grid steps (covers shallow-angle staircases). */
const SIGMA_STEPS = 2.4;

/** Subtle thickness-proportional smoothing to calm hand micro-tremor. */
const SIGMA_SIZE_RATIO = 0.22;

/**
 * The input grid of a stroke: its smallest non-zero coordinate step, which
 * is one device pixel at the zoom it was written at. 0 when there is no
 * step (a dot). Precise input (no rounding) gives a tiny grid and hence
 * almost no smoothing when `size` is 0.
 */
export function gridStep(points: Point[]): number {
  let q = Infinity;
  for (let i = 1; i < points.length; i++) {
    const dx = Math.abs(points[i].x - points[i - 1].x);
    const dy = Math.abs(points[i].y - points[i - 1].y);
    if (dx > 1e-3 && dx < q) q = dx;
    if (dy > 1e-3 && dy < q) q = dy;
  }
  return Number.isFinite(q) ? q : 0;
}

/** Remove consecutive points that sit on top of each other. */
export function dedupePoints(points: Point[]): Point[] {
  if (points.length < 2) return points;
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = out[out.length - 1];
    if (Math.hypot(points[i].x - prev.x, points[i].y - prev.y) > 1e-4) {
      out.push(points[i]);
    }
  }
  return out;
}

/** Cumulative arc length along `points`. */
export function arcLengths(points: Point[]): number[] {
  const s = new Array<number>(points.length);
  s[0] = 0;
  for (let i = 1; i < points.length; i++) {
    s[i] = s[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return s;
}

/**
 * Corner-aware Gaussian smoothing along the stroke's arc length.
 * Both ends stay exactly where they are, and the window shrinks towards
 * them so it never pulls a stroke's end inwards. Pressure is smoothed with
 * the same weights, which also evens out stepped pressure readings.
 *
 * Pass `size` (stroke thickness) to include gentle tremor smoothing even on
 * sub-pixel input; omit it (0) to smooth strictly at the input grid scale.
 */
export function denoise(rawPoints: Point[], size = 0): Point[] {
  if (rawPoints.length < 3) return rawPoints;
  const points = dedupePoints(rawPoints);
  const n = points.length;
  if (n < 3) return points;

  const q = gridStep(points);
  const sigma = Math.max(q * SIGMA_STEPS, size * SIGMA_SIZE_RATIO);
  if (sigma <= 1e-4) return points;

  const s = arcLengths(points);
  const totalLen = s[n - 1];
  if (totalLen <= 1e-4) return points;

  // Measure local turn angle over a chord wider than the pixel grid so
  // pixel steps are ignored while genuine letter corners reduce smoothing.
  const chord = Math.max(q * 3.5, size * 0.9, 1.0);
  const cornerFactor = new Array<number>(n).fill(1);
  for (let i = 1; i < n - 1; i++) {
    let lo = i;
    while (lo > 0 && s[i] - s[lo] < chord) lo--;
    let hi = i;
    while (hi < n - 1 && s[hi] - s[i] < chord) hi++;
    const ax = points[i].x - points[lo].x;
    const ay = points[i].y - points[lo].y;
    const bx = points[hi].x - points[i].x;
    const by = points[hi].y - points[i].y;
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    if (la > 1e-4 && lb > 1e-4) {
      const cos = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)));
      if (cos < 0.5) {
        const t = (0.5 - cos) / 1.5; // 0 at 60°, 1 at 180°
        cornerFactor[i] = 1 - 0.72 * t;
      }
    }
  }

  const out = new Array<Point>(n);
  out[0] = points[0];
  out[n - 1] = points[n - 1];

  for (let i = 1; i < n - 1; i++) {
    const localSigma = sigma * cornerFactor[i];
    const reach = localSigma * 3;
    const r = Math.min(reach, s[i], totalLen - s[i]);
    if (r <= 1e-4) {
      out[i] = points[i];
      continue;
    }
    const twoSigmaSq = 2 * localSigma * localSigma;
    let w = 0;
    let x = 0;
    let y = 0;
    let pressure = 0;
    for (let j = i; j >= 0 && s[i] - s[j] <= r; j--) {
      const d = s[j] - s[i];
      const wj = Math.exp(-(d * d) / twoSigmaSq);
      w += wj;
      x += points[j].x * wj;
      y += points[j].y * wj;
      pressure += points[j].pressure * wj;
    }
    for (let j = i + 1; j < n && s[j] - s[i] <= r; j++) {
      const d = s[j] - s[i];
      const wj = Math.exp(-(d * d) / twoSigmaSq);
      w += wj;
      x += points[j].x * wj;
      y += points[j].y * wj;
      pressure += points[j].pressure * wj;
    }
    out[i] = { x: x / w, y: y / w, pressure: pressure / w };
  }

  return out;
}
