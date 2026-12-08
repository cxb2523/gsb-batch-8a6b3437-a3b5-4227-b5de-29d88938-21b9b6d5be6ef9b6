import type { Point, Stroke } from "#lib/tauri/bindings.ts";
import { arcLengths, dedupePoints, denoise } from "./denoise";

function fmt(v: number): string {
  return (Math.round(v * 100) / 100).toString();
}

/**
 * Converts a closed outline polygon to an SVG path using only `M`, `L`, `Q`, `Z`
 * so Canvas `Path2D`, SVG export, and `svgPathToPdf` all consume it directly.
 * Long straight segments (e.g. geometric shapes) stay straight (`L`), while
 * curved segments are smoothed with midpoint quadratics (`Q`).
 */
export function getSvgPathFromStroke(stroke: [number, number][], straightThreshold = Infinity): string {
  const n = stroke.length;
  if (!n) return "";
  if (n < 3) {
    return `M ${stroke.map(([x, y]) => `${fmt(x)} ${fmt(y)}`).join(" L ")} Z`;
  }

  // Fast path: all segments curved (classic midpoint-quadratic closed loop).
  if (!Number.isFinite(straightThreshold)) {
    const parts: string[] = [`M ${fmt(stroke[0][0])} ${fmt(stroke[0][1])} Q`];
    for (let i = 0; i < n; i++) {
      const [x0, y0] = stroke[i];
      const [x1, y1] = stroke[(i + 1) % n];
      parts.push(`${fmt(x0)} ${fmt(y0)} ${fmt((x0 + x1) * 0.5)} ${fmt((y0 + y1) * 0.5)}`);
    }
    parts.push("Z");
    return parts.join(" ");
  }

  // Hybrid path: keep long straight edges exact while rounding curved runs.
  const threshSq = straightThreshold * straightThreshold;
  const isLong = new Array<boolean>(n);
  let anyLong = false;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = stroke[i];
    const [x1, y1] = stroke[(i + 1) % n];
    const dx = x1 - x0;
    const dy = y1 - y0;
    if (dx * dx + dy * dy > threshSq) {
      isLong[i] = true;
      anyLong = true;
    }
  }
  if (!anyLong) return getSvgPathFromStroke(stroke);

  // Start at the midpoint of edge (n-1 -> 0), or at stroke[0] if edge n-1 is long.
  const startX = isLong[n - 1] ? stroke[0][0] : (stroke[n - 1][0] + stroke[0][0]) * 0.5;
  const startY = isLong[n - 1] ? stroke[0][1] : (stroke[n - 1][1] + stroke[0][1]) * 0.5;
  const parts: string[] = [`M ${fmt(startX)} ${fmt(startY)}`];

  for (let i = 0; i < n; i++) {
    const prevLong = isLong[(i - 1 + n) % n];
    const currLong = isLong[i];
    const [x0, y0] = stroke[i];
    const [x1, y1] = stroke[(i + 1) % n];
    if (currLong) {
      if (!prevLong) parts.push(`L ${fmt(x0)} ${fmt(y0)}`);
      parts.push(`L ${fmt(x1)} ${fmt(y1)}`);
    } else if (prevLong) {
      parts.push(`L ${fmt((x0 + x1) * 0.5)} ${fmt((y0 + y1) * 0.5)}`);
    } else {
      parts.push(`Q ${fmt(x0)} ${fmt(y0)} ${fmt((x0 + x1) * 0.5)} ${fmt((y0 + y1) * 0.5)}`);
    }
  }
  parts.push("Z");
  return parts.join(" ");
}

/**
 * Resample a denoised centerline along arc length using Catmull-Rom
 * interpolation so neither dense pixel-stepped strokes nor sparse fast flicks
 * produce polygonal facets.
 */
function resampleCenterline(points: Point[], step: number): Point[] {
  const n = points.length;
  if (n < 2) return points;
  const s = arcLengths(points);
  const total = s[n - 1];
  if (total <= step * 0.5) return [points[0], points[n - 1]];

  const count = Math.max(2, Math.round(total / step));
  const actualStep = total / count;
  const out: Point[] = [points[0]];
  let seg = 0;

  for (let k = 1; k < count; k++) {
    const target = k * actualStep;
    while (seg < n - 2 && s[seg + 1] < target) seg++;
    const segLen = s[seg + 1] - s[seg];
    const t = segLen > 1e-6 ? (target - s[seg]) / segLen : 0;

    const p0 = points[Math.max(0, seg - 1)];
    const p1 = points[seg];
    const p2 = points[seg + 1];
    const p3 = points[Math.min(n - 1, seg + 2)];

    const t2 = t * t;
    const t3 = t2 * t;
    const x =
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
    const y =
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
    const pressure = p1.pressure + (p2.pressure - p1.pressure) * t;
    out.push({ x, y, pressure });
  }
  out.push(points[n - 1]);
  return out;
}

