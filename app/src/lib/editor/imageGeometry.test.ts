import { describe, expect, it } from "vitest";
import type { ImageBlock } from "./blocks";
import { applyImageCrop, FULL_CROP } from "./crop";
import {
  displayedCrop,
  displayedToSource,
  imageFullRect,
  imageGeometry,
  imageSourceRect,
} from "./imageGeometry";

/*
 * These tests pin down the single visible-region semantics shared by the
 * editor canvas, the SVG export and the PDF export: the crop lives in
 * displayed space, flips only change how the stored source is sampled, and
 * every crop/flip/rotation sequence stays invertible.
 */

const img = { naturalWidth: 1000, naturalHeight: 800, width: 1000, height: 800 } as HTMLImageElement;

function block(over: Partial<ImageBlock> = {}): ImageBlock {
  return {
    type: "Image",
    id: "img-1",
    asset: "a1",
    x: 100,
    y: 200,
    width: 400,
    height: 200,
    ...over,
  };
}

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

describe("displayed-space crop geometry", () => {
  it("defaults to the full frame", () => {
    expect(displayedCrop(block())).toEqual(FULL_CROP);
  });

  it("samples the whole source when uncropped", () => {
    expect(imageSourceRect(block(), img)).toEqual({ sx: 0, sy: 0, sw: 1000, sh: 800 });
  });

  it("maps a plain crop to the matching source pixels", () => {
    const b = block({ crop: { x: 0.25, y: 0.5, width: 0.5, height: 0.25 } });
    expect(imageSourceRect(b, img)).toEqual({ sx: 250, sy: 400, sw: 500, sh: 200 });
  });

  it("keeps the crop fixed in displayed space under a horizontal flip", () => {
    const plain = block({ crop: { x: 0.25, y: 0.5, width: 0.5, height: 0.25 } });
    const flipped = block({ ...plain, flip_x: true });

    // The displayed crop is unchanged ...
    expect(displayedCrop(flipped)).toEqual(displayedCrop(plain));
    // ... only the source rectangle starts on the opposite edge.
    expect(imageSourceRect(flipped, img)).toEqual({ sx: 250, sy: 400, sw: 500, sh: 200 });
    expect(imageSourceRect(plain, img).sx).toBe(250);
  });

  it("mirrors both axes of the source origin, never the spans", () => {
    const b = block({
      crop: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 },
      flip_x: true,
      flip_y: true,
    });
    const s = imageSourceRect(b, img);
    expect(s.sx).toBeCloseTo(600, 9);
    expect(s.sy).toBeCloseTo(320, 9);
    expect(s.sw).toBe(300);
    expect(s.sh).toBe(320);
  });

  it("maps displayed points to source pixels, invertibly across flips", () => {
    const b = block({
      crop: { x: 0.1, y: 0.2, width: 0.5, height: 0.5 },
      flip_x: true,
      flip_y: true,
    });
    // Displayed top-left samples the far corner of the source crop region
    // (both axes mirrored); displayed bottom-right its near corner.
    const tl = displayedToSource(b, 0, 0);
    const br = displayedToSource(b, 1, 1);
    expect(tl.u).toBeCloseTo(0.9); // 1 - c.x
    expect(tl.v).toBeCloseTo(0.8); // 1 - c.y
    expect(br.u).toBeCloseTo(0.4); // 1 - (c.x + c.width)
    expect(br.v).toBeCloseTo(0.3);
    // The displayed centre maps to the mirrored source centre of the region.
    const centre = displayedToSource(b, 0.5, 0.5);
    expect(centre.u).toBeCloseTo(0.65);
    expect(centre.v).toBeCloseTo(0.55);
  });

  it("gives the full-image rect and source rect as one consistent mapping", () => {
    const b = block({
      crop: { x: 0.2, y: 0.1, width: 0.4, height: 0.5 },
      flip_x: true,
    });
    const g = imageGeometry(b, img);
    // The full rect painted at inner coordinate u samples source pixels
    // exactly like the source-rect draw the canvas/PDF use.
    const full = imageFullRect(b);
    expect(full).toEqual(g.full);
    const u = 0.37;
    const sampled = (b.x + u * b.width - full.x) / full.width;
    const sourceSampled = g.source.sx / img.naturalWidth + u * (g.source.sw / img.naturalWidth);
    expect(sampled).toBeCloseTo(sourceSampled, 10);
  });
});

