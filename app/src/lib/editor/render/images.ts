import { invalidateInk } from "./scheduler";

/*
 * Decoded <img> elements for note assets, keyed by their URL: the same
 * asset id has a different URL in every note's session (and a data URL in
 * export), and a URL's data never changes, so entries never go stale.
 *
 * A decoded slide is width × height × 4 bytes (about 6 MB for a 1700 × 960
 * render), so the cache is bounded two ways:
 *
 * - at most `LIMIT` entries, and
 * - at most `MAX_BYTES` of decoded pixels in total.
 *
 * Either limit evicts the least recently used entries. Map order is
 * insertion order, so re-inserting on use keeps the least recently used
 * entry first. `pruneImages` additionally drops entries nothing references
 * any more (a closed note, a page the user left), so switching tabs or
 * closing a note releases the decoded bitmaps instead of waiting for them
 * to age out of the LRU. Evicting is cheap: the image is reloaded from its
 * URL (served from the note's file) when it is needed again.
 */

const images = new Map<string, HTMLImageElement>();
const LIMIT = 48;
/** Upper bound on decoded pixels, about 256 MB (48 entries of ~6 MB slides). */
const MAX_BYTES = 256 * 1024 * 1024;

function decodedBytes(img: HTMLImageElement): number {
  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  return w * h * 4;
}

function touch(src: string, img: HTMLImageElement) {
  images.delete(src);
  images.set(src, img);
}

function evict() {
  let bytes = 0;
  for (const img of images.values()) bytes += decodedBytes(img);
  // Evict least recently used entries until both bounds hold again.
  while (images.size >= LIMIT || bytes > MAX_BYTES) {
    const oldest = images.keys().next().value;
    if (oldest === undefined) break;
    const img = images.get(oldest)!;
    bytes -= decodedBytes(img);
    images.delete(oldest);
  }
}

/**
 * Returns the decoded image if it is ready, otherwise starts loading it and
 * returns `undefined`. A redraw is requested once it finishes.
 */
export function getImage(src: string | undefined): HTMLImageElement | undefined {
  if (!src) return undefined;

  let img = images.get(src);
  if (img) {
    touch(src, img);
  } else {
    evict();
    img = new Image();
    // Served from another origin (the rnasset scheme); without CORS the
    // canvases drawing it could no longer be exported.
    img.crossOrigin = "anonymous";
    img.onload = () => {
      evict();
      invalidateInk();
    };
    // Evict failed loads so a transient error does not stick forever.
    img.onerror = () => {
      if (images.get(src) === img) images.delete(src);
    };
    img.src = src;
    images.set(src, img);
  }

  return img.complete && img.naturalWidth > 0 ? img : undefined;
}

/** Resolves once the image is decoded, for one-off renders like export. */
export async function loadImage(src: string | undefined): Promise<HTMLImageElement | undefined> {
  if (!src) return undefined;
  getImage(src);
  const img = images.get(src);
  if (!img) return undefined;
  try {
    await img.decode();
    return img;
  } catch {
    if (images.get(src) === img) images.delete(src);
    return undefined;
  }
}

/** Number of cached decoded images and their approximate pixel memory (tests/diagnostics). */
export function imageCacheStats(): { entries: number; bytes: number } {
  let bytes = 0;
  for (const img of images.values()) bytes += decodedBytes(img);
  return { entries: images.size, bytes };
}

/** Whether an entry can only be referenced from note sessions (not an export data URL). */
function isSessionUrl(src: string): boolean {
  return src.startsWith("http://") || src.startsWith("https://") || src.includes("://");
}

/**
 * Forgets decoded images that none of `liveUrls` can reach anymore. Called
 * when a note closes or the visible pages change, so bitmaps of assets the
 * note no longer shows are released promptly instead of lingering in the LRU.
 * Standalone data URLs (SVG/PNG export builds its own) are left for the LRU,
 * since they are not tied to an asset session.
 */
export function pruneImages(liveUrls: ReadonlySet<string>): void {
  for (const src of images.keys()) {
    if (isSessionUrl(src) && !liveUrls.has(src)) images.delete(src);
  }
}

/**
 * Drops every cached image whose URL belongs to one asset `session`. A tab
 * closing deletes that session on the backend, so its decoded bitmaps can
 * never be needed again.
 */
export function pruneSession(session: string): void {
  for (const src of images.keys()) {
    if (isSessionUrl(src) && src.includes(`/${session}/`)) images.delete(src);
  }
}