/**
 * Half-width at a point. Matches the historical thinning scale:
 * at nominal pressure 0.5 (mouse or neutral pen), radius is `size * 0.5`
 * regardless of `thinning`.
 */
function strokeRadius(size: number, thinning: number, pressure: number): number {
  const p = Math.max(0, Math.min(1, pressure));
  return Math.max(0.05, size * (0.5 - thinning * (0.5 - p)));
}

function pushArc(
  arr: [number, number][],
  cx: number,
  cy: number,
  r: number,
  a0: number,
  a1: number,
  ccw: boolean,
) {
  let delta = a1 - a0;
  if (ccw) {
    while (delta < 0) delta += 2 * Math.PI;
    while (delta >= 2 * Math.PI) delta -= 2 * Math.PI;
  } else {
    while (delta > 0) delta -= 2 * Math.PI;
    while (delta <= -2 * Math.PI) delta += 2 * Math.PI;
  }
  const steps = Math.max(2, Math.ceil((Math.abs(delta) / Math.PI) * 6));
  for (let k = 0; k <= steps; k++) {
    const a = a0 + (delta * k) / steps;
    arr.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
}

function capPoints(
  p: Point,
  r: number,
  a0: number,
  a1: number,
  outX: number,
  outY: number,
): [number, number][] {
  let delta = a1 - a0;
  while (delta <= -Math.PI) delta += 2 * Math.PI;
  while (delta > Math.PI) delta -= 2 * Math.PI;
  const mid = a0 + delta * 0.5;
  if (Math.cos(mid) * outX + Math.sin(mid) * outY < 0) {
    delta = delta > 0 ? delta - 2 * Math.PI : delta + 2 * Math.PI;
  }
  const steps = 6;
  const out: [number, number][] = [];
  for (let k = 1; k < steps; k++) {
    const a = a0 + (delta * k) / steps;
    out.push([p.x + Math.cos(a) * r, p.y + Math.sin(a) * r]);
  }
  return out;
}

/**
 * Variable-width ribbon outliner with smooth central normals, round outer
 * joins at sharp bends, clamped inner miters (no bowties or corner thinning),
 * and semicircular end caps.
 */
function buildOutlinePath(rawPts: Point[], size: number, thinning: number): string {
  const pts = dedupePoints(rawPts);
  const n = pts.length;
  if (n === 0) return "";
  if (n === 1) {
    const r = strokeRadius(size, thinning, pts[0].pressure);
    const { x, y } = pts[0];
    const circle: [number, number][] = [];
    const steps = 12;
    for (let k = 0; k < steps; k++) {
      const a = (k * 2 * Math.PI) / steps;
      circle.push([x + Math.cos(a) * r, y + Math.sin(a) * r]);
    }
    return getSvgPathFromStroke(circle);
  }

  const ux = new Array<number>(n - 1);
  const uy = new Array<number>(n - 1);
  const segLen = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const dx = pts[i + 1].x - pts[i].x;
    const dy = pts[i + 1].y - pts[i].y;
    const len = Math.hypot(dx, dy);
    segLen[i] = len;
    ux[i] = dx / len;
    uy[i] = dy / len;
  }

  const left: [number, number][] = [];
  const right: [number, number][] = [];

  // Start point
  {
    const r = strokeRadius(size, thinning, pts[0].pressure);
    const nx = -uy[0];
    const ny = ux[0];
    left.push([pts[0].x + nx * r, pts[0].y + ny * r]);
    right.push([pts[0].x - nx * r, pts[0].y - ny * r]);
  }

  // Interior points
  for (let i = 1; i < n - 1; i++) {
    const r = strokeRadius(size, thinning, pts[i].pressure);
    const x = pts[i].x;
    const y = pts[i].y;
    const n1x = -uy[i - 1];
    const n1y = ux[i - 1];
    const n2x = -uy[i];
    const n2y = ux[i];
    const dot = ux[i - 1] * ux[i] + uy[i - 1] * uy[i];
    const cross = ux[i - 1] * uy[i] - uy[i - 1] * ux[i];

    if (dot > 0.85) {
      const bx = n1x + n2x;
      const by = n1y + n2y;
      const bl = Math.hypot(bx, by);
      const nx = bx / bl;
      const ny = by / bl;
      left.push([x + nx * r, y + ny * r]);
      right.push([x - nx * r, y - ny * r]);
    } else {
      const bx = n1x + n2x;
      const by = n1y + n2y;
      const bl = Math.hypot(bx, by);
      const minSeg = Math.min(segLen[i - 1], segLen[i]);
      // Exact miter distance along the bisector, clamped so it never overshoots a short segment.
      const innerDist = bl > 1e-3 ? Math.min((2 * r) / bl, minSeg * 0.9, r * 3) : 0;

      if (cross > 0) {
        // Left is inside, right is outside (sweeps CCW).
        pushArc(right, x, y, r, Math.atan2(-n1y, -n1x), Math.atan2(-n2y, -n2x), true);
        if (innerDist > 0) {
          left.push([x + (bx / bl) * innerDist, y + (by / bl) * innerDist]);
        } else {
          left.push([x, y]);
        }
      } else {
        // Right is inside, left is outside (sweeps CW).
        pushArc(left, x, y, r, Math.atan2(n1y, n1x), Math.atan2(n2y, n2x), false);
        if (innerDist > 0) {
          right.push([x - (bx / bl) * innerDist, y - (by / bl) * innerDist]);
        } else {
          right.push([x, y]);
        }
      }
    }
  }

  // End point
  {
    const r = strokeRadius(size, thinning, pts[n - 1].pressure);
    const nx = -uy[n - 2];
    const ny = ux[n - 2];
    left.push([pts[n - 1].x + nx * r, pts[n - 1].y + ny * r]);
    right.push([pts[n - 1].x - nx * r, pts[n - 1].y - ny * r]);
  }

  const startCap = capPoints(
    pts[0],
    strokeRadius(size, thinning, pts[0].pressure),
    Math.atan2(-ux[0], uy[0]),
    Math.atan2(ux[0], -uy[0]),
    -ux[0],
    -uy[0],
  );
  const endCap = capPoints(
    pts[n - 1],
    strokeRadius(size, thinning, pts[n - 1].pressure),
    Math.atan2(ux[n - 2], -uy[n - 2]),
    Math.atan2(-ux[n - 2], uy[n - 2]),
    ux[n - 2],
    uy[n - 2],
  );

  const outline: [number, number][] = [...left, ...endCap, ...right.reverse(), ...startCap];
  return getSvgPathFromStroke(outline, Math.max(size * 2, 4));
}