describe("applyImageCrop round trips", () => {
  it("crops in place and restores the exact original rect without flips", () => {
    const original = block();
    const cropped = applyImageCrop(original, { x: 0.25, y: 0.5, width: 0.5, height: 0.5 });
    expect(cropped.x).toBeCloseTo(200);
    expect(cropped.y).toBeCloseTo(300);
    expect(cropped.width).toBeCloseTo(200);
    expect(cropped.height).toBeCloseTo(100);

    const reset = applyImageCrop(cropped, null);
    for (const k of ["x", "y", "width", "height"] as const)
      expect(reset[k]).toBeCloseTo(original[k], 10);
    expect(reset.crop).toBeUndefined();
    expect(reset.flip_x).toBeUndefined();
  });

  it("restores the exact original after cropping a mirrored, rotated image back to its crop", () => {
    const original = block({
      rotation: 0.7,
      flip_x: true,
      flip_y: true,
      crop: { x: 0.1, y: 0.2, width: 0.6, height: 0.5 },
    });
    const other = { x: 0.3, y: 0.1, width: 0.25, height: 0.7 };
    const cropped = applyImageCrop(original, other);
    // Cropping back to the original crop restores the original box exactly.
    const back = applyImageCrop(cropped, original.crop!);

    for (const k of ["x", "y", "width", "height"] as const)
      expect(back[k]).toBeCloseTo(original[k], 9);
    expect(back.crop).toEqual(original.crop);
    expect(back.rotation).toBeCloseTo(original.rotation!);
    expect(back.flip_x).toBe(true);
    expect(back.flip_y).toBe(true);
  });

  it("uncropping a rotated, mirrored image lands on the invariant full frame", () => {
    const original = block({
      rotation: 0.7,
      flip_x: true,
      flip_y: true,
      crop: { x: 0.1, y: 0.2, width: 0.6, height: 0.5 },
    });
    const fullW = original.width / original.crop!.width;
    const fullH = original.height / original.crop!.height;
    const reset = applyImageCrop(original, null);
    expect(reset.x).toBeCloseTo(original.x - original.crop!.x * fullW, 9);
    expect(reset.y).toBeCloseTo(original.y - original.crop!.y * fullH, 9);
    expect(reset.width).toBeCloseTo(fullW, 9);
    expect(reset.height).toBeCloseTo(fullH, 9);
    expect(reset.crop).toBeUndefined();
    // And re-applying the original crop reproduces the original box.
    const again = applyImageCrop(reset, original.crop!);
    for (const k of ["x", "y", "width", "height"] as const)
      expect(again[k]).toBeCloseTo(original[k], 9);
  });

  it("cropping back to full after several crops and flips returns to the start", () => {
    let b = block();
    b = applyImageCrop(b, { x: 0.2, y: 0.2, width: 0.6, height: 0.6 });
    b = { ...b, flip_x: true, id: "f1" };
    b = applyImageCrop(b, { x: 0.1, y: 0.3, width: 0.4, height: 0.4 });
    b = { ...b, rotation: 0.5, id: "r1" };
    b = applyImageCrop(b, { x: 0.0, y: 0.0, width: 0.8, height: 0.9 });
    const reset = applyImageCrop(b, null);

    expect(reset.x).toBeCloseTo(100, 9);
    expect(reset.y).toBeCloseTo(200, 9);
    expect(reset.width).toBeCloseTo(400, 9);
    expect(reset.height).toBeCloseTo(200, 9);
  });

  it("anchors the visible pixels: crop then flip equals flip then crop", () => {
    // Whichever order the user chooses, the same displayed region ends up
    // sampling the same source pixels at the same place on the page.
    const cropFirst = applyImageCrop(block(), { x: 0.2, y: 0.2, width: 0.5, height: 0.5 });
    const a = { ...cropFirst, flip_x: true };

    const flipped = { ...block(), flip_x: true, id: "f" };
    const b = applyImageCrop(flipped, { x: 0.2, y: 0.2, width: 0.5, height: 0.5 });

    expect(imageSourceRect(a, img)).toEqual(imageSourceRect(b, img));
    expect(a.x).toBeCloseTo(b.x);
    expect(a.y).toBeCloseTo(b.y);
    expect(a.width).toBeCloseTo(b.width);
    expect(a.height).toBeCloseTo(b.height);
  });

  it("two blocks sharing one asset keep independent crops", () => {
    const a = block({ id: "a" });
    const b = block({ id: "b", x: 600 });
    const croppedA = applyImageCrop(a, { x: 0, y: 0, width: 0.25, height: 1 });
    expect(croppedA.crop).toBeDefined();
    expect(b.crop).toBeUndefined();
    expect(imageSourceRect(b, img)).toEqual({ sx: 0, sy: 0, sw: 1000, sh: 800 });
  });
});

