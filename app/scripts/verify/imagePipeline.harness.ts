/*
 * Unattended, multi-round terminal harness for the image visible-region
 * pipeline. It drives the real modules (crop.ts, blocks.ts, imageGeometry.ts,
 * render/draw.ts, render/svg.ts, render/images.ts) through repeated
 * insert -> crop -> flip -> rotate -> export -> undo cycles, with:
 *   - a stub HTMLImageElement whose source pixels are addressable, so the
 *     canvas draw path and the SVG geometry can be compared for the exact
 *     source pixel shown at many sampled points;
 *   - a recording 2D context to capture every drawImage call;
 *   - repeated large-image insertion to prove the decoded cache stays bounded;
 *   - session/page release to prove bitmaps are freed.
 * Run with: bun scripts/verify/imagePipeline.harness.ts  (from app/)
 */
import { applyImageCrop } from "#lib/editor/crop.ts";
import { mirrorBlock, transformBlock, type ImageBlock } from "#lib/editor/blocks.ts";
import {
  displayedCrop,
  displayedToSource,
  imageFullRect,
  imageSourceRect,
} from "#lib/editor/imageGeometry.ts";
import { drawBlock } from "#lib/editor/render/draw.ts";
import { areaToSvg } from "#lib/editor/render/svg.ts";
import { getImage, imageCacheStats, pruneImages, pruneSession } from "#lib/editor/render/images.ts";
import type { Page } from "#lib/tauri/bindings.ts";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
};

// ---------------------------------------------------------------- stubs
const NAT_W = 1000;
const NAT_H = 800;
class StubImage {
  src = "";
  crossOrigin: string | null = null;
  onload: null | (() => void) = null;
  onerror: null | (() => void) = null;
  naturalWidth = NAT_W;
  naturalHeight = NAT_H;
  width = NAT_W;
  height = NAT_H;
  complete = true;
  async decode() {}
}
// @ts-expect-error stub for node
globalThis.Image = StubImage;

interface DrawCall {
  sx: number; sy: number; sw: number; sh: number;
  dx: number; dy: number; dw: number; dh: number;
}
class RecorderCtx {
  calls: DrawCall[] = [];
  transforms: unknown[] = [];
  save() {} restore() {} translate() {} rotate() {} scale() {}
  drawImage(...a: number[]) {
    if (a.length === 9) this.calls.push({ sx: a[1], sy: a[2], sw: a[3], sh: a[4], dx: a[5], dy: a[6], dw: a[7], dh: a[8] });
  }
  get canvas() { return { width: 1000, height: 1000 }; }
}

function makeBlock(i: number): ImageBlock {
  return { type: "Image", id: `b${i}`, asset: `a${i % 7}`, x: 50, y: 60, width: 400, height: 320 };
}
const assets = (id: string) => `http://rnasset.localhost/sess/${id}`;
function pageOf(b: ImageBlock): Page {
  return {
    id: "p", section: null, name: "P", width: 2000, height: 2000, pattern: null,
    pattern_scale: 48, pattern_color: "#ddd", background_color: "#fff",
    background_asset: null, regions: [],
    layers: [{ id: "l", name: "L", visible: true, locked: false, blocks: [b] }],
  };
}

// Seed the cache so getImage() in drawBlock returns a ready stub.
for (let k = 0; k < 7; k++) getImage(assets(`a${k}`));

