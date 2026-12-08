import type { CropRect, Page } from "#lib/tauri/bindings.ts";
import { newId, translateBlock, type ImageBlock } from "./blocks";
import { displayedCrop, FULL_CROP } from "./imageGeometry.ts";

// Re-exported so existing `crop.ts` importers (and the crop dialog) keep one
// entry point; the constant itself lives with the geometry it belongs to.
export { FULL_CROP };

/** Smallest crop span along either axis, so a crop cannot collapse to nothing. */
export const MIN_CROP_SPAN = 0.02;

const EPS = 1e-4;

/** Whether `c` covers the entire source image (no crop needed). */
export function isFullCrop(c?: CropRect | null): boolean {
  if (!c) return true;
  return (
    Math.abs(c.x) < EPS &&
    Math.abs(c.y) < EPS &&
    Math.abs(c.width - 1) < EPS &&
    Math.abs(c.height - 1) < EPS
  );
}

/**
 * Clamps a crop rectangle into `[0, 1]` with at least `MIN_CROP_SPAN` width
 * and height. Returns `null` if the result covers the whole image.
 */
export function normalizeCrop(c: CropRect): CropRect | null {
  const x = Math.max(0, Math.min(1 - MIN_CROP_SPAN, c.x));
  const y = Math.max(0, Math.min(1 - MIN_CROP_SPAN, c.y));
  const width = Math.max(MIN_CROP_SPAN, Math.min(1 - x, c.width));
  const height = Math.max(MIN_CROP_SPAN, Math.min(1 - y, c.height));
  const out: CropRect = { x, y, width, height };
  return isFullCrop(out) ? null : out;
}

/**
 * Computes the virtual uncropped source rectangle in content space for a
 * cropped destination box `(x, y, width, height)`. Used by SVG rendering and
 * when re-cropping so the visible region stays anchored in place.
 */
export function uncroppedRect(
  rect: { x: number; y: number; width: number; height: number },
  crop?: CropRect | null,
): { x: number; y: number; width: number; height: number } {
  const c = crop ?? FULL_CROP;
  const fullW = rect.width / c.width;
  const fullH = rect.height / c.height;
  return {
    x: rect.x - c.x * fullW,
    y: rect.y - c.y * fullH,
    width: fullW,
    height: fullH,
  };
}

/**
 * Applies `nextCrop` (`null` = uncrop) to an image block, keeping the visible
 * pixels in the same position and scale on the page. Returns a new block with
 * a fresh id.
 *
 * Both the old and new crops live in *displayed space* (the picture as the
 * user sees it, see `imageGeometry.ts`), so this never depends on
 * `flip_x`/`flip_y` or on `rotation`: the box and the full image are
 * axis-aligned in the block's own local frame, and cropping only changes
 * which part of that frame the box covers. Because the full-image rectangle
 * is a fixed anchor, any crop sequence — including cropping back to full,
 * and interleaved with flips, rotations and undo — reproduces the same box
 * for the same crop, so the visible region never drifts.
 */
export function applyImageCrop(b: ImageBlock, nextCrop: CropRect | null): ImageBlock {
  const norm = nextCrop ? normalizeCrop(nextCrop) : null;
  const old = displayedCrop(b);
  const c = norm ?? FULL_CROP;
  // The box `b.width/b.height` is the *cropped* box, so recover the full
  // source image's size first. This full size is invariant under cropping.
  const fullW = b.width / old.width;
  const fullH = b.height / old.height;

  // In the block's local frame (the unrotated picture), both the current box
  // and the full-image rectangle are axis-aligned; the crop is just where the
  // box sits inside that full rectangle. Recover the full rectangle's local
  // top-left, then take the new crop region out of it. Because this whole
  // computation is local, it never touches `rotation` or the flips — those
  // only orient the box on the page and are copied through unchanged. That is
  // what makes any sequence of crops (including back to full) an exact
  // inversion: the full rectangle position is the fixed anchor.
  const fullX = b.x - old.x * fullW;
  const fullY = b.y - old.y * fullH;
  const newW = c.width * fullW;
  const newH = c.height * fullH;

  const out: ImageBlock = {
    ...b,
    id: newId(),
    x: fullX + c.x * fullW,
    y: fullY + c.y * fullH,
    width: newW,
    height: newH,
  };
  if (norm) out.crop = norm;
  else delete out.crop;
  return out;
}

/**
 * Applies `nextCrop` (`null` = uncrop) to a page's PDF background. Adjusts
 * the page's width and height to match the cropped region's aspect ratio (so
 * the PDF is never stretched) and shifts existing blocks so annotations stay
 * aligned with the PDF content.
 */
export function applyPagePdfCrop(page: Page, nextCrop: CropRect | null): Page {
  if (!page.background_asset || !(page.width > 0 && page.height > 0)) return page;
  const norm = nextCrop ? normalizeCrop(nextCrop) : null;
  const old = page.background_crop ?? FULL_CROP;
  const next = norm ?? FULL_CROP;
  const fullW = page.width / old.width;
  const fullH = page.height / old.height;
  const dx = (old.x - next.x) * fullW;
  const dy = (old.y - next.y) * fullH;
  const shifted = Math.abs(dx) > EPS || Math.abs(dy) > EPS;

  const layers = shifted
    ? page.layers.map((l) =>
        l.blocks.length ? { ...l, blocks: l.blocks.map((b) => translateBlock(b, dx, dy)) } : l,
      )
    : page.layers;

  const regions = shifted
    ? page.regions.map((r) => ({ ...r, id: newId(), x: r.x + dx, y: r.y + dy }))
    : page.regions;

  const out: Page = {
    ...page,
    width: Math.round(next.width * fullW * 100) / 100,
    height: Math.round(next.height * fullH * 100) / 100,
    layers,
    regions,
  };
  if (norm) out.background_crop = norm;
  else delete out.background_crop;
  return out;
}
