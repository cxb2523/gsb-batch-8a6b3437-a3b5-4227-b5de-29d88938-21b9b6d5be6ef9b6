// PNG long-image export: renders the live reading-view DOM into a single tall
// PNG via modern-screenshot (SVG foreignObject). Lazy-loads the library to
// keep it out of the main chunk.
//
// Design goals (see the export test suite):
//  - the stage widens to fit every non-wrappable element (wide tables, math,
//    mermaid, long code lines) — nothing is clipped on the right;
//  - long code lines stay on one line instead of being force-wrapped;
//  - images are inlined (local fs / public http); broken or intranet images
//    degrade to an empty placeholder and never fail the whole export;
//  - math and mermaid are verified rendered before capture (placeholder
//    markup is never screenshotted);
//  - adaptive scale consumes the full canvas pixel budget instead of
//    failing, and repeated exports of one document are pixel-stable;
//  - a module-level queue serializes exports so concurrent / repeated
//    triggers and mid-flight document switches cannot interleave state, and
//    every temporary stage is removed in `finally`.
import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import { inlineImages } from "./exportInline";
import { buildDefaultPath } from "./useExport";
import { i18n } from "../i18n";

function t(key: string): string {
  return i18n.global.t(key);
}

// Chromium's theoretical per-canvas limits are ~65535 px per edge and ~268M
// total pixels, but the SVG foreignObject capture pipeline holds several
// buffers (foreignObject → image → canvas) at once, so allocations anywhere
// near the theoretical cap exhaust GPU/process memory and crash the renderer.
// MAX_EDGE keeps the hard per-edge bound; MAX_AREA is a conservative,
// empirically safe *device-pixel* budget that still leaves normal documents
// at the sharp 2x scale while pathological width/length drop the scale
// continuously instead of crashing or failing.
const MAX_EDGE = 65535;
const MAX_AREA = 1e8;
// Soft readability floor: below this scale 16px body text gets hard to read.
// It only emits a warning — capture still proceeds rather than failing.
const MIN_READABLE_SCALE = 0.5;
const IMAGE_LOAD_TIMEOUT = 15000;
const RENDER_WAIT_TIMEOUT = 10000;

// 1x1 transparent PNG. Images that cannot be inlined (intranet SSRF block,
// dead host, corrupt local file) are swapped to this so the screenshot shows
// an empty region instead of a broken-image glyph, and one slow URL can
// never stall modern-screenshot's own media loader.
const TRANSPARENT_PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const bin = globalThis.atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