/*
 * Numeric simulation of what each renderer actually draws. They must all put
 * the same source pixel at the same displayed point, after the block's
 * rotation and flips. A content-space box fraction first undoes the rotation
 * to land in box-local space; `displayedToSource` then undoes the flips and
 * the crop. All three renderers must match that reference mapping.
 */
describe("renderer agreement (canvas / SVG / PDF)", () => {
  /** Box fraction in content space -> fraction in the box-local (pre-rotation) frame. */
  function innerFraction(b: ImageBlock, uDisplay: number, vDisplay: number) {
    const r = b.rotation ?? 0;
    const cos = Math.cos(r);
    const sin = Math.sin(r);
    const dx = (uDisplay - 0.5) * b.width;
    const dy = (vDisplay - 0.5) * b.height;
    return {
      u: 0.5 + (cos * dx + sin * dy) / b.width,
      v: 0.5 + (-sin * dx + cos * dy) / b.height,
    };
  }

  function canvasSourceAt(b: ImageBlock, uDisplay: number, vDisplay: number) {
    // Inverse of rotate-then-flip about the box centre.
    const { u, v } = innerFraction(b, uDisplay, vDisplay);
    const local = { u: b.flip_x ? 1 - u : u, v: b.flip_y ? 1 - v : v };
    const s = imageSourceRect(b, img);
    return {
      u: s.sx / img.naturalWidth + local.u * (s.sw / img.naturalWidth),
      v: s.sy / img.naturalHeight + local.v * (s.sh / img.naturalHeight),
    };
  }

  function svgSourceAt(b: ImageBlock, uDisplay: number, vDisplay: number) {
    // Same transform as the canvas; the <image> fills the full rect and is
    // clipped to the box.
    const { u, v } = innerFraction(b, uDisplay, vDisplay);
    const local = { u: b.flip_x ? 1 - u : u, v: b.flip_y ? 1 - v : v };
    const full = imageFullRect(b);
    return {
      u: (b.x + local.u * b.width - full.x) / full.width,
      v: (b.y + local.v * b.height - full.y) / full.height,
    };
  }

  function pdfSourceAt(b: ImageBlock, uDisplay: number, vDisplay: number) {
    // The XObject holds the unflipped source region; the page content
    // transform mirrors the box (then the page's y-up flip turns y around).
    // So a box-local fraction is un-mirrored exactly like the canvas.
    const { u, v } = innerFraction(b, uDisplay, vDisplay);
    const local = { u: b.flip_x ? 1 - u : u, v: b.flip_y ? 1 - v : v };
    const s = imageSourceRect(b, img);
    return {
      u: s.sx / img.naturalWidth + local.u * (s.sw / img.naturalWidth),
      v: s.sy / img.naturalHeight + local.v * (s.sh / img.naturalHeight),
    };
  }

  const cases: ImageBlock[] = [
    block(),
    block({ crop: { x: 0.2, y: 0.1, width: 0.5, height: 0.6 } }),
    block({ crop: { x: 0.2, y: 0.1, width: 0.5, height: 0.6 }, flip_x: true }),
    block({ crop: { x: 0.05, y: 0.25, width: 0.7, height: 0.3 }, flip_y: true, rotation: 0.9 }),
    block({
      crop: { x: 0.3, y: 0.3, width: 0.4, height: 0.4 },
      flip_x: true,
      flip_y: true,
      rotation: -1.3,
    }),
  ];

  for (const b of cases) {
    for (const [u, v] of [
      [0, 0],
      [0.5, 0.5],
      [1, 1],
      [0.25, 0.75],
    ]) {
      it(`agrees at (${u}, ${v}) for ${JSON.stringify({ crop: b.crop, fx: b.flip_x, fy: b.flip_y, r: b.rotation })}`, () => {
        // Reference: undo the rotation to the box-local frame, then the crop
        // and flips map that fraction to the stored source pixel.
        const inner = innerFraction(b, u, v);
        const want = displayedToSource(b, inner.u, inner.v);
        const canvas = canvasSourceAt(b, u, v);
        const svg = svgSourceAt(b, u, v);
        const pdf = pdfSourceAt(b, u, v);
        for (const got of [canvas, svg, pdf]) {
          expect(close(got.u, want.u)).toBe(true);
          expect(close(got.v, want.v)).toBe(true);
        }
      });
    }
  }
});
