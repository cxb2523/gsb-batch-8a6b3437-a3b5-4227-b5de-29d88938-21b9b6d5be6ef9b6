import type { CropRect, ImageBlock } from "#lib/tauri/bindings.ts";

/*
 * The one place that defines what an image block shows.
 *
 * An image block is described entirely in *displayed space*: the space of the
 * picture as the user sees it on the page, with the same orientation as the
 * (possibly mirrored) picture. `crop` is a rectangle in this displayed space,
 * normalized 0..1, and is therefore independent of `flip_x`/`flip_y` and
 * `rotation`. Mirrors and turns only change how the displayed picture is
 * sampled from the stored source; they never touch the crop. That is what
 * lets cropping, flipping and rotating commute and stay invertible, and what
 * makes the editor, thumbnails and every export format draw the same pixels
 * at the same place.
 *
 * Every renderer (canvas in `draw.ts`, SVG in `svg.ts`, PDF in
 * `vectorPdf.ts`) builds its draw from the two rectangles computed here, so
 * the three cannot drift apart:
 *
 * - `source`      – natural pixels of the stored image that are visible.
 *                   A mirror moves the rectangle's origin to the other side;
 *                   the dimensions stay positive and the mirror stays in the
 *                   renderer's transform.
 * - `full`        – where the whole stored image would be painted in the
 *                   renderer's inner (pre-flip, pre-rotation) space. SVG needs
 *                   it because `<image>` cannot take a source sub-rectangle,
 *                   so it paints the full image there and clips to the box.
 *
 * Canvas and PDF draw `source` into the block box inside a
 * rotate-then-flip transform about the box centre; SVG draws `full` clipped
 * to the box inside the same transform. Both map a displayed point to the
 * exact same source pixel (see `displayedToSource`).
 */

export interface ImageGeometry {
  /** Source rectangle in natural image pixels, before any mirror. */
  source: { sx: number; sy: number; sw: number; sh: number };
  /**
   * Full-source destination rectangle in inner content space (before the
   * block's flip/rotation transform), for clip-based renderers.
   */
  full: { x: number; y: number; width: number; height: number };
}

/** The full uncropped frame (`0..1` on both axes). */
export const FULL_CROP: CropRect = { x: 0, y: 0, width: 1, height: 1 };

/** The normalized displayed-space crop of `b` (the full frame when uncropped). */
export function displayedCrop(b: ImageBlock): CropRect {
  return b.crop ?? FULL_CROP;
}

/** Natural pixel dimensions of the decoded source image. */
function naturalSize(img: HTMLImageElement) {
  return { nw: img.naturalWidth || img.width, nh: img.naturalHeight || img.height };
}

/**
 * The rectangle of the stored source image that is visible, in natural
 * pixels. Mirrors swap which side the rectangle starts on; the crop itself
 * stays in displayed space, so a flip never changes the visible region.
 */
export function imageSourceRect(b: ImageBlock, img: HTMLImageElement) {
  const { nw, nh } = naturalSize(img);
  const c = displayedCrop(b);
  return {
    sx: (b.flip_x ? 1 - c.x - c.width : c.x) * nw,
    sy: (b.flip_y ? 1 - c.y - c.height : c.y) * nh,
    sw: c.width * nw,
    sh: c.height * nh,
  };
}

/** Full geometry (source pixels + inner-space full destination) for one block. */
export function imageGeometry(b: ImageBlock, img: HTMLImageElement): ImageGeometry {
  const { nw, nh } = naturalSize(img);
  const c = displayedCrop(b);
  const source = imageSourceRect(b, img);
  const fullW = b.width / c.width;
  const fullH = b.height / c.height;
  return {
    source,
    full: {
      x: b.x - (source.sx / nw) * fullW,
      y: b.y - (source.sy / nh) * fullH,
      width: fullW,
      height: fullH,
    },
  };
}

/**
 * The full-source destination rectangle in inner content space without
 * needing the decoded image: the source origin normalized by the natural
 * size is fully determined by the crop and the flips. This is what an SVG
 * `<image>` paints before its clip and transform.
 */
export function imageFullRect(b: ImageBlock): { x: number; y: number; width: number; height: number } {
  const c = displayedCrop(b);
  const fullW = b.width / c.width;
  const fullH = b.height / c.height;
  const u0 = b.flip_x ? 1 - c.x - c.width : c.x;
  const v0 = b.flip_y ? 1 - c.y - c.height : c.y;
  return {
    x: b.x - u0 * fullW,
    y: b.y - v0 * fullH,
    width: fullW,
    height: fullH,
  };
}

/**
 * Maps a normalized point in displayed space to normalized coordinates in
 * the stored source image. The single source of truth for "which source
 * pixel does the user see here"; tests assert every renderer follows it.
 */
export function displayedToSource(b: ImageBlock, u: number, v: number): { u: number; v: number } {
  const c = displayedCrop(b);
  const du = c.x + u * c.width;
  const dv = c.y + v * c.height;
  return {
    u: b.flip_x ? 1 - du : du,
    v: b.flip_y ? 1 - dv : dv,
  };
}