// WYSIWYG background: the first opaque ancestor background of the reader.
function resolveBackground(el: HTMLElement | null): string {
  let node: HTMLElement | null = el;
  while (node) {
    const bg = globalThis.getComputedStyle(node).backgroundColor;
    if (bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent") return bg;
    node = node.parentElement;
  }
  return "#ffffff";
}

// Override the reading view's scroll containers for the screenshot (#37):
// every horizontal scroll layer opens up so wide content lays out fully now
// that the stage is widened to fit it. Long code lines keep their natural
// `white-space: pre` (no force-wrap) — the stage grows to their full length.
const EXPORT_STYLE = `
.mdr-png-export pre,
.mdr-png-export pre code {
  overflow: visible;
  white-space: pre;
  word-break: normal;
  overflow-wrap: normal;
}
.mdr-png-export .table-wrap,
.mdr-png-export .math-block,
.mdr-png-export .mermaid-block { overflow: visible; }
.mdr-png-export .mermaid-block svg { max-width: none; }
`;

/**
 * Natural width the image needs so nothing clips: the reader width, or the
 * widest overflowing element (tables, math, mermaid, preformatted code,
 * images, svg). Measured on the detached clone inside a width-agnostic stage
 * so every scrollWidth reports its true laid-out extent.
 */
function measureNeededWidth(clone: HTMLElement, fallbackWidth: number): number {
  let needed = Math.max(clone.clientWidth || fallbackWidth, fallbackWidth);
  clone
    .querySelectorAll<HTMLElement>(
      ".table-wrap, .math-block, .mermaid-block, pre, img, svg, table"
    )
    .forEach((el) => {
      // scrollWidth covers content overflow; offsetWidth covers intrinsically
      // wide content (e.g. an svg whose box is wider than the reader).
      needed = Math.max(needed, el.scrollWidth, el.offsetWidth || 0);
    });
  return needed;
}

/**
 * Verify the math/mermaid post-processing really finished before capture.
 * Resolves once every placeholder has been replaced (or rejects on timeout),
 * so a not-yet-drawn formula/diagram can never be screenshotted.
 */
async function waitForRenderedContent(root: HTMLElement): Promise<void> {
  const deadline = Date.now() + RENDER_WAIT_TIMEOUT;
  while (Date.now() < deadline) {
    const unrenderedMermaid = root.querySelectorAll(
      ".mermaid-block:not(.mermaid-rendered)"
    ).length;
    const unrenderedMath = Array.from(
      root.querySelectorAll<HTMLElement>(".math-inline, .math-block")
    ).some((el) => !el.classList.contains("katex") && !el.querySelector(".katex"));
    if (unrenderedMermaid === 0 && !unrenderedMath) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(t("export.pngRenderTimeout"));
}

/**
 * Any img still pointing at a remote URL after inlining is unreachable from
 * a standalone capture (intranet block, dead host, fetch failure). Swap it
 * for a transparent placeholder up front — an empty region, not a glyph,
 * and no dependency on a slow host during the screenshot.
 */
function neutralizeRemoteImages(root: HTMLElement): number {
  let count = 0;
  root.querySelectorAll<HTMLImageElement>("img").forEach((img) => {
    const src = img.getAttribute("src") || "";
    if (src && !src.startsWith("data:")) {
      img.setAttribute("src", TRANSPARENT_PIXEL);
      count++;
    }
  });
  return count;
}

/**
 * Validate that every remaining (data:) image actually decodes. A corrupt
 * local file still produces a syntactically valid data URL whose bitmap is
 * undecodable — without this it would paint a broken-image glyph. Replace
 * any failure with the transparent placeholder so the export never shows a
 * 裂图, only an empty region. Bounded so one bad image can't stall export.
 */
async function neutralizeUndecodableImages(root: HTMLElement): Promise<number> {
  const imgs = Array.from(root.querySelectorAll<HTMLImageElement>("img"));
  let count = 0;
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          const finish = () => resolve();
          const timer = setTimeout(finish, IMAGE_LOAD_TIMEOUT);
          const done = (ok: boolean) => {
            clearTimeout(timer);
            if (!ok) {
              img.setAttribute("src", TRANSPARENT_PIXEL);
              count++;
            }
            finish();
          };
          if (img.complete) {
            done(img.naturalWidth > 0);
            return;
          }
          img.addEventListener("load", () => done(img.naturalWidth > 0), { once: true });
          img.addEventListener("error", () => done(false), { once: true });
        })
    )
  );
  return count;
}

/** Wait until inlined (data:) images decoded and document fonts are ready. */
async function waitForImages(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll<HTMLImageElement>("img"));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) return resolve();
          const timer = setTimeout(resolve, IMAGE_LOAD_TIMEOUT);
          const done = () => {
            clearTimeout(timer);
            resolve();
          };
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
        })
    )
  );
  if (document.fonts?.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise((r) => setTimeout(r, IMAGE_LOAD_TIMEOUT)),
    ]);
  }
}

/**
 * Adaptive scale within Chromium's canvas limits. Normal documents stay at
 * the sharp 2x; as the laid-out pixel area approaches the canvas budget the
 * scale drops continuously instead of failing. Length never forces a hard
 * error. Rounded down to two decimals so repeated exports stay bit-stable.
 */
function computeScale(width: number, height: number): number {
  const scale = Math.min(
    2,
    MAX_EDGE / width,
    MAX_EDGE / height,
    Math.sqrt(MAX_AREA / (width * height))
  );
  return Math.max(0.01, Math.floor(scale * 100) / 100);
}

// Serializes all exports process-wide. Each job clones its body at dequeue
// time, so concurrent triggers or a document switched mid-flight can never
// bleed one export's intermediate DOM into another.
let queueTail: Promise<unknown> = Promise.resolve();

export interface PngExportMetrics {
  /** Laid-out stage size in CSS pixels. */
  width: number;
  height: number;
  /** Applied device-pixel ratio. */
  scale: number;
  /** Final canvas size in device pixels. */
  canvasWidth: number;
  canvasHeight: number;
  /** Images replaced by an empty placeholder (unreachable or undecodable). */
  neutralizedImages: number;
}

