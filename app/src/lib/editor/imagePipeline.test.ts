import { describe, expect, it } from "vitest";
import type { Page } from "#lib/tauri/bindings.ts";
import { boundsFromRect } from "#lib/util/canvasBounds.ts";
import { mirrorBlock, transformBlock, type ImageBlock } from "./blocks";
import { applyImageCrop } from "./crop";
import { imageFullRect, imageSourceRect } from "./imageGeometry";
import { areaToSvg } from "./render/svg";

/*
 * End-to-end of the image pipeline the user actually drives: insert, crop,
 * flip, rotate (the lasso menu and crop dialog call exactly these helpers),
 * then run the SVG exporter. The asserts pin the visible-region semantics the
 * editor canvas, thumbnail and PNG/SVG/PDF exports share.
 */

const IMG = { naturalWidth: 1200, naturalHeight: 900, width: 1200, height: 900 } as HTMLImageElement;

function inserted(): ImageBlock {
  return {
    type: "Image",
    id: "i0",
    asset: "asset-1",
    x: 0,
    y: 0,
    width: 400,
    height: 300,
  };
}

function pageWith(b: ImageBlock): Page {
  return {
    id: "p",
    section: null,
    name: "Page 1",
    width: 1000,
    height: 1000,
    pattern: null,
    pattern_scale: 48,
    pattern_color: "#dddddd",
    background_color: "#ffffff",
    background_asset: null,
    regions: [],
    layers: [
      { id: "l", name: "Layer 1", visible: true, locked: false, blocks: [b] },
    ],
  };
}

const rot = (b: ImageBlock, angle: number): ImageBlock =>
  transformBlock(b, { from: { x: b.x + b.width / 2, y: b.height / 2 }, to: { x: b.x + b.width / 2, y: b.height / 2 }, scale: 1, angle }) as ImageBlock;

describe("insert -> crop -> flip -> rotate -> export pipeline", () => {
  it("keeps the same visible source pixels through the whole gesture sequence", () => {
    let b = inserted();

    b = applyImageCrop(b, { x: 0.2, y: 0.1, width: 0.5, height: 0.6 });
    b = mirrorBlock(b, "x", { x: b.x + b.width / 2, y: b.y + b.height / 2 }) as ImageBlock;
    b = rot(b, Math.PI / 2);

    // The crop survives the flip and rotation unchanged in displayed space.
    expect(b.crop).toEqual({ x: 0.2, y: 0.1, width: 0.5, height: 0.6 });
    expect(b.flip_x).toBe(true);
    expect(Math.abs((b.rotation ?? 0) - Math.PI / 2)).toBeLessThan(1e-4);

    // The sampled source region is the mirrored crop; rotation never moves it.
    const s = imageSourceRect(b, IMG);
    expect(s.sw).toBeCloseTo(0.5 * 1200);
    expect(s.sh).toBeCloseTo(0.6 * 900);
    expect(s.sx).toBeCloseTo((1 - 0.2 - 0.5) * 1200);
    expect(s.sy).toBeCloseTo(0.1 * 900);
  });

  it("undoing the gestures by re-applying the inverse crop restores the frame", () => {
    let b = inserted();
    const start = { ...b };
    b = applyImageCrop(b, { x: 0.3, y: 0.2, width: 0.4, height: 0.5 });
    b = mirrorBlock(b, "y", { x: b.x + b.width / 2, y: b.y + b.height / 2 }) as ImageBlock;
    b = rot(b, 0.4);
    const transformed = { ...b };
    // Re-crop to full: lands on the invariant full frame, which is the
    // originally inserted image since it was uncropped at insert time.
    const full = applyImageCrop(b, null);
    expect(full.width).toBeCloseTo(start.width);
    expect(full.height).toBeCloseTo(start.height);
    expect(full.crop).toBeUndefined();
    // Re-apply the same crop to reproduce the pre-uncrop block exactly:
    // crop -> uncrop -> crop is the identity on the visible region.
    const again = applyImageCrop(full, { x: 0.3, y: 0.2, width: 0.4, height: 0.5 });
    for (const k of ["x", "y", "width", "height"] as const)
      expect(again[k]).toBeCloseTo(transformed[k], 9);
    expect(again.crop).toEqual(transformed.crop);
  });

  it("exports an SVG whose clip is the block box and whose image covers the same region", () => {
    let b = inserted();
    b = applyImageCrop(b, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
    b = mirrorBlock(b, "x", { x: b.x + b.width / 2, y: b.y + b.height / 2 }) as ImageBlock;
    b = rot(b, Math.PI / 4);

    const svg = areaToSvg(pageWith(b), () => "http://rnasset.localhost/s/a", boundsFromRect(0, 0, 1000, 1000), {
      paper: false,
    });

    // The clip path is exactly the (rotated group's) block box.
    const num = (v: number) => +v.toFixed(2);
    expect(svg).toContain(
      `<rect x="${num(b.x)}" y="${num(b.y)}" width="${num(b.width)}" height="${num(b.height)}"/>`,
    );
    // The <image> is placed at the shared full-rect geometry, so it draws the
    // same pixels the canvas drawImage source-rect path does.
    const full = imageFullRect(b);
    expect(svg).toContain(`x="${num(full.x)}" y="${num(full.y)}" width="${num(full.width)}" height="${num(full.height)}"`);
    // Rotation and horizontal flip are both expressed as one group transform.
    expect(svg).toContain("rotate(");
    expect(svg).toContain("scale(-1 1)");
  });

  it("lets two blocks reference one asset with fully independent crops", () => {
    const a = inserted();
    const b2: ImageBlock = { ...inserted(), id: "i1", x: 500, y: 500 };
    const croppedA = applyImageCrop(a, { x: 0, y: 0, width: 0.2, height: 1 });

    expect(croppedA.crop).toEqual({ x: 0, y: 0, width: 0.2, height: 1 });
    expect(b2.crop).toBeUndefined();
    expect(imageSourceRect(b2, IMG)).toEqual({ sx: 0, sy: 0, sw: 1200, sh: 900 });
    // Cropping the second block does not touch the first's crop or box.
    const croppedB = applyImageCrop(b2, { x: 0.5, y: 0.5, width: 0.5, height: 0.5 });
    expect(croppedA.crop).toEqual({ x: 0, y: 0, width: 0.2, height: 1 });
    expect(croppedB.crop).toEqual({ x: 0.5, y: 0.5, width: 0.5, height: 0.5 });

    const svg = areaToSvg(pageWith(a), () => "http://rnasset.localhost/s/a", boundsFromRect(0, 0, 1000, 1000), {
      paper: false,
    });
    expect(svg).toContain("clip-path=");
  });
});