/**
 * The smoothed, resampled centre line drawn for raw input. Erasing cuts this
 * line, and the pieces are drawn from it as they are (`smoothed`), so they
 * stay exactly where the ink was.
 */
export function centerLine(points: Point[], size: number): Point[] {
  const denoised = denoise(points, size);
  const step = Math.max(0.35, Math.min(size * 0.35, 1.5));
  return resampleCenterline(denoised, step);
}

/**
 * Drops the points of a centre line that the line, and the ink width their
 * pressure gives, would follow anyway within `tolerance` (Douglas-Peucker).
 * `centerLine` samples every fraction of a unit for a smooth outline; the
 * eraser stores its pieces, so without this every erase would multiply the
 * points of the strokes it cuts.
 */
export function simplifyLine(
  points: Point[],
  size: number,
  thinning = 0,
  tolerance = Math.max(0.05, Math.min(size * 0.04, 0.3)),
): Point[] {
  const n = points.length;
  if (n < 3) return points;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const pa = points[a];
    const pb = points[b];
    const dx = pb.x - pa.x;
    const dy = pb.y - pa.y;
    const len2 = dx * dx + dy * dy;
    let worst = 0;
    let index = -1;
    for (let i = a + 1; i < b; i++) {
      const p = points[i];
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - pa.x) * dx + (p.y - pa.y) * dy) / len2)) : 0;
      const dist = Math.hypot(p.x - (pa.x + t * dx), p.y - (pa.y + t * dy));
      // A width change counts like a shift of the edge (see `strokeRadius`).
      const widthErr =
        size * thinning * Math.abs(p.pressure - (pa.pressure + t * (pb.pressure - pa.pressure)));
      const err = Math.max(dist, widthErr);
      if (err > worst) {
        worst = err;
        index = i;
      }
    }
    if (index !== -1 && worst > tolerance) {
      keep[index] = 1;
      stack.push([a, index], [index, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/**
 * Outline of raw input (a stroke as drawn, or the one being drawn), after
 * corner-aware denoising and resampling.
 */
export function inputToPath(
  inputPoints: Point[],
  t: number,
  _drawing: boolean,
  thinning = 0,
): string {
  return buildOutlinePath(centerLine(inputPoints, t), t, thinning);
}

/**
 * Outline of points that are already the centre line (eraser pieces,
 * shapes), drawn as they are: no denoising or resampling that would
 * round a shape's corners.
 */
export function smoothedToPath(points: Point[], t: number, thinning = 0): string {
  return buildOutlinePath(points, t, thinning);
}

/** SVG path of a committed stroke. */
export function strokeToPath(s: Stroke): string {
  const thinning = s.thinning ?? 0;
  if (!s.smoothed) return inputToPath(s.points, s.thickness, false, thinning);
  return smoothedToPath(s.points, s.thickness, thinning);
}