export async function exportToPng(
  body: HTMLElement,
  baseName: string,
  sourceFilePath?: string,
  onMetrics?: (metrics: PngExportMetrics) => void
): Promise<string | null> {
  // Resolve the destination at trigger time (the save dialog expects a user
  // gesture); a cancelled dialog aborts before any work is queued.
  const stem = baseName.replace(/\.[^.]+$/, "");
  const dest = await save({
    title: t("export.dialogPng"),
    defaultPath: buildDefaultPath(sourceFilePath, stem + ".png"),
    filters: [{ name: "PNG", extensions: ["png"] }],
  });
  if (!dest) return null;

  // Freeze the reader width at trigger time. A concurrent trigger or a
  // document switch can detach/re-render `body` before this queued job runs;
  // reading clientWidth then would return a stale/zero width and make
  // back-to-back exports of the same document come out different sizes.
  const readerWidth = body.clientWidth || 900;
  const job = capture(body, dest, readerWidth, onMetrics);
  // Chain onto the tail regardless of the previous job's outcome, so one
  // failed export can never stall the whole queue.
  const awaited = queueTail.then(() => job, () => job);
  queueTail = awaited.then(
    () => undefined,
    () => undefined
  );
  return awaited.then(() => dest);
}

/** One serialized capture: clone → inline → stage → measure → capture. */
async function capture(
  body: HTMLElement,
  dest: string,
  readerWidth: number,
  onMetrics?: (metrics: PngExportMetrics) => void
): Promise<void> {
  let stage: HTMLElement | null = null;
  let neutralizedImages = 0;
  try {
    const { domToPng } = await import("modern-screenshot");

    // Clone synchronously at dequeue: a document switched after the trigger
    // cannot affect this export's content.
    const clone = body.cloneNode(true) as HTMLElement;
    clone.querySelectorAll(".find-highlight").forEach((el) => {
      const parent = el.parentNode;
      if (!parent) return;
      while (el.firstChild) parent.insertBefore(el.firstChild, el);
      parent.removeChild(el);
    });
    clone.querySelectorAll(".header-anchor").forEach((el) => el.remove());
    clone.classList.add("mdr-png-export");

    // Local/public images become data URLs; anything left remote is a
    // known-unreachable source and becomes an empty placeholder.
    await inlineImages(clone);
    neutralizedImages += neutralizeRemoteImages(clone);
    const background = resolveBackground(body);
    stage = document.createElement("div");
    stage.setAttribute("data-mdr-export-stage", "1");
    stage.setAttribute(
      "style",
      "position:fixed;left:-100000px;top:0;z-index:-1;visibility:hidden;"
    );
    stage.style.backgroundColor = background;
    const style = document.createElement("style");
    style.textContent = EXPORT_STYLE;
    stage.appendChild(style);
    stage.appendChild(clone);
    document.body.appendChild(stage);

    // Drop the reader's centered max-width so the clone can fill the stage.
    clone.style.maxWidth = "none";
    clone.style.width = "auto";
    clone.style.margin = "0";
    let width = Math.min(
      Math.max(measureNeededWidth(clone, readerWidth), 320),
      MAX_EDGE
    );
    stage.style.width = width + "px";
    stage.style.visibility = "visible";

    // Only capture once async rendering and image/font loading have settled.
    await waitForRenderedContent(clone);
    await waitForImages(clone);
    // Replace any data: image that failed to decode (corrupt local file) so
    // the final picture shows an empty region, never a broken-image glyph.
    neutralizedImages += await neutralizeUndecodableImages(clone);
    // Re-measure now that images/math/mermaid hold their final sizes.
    width = Math.min(
      Math.max(measureNeededWidth(clone, readerWidth), 320),
      MAX_EDGE
    );
    stage.style.width = width + "px";
    const height = stage.clientHeight;

    const scale = computeScale(width, height);
    if (scale < MIN_READABLE_SCALE) {
      console.warn(
        `[png-export] scale ${scale} below readable floor for ${width}x${height}`
      );
    }

    const dataUrl = await domToPng(clone, {
      scale,
      width,
      height,
      backgroundColor: background,
      timeout: IMAGE_LOAD_TIMEOUT,
      fetch: {
        requestInit: { cache: "force-cache" },
        placeholderImage: TRANSPARENT_PIXEL,
      },
    });
    onMetrics?.({
      width,
      height,
      scale,
      canvasWidth: Math.floor(width * scale),
      canvasHeight: Math.floor(height * scale),
      neutralizedImages,
    });
    await writeFile(dest, dataUrlToBytes(dataUrl));
  } finally {
    // Defensive cleanup of stray mermaid temp nodes plus our own stage, so a
    // failed export never leaves intermediate DOM in the live document.
    document
      .querySelectorAll(
        'body > div[id^="dmermaid-"], body > div[id^="mermaid-"]'
      )
      .forEach((el) => el.remove());
    stage?.remove();
  }
}