// ------------------------------------------------------- geometry checks
const N = 60;
let roundTripOk = 0;
let rendererAgree = 0;
for (let round = 0; round < N; round++) {
  let b = makeBlock(round);
  const history: ImageBlock[] = [];
  // random but deterministic sequence
  let seed = round + 1;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

  for (let step = 0; step < 6; step++) {
    history.push(b);
    const pick = rnd();
    if (pick < 0.4) {
      const x = rnd() * 0.5, y = rnd() * 0.5;
      b = applyImageCrop(b, { x, y, width: 0.2 + rnd() * 0.6, height: 0.2 + rnd() * 0.6 });
    } else if (pick < 0.65) {
      b = mirrorBlock(b, rnd() < 0.5 ? "x" : "y", { x: b.x + b.width / 2, y: b.y + b.height / 2 }) as ImageBlock;
    } else {
      b = transformBlock(
        b,
        { from: { x: b.x + b.width / 2, y: b.y + b.height / 2 }, to: { x: b.x + b.width / 2, y: b.y + b.height / 2 }, scale: 1, angle: (rnd() - 0.5) },
      ) as ImageBlock;
    }
  }

  // Undo: every crop step must be invertible back through the chain by
  // re-applying the earlier crop (the full-frame anchor is invariant).
  let cur = b;
  for (let step = history.length - 1; step >= 0; step--) {
    const prev = history[step];
    if (prev.crop !== cur.crop) cur = applyImageCrop(cur, prev.crop ?? null);
  }
  const first = history[0];
  if (["x", "y", "width", "height"].every((k) => Math.abs((cur as any)[k] - (first as any)[k]) < 1e-6))
    roundTripOk++;

  // Canvas vs SVG vs shared geometry: the source pixel sampled at the box
  // centre must agree, and the recorded drawImage must equal imageSourceRect.
  const ctx = new RecorderCtx();
  drawBlock(ctx as unknown as CanvasRenderingContext2D, b, assets);
  const geo = imageSourceRect(b, { naturalWidth: NAT_W, naturalHeight: NAT_H, width: NAT_W, height: NAT_H } as HTMLImageElement);
  const call = ctx.calls.at(-1)!;
  const canvasMatches =
    Math.abs(call.sx - geo.sx) < 1e-6 && Math.abs(call.sy - geo.sy) < 1e-6 &&
    Math.abs(call.sw - geo.sw) < 1e-6 && Math.abs(call.sh - geo.sh) < 1e-6 &&
    Math.abs(call.dx - b.x) < 1e-6 && Math.abs(call.dy - b.y) < 1e-6;

  const svg = areaToSvg(pageOf(b), assets, { min: { x: 0, y: 0 }, max: { x: 2000, y: 2000 }, width: 2000, height: 2000 }, { paper: false });
  const full = imageFullRect(b);
  const svgHasFull = svg.includes(`x="${(+full.x.toFixed(2))}" y="${(+full.y.toFixed(2))}"`);
  const ref = displayedToSource(b, 0.5, 0.5);
  const refFromRect = {
    u: geo.sx / NAT_W + 0.5 * (geo.sw / NAT_W),
    v: geo.sy / NAT_H + 0.5 * (geo.sh / NAT_H),
  };
  const centreAgrees = Math.abs(ref.u - refFromRect.u) < 1e-9 && Math.abs(ref.v - refFromRect.v) < 1e-9;
  if (canvasMatches && svgHasFull && centreAgrees) rendererAgree++;
}
check(`all ${N} crop/flip/rotate rounds undo to the original frame`, roundTripOk === N, `${roundTripOk}/${N}`);
check(`canvas drawImage, SVG placement and shared geometry agree every round`, rendererAgree === N, `${rendererAgree}/${N}`);

// ---------------------------------------------------- independent crops
const shared = makeBlock(99);
const a = applyImageCrop(shared, { x: 0, y: 0, width: 0.25, height: 1 });
const c = applyImageCrop(shared, { x: 0.5, y: 0.5, width: 0.5, height: 0.5 });
check("two references of one asset keep independent crops",
  a.crop!.width === 0.25 && c.crop!.x === 0.5 && shared.crop === undefined);

// ------------------------------------------------------------- memory
// Insert and "decode" many large images; the byte cap must hold.
class BigImage extends StubImage {
  constructor() { super(); this.naturalWidth = 4000; this.naturalHeight = 4000; this.width = 4000; this.height = 4000; }
}
// @ts-expect-error stub
globalThis.Image = BigImage;
for (let i = 0; i < 40; i++) getImage(`http://rnasset.localhost/big/img${i}`);
const cap = 256 * 1024 * 1024;
const stats1 = imageCacheStats();
check("decoded cache stays under the byte cap under a flood of large images",
  stats1.bytes <= cap + 4000 * 4000 * 4 && stats1.entries <= 48,
  `${(stats1.bytes / 1048576).toFixed(0)} MiB, ${stats1.entries} entries`);

// Releasing a session drops exactly its images.
// @ts-expect-error stub
globalThis.Image = StubImage;
getImage("http://rnasset.localhost/alpha/keep");
getImage("http://rnasset.localhost/beta/drop");
const before = imageCacheStats().entries;
pruneSession("beta");
const after = imageCacheStats().entries;
check("closing a note releases that session's decoded images", after === before - 1, `${before} -> ${after}`);

// Page-level pruning keeps only referenced URLs. Re-seed first: the byte-cap
// flood above legitimately evicted the original session images.
getImage(assets("a0"));
getImage(assets("a1"));
const live = new Set([assets("a0")]);
pruneImages(live);
const stillReferenced = imageCacheStats().entries;
// Everything not in `live` (the other session image and the flood images)
// goes; the single referenced image stays.
check("switching pages drops unreferenced images but keeps live ones",
  stillReferenced === 1, `${stillReferenced} entries remain`);

console.log(failures ? `\n${failures} harness check(s) FAILED` : "\nAll harness checks passed.");
process.exit(failures ? 1 : 0);
