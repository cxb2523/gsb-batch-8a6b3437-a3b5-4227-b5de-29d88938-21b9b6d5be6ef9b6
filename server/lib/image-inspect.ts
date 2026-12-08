// Content-based image identification + pixel dimension parsing.
//
// This module is intentionally dependency-free and pure: both the local
// filesystem read path and the remote SFTP read path feed the *same* byte
// buffers into `inspectImage`, so the two paths can never disagree about
// format or dimensions for an identical file. Identification is based on the
// leading bytes / container structure (magic numbers and header boxes), never
// on the file extension.

export type ImageKind =
  | "png"
  | "jpeg"
  | "gif"
  | "webp"
  | "bmp"
  | "ico"
  | "svg"
  | "avif";

export interface ImageInfo {
  kind: ImageKind;
  /** Human-readable uppercase format label, e.g. "PNG". */
  format: string;
  /** IANA-ish media type used for the preview blob / Content-Type. */
  mime: string;
  /** Pixel width, or null when the header did not expose it. */
  width: number | null;
  /** Pixel height, or null when the header did not expose it. */
  height: number | null;
  /** Whether the format/head indicates multiple frames (best-effort). */
  animated: boolean;
}

export const IMAGE_FORMAT_META: Record<
  ImageKind,
  { format: string; mime: string }
> = {
  png: { format: "PNG", mime: "image/png" },
  jpeg: { format: "JPEG", mime: "image/jpeg" },
  gif: { format: "GIF", mime: "image/gif" },
  webp: { format: "WebP", mime: "image/webp" },
  bmp: { format: "BMP", mime: "image/bmp" },
  ico: { format: "ICO", mime: "image/x-icon" },
  svg: { format: "SVG", mime: "image/svg+xml" },
  avif: { format: "AVIF", mime: "image/avif" },
};

/**
 * Maximum number of leading bytes read solely to identify the image and parse
 * its dimensions. Metadata headers live in the first few KiB for every common
 * format; 256 KiB also comfortably covers large EXIF/XMP prefixes before a
 * JPEG SOF marker. This is the explicit byte budget for the meta read.
 */
export const IMAGE_META_HEAD_BUDGET = 256 * 1024; // 256 KiB

/**
 * Maximum bytes transferred by a single image chunk request. The preview
 * client assembles the whole file from bounded chunks, so no single read or
 * HTTP transfer can ever grow with the file size.
 */
export const IMAGE_CHUNK_BUDGET = 1024 * 1024; // 1 MiB per chunk

/**
 * Hard ceiling for a single budgeted read on the server side. Requested
 * offset/limit ranges are clamped to this value.
 */
export const IMAGE_MAX_CHUNK_BYTES = IMAGE_CHUNK_BUDGET;

function makeInfo(
  kind: ImageKind,
  width: number | null,
  height: number | null,
  animated = false,
): ImageInfo {
  return { kind, ...IMAGE_FORMAT_META[kind], width, height, animated };
}

function readU16LE(buf: Buffer, off: number): number {
  return buf.readUInt16LE(off);
}

function readU16BE(buf: Buffer, off: number): number {
  return buf.readUInt16BE(off);
}

function readU24LE(buf: Buffer, off: number): number {
  return buf.readUIntLE(off, 3);
}

function readU32BE(buf: Buffer, off: number): number {
  return buf.readUInt32BE(off);
}

/** True when the first `limit` bytes contain a NUL (classic binary heuristic). */
export function containsNulByte(buf: Buffer, limit = 8192): boolean {
  const end = Math.min(buf.length, limit);
  for (let i = 0; i < end; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

// --- Per-format dimension parsers -----------------------------------------

function inspectPng(buf: Buffer): ImageInfo | null {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.subarray(0, 8).equals(sig) === false) return null;
  // IHDR: length(4) "IHDR"(4) width(4 BE) height(4 BE) ...
  if (buf.length < 24 || buf.toString("ascii", 12, 16) !== "IHDR") {
    return makeInfo("png", null, null);
  }
  const width = readU32BE(buf, 16);
  const height = readU32BE(buf, 20);
  return makeInfo("png", width > 0 ? width : null, height > 0 ? height : null);
}

function inspectJpeg(buf: Buffer): ImageInfo | null {
  // JPEG starts with SOI (FF D8), usually followed by an APPn marker.
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;

  let p = 2;
  while (p + 4 <= buf.length) {
    // Skip any fill bytes (0xFF) and locate a marker prefix.
    if (buf[p] !== 0xff) {
      p += 1;
      continue;
    }
    while (p < buf.length && buf[p] === 0xff) p += 1;
    if (p >= buf.length) break;
    const marker = buf[p];
    p += 1;

    // SOI / TEM / RSTn have no length segment.
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    // EOI or SOS: the header walk ends here (SOS precedes entropy data).
    if (marker === 0xd9 || marker === 0xda) break;

    if (p + 2 > buf.length) break;
    const segmentLength = readU16BE(buf, p);
    if (segmentLength < 2 || p + segmentLength > buf.length) {
      // Truncated head: cannot continue the marker walk reliably.
      break;
    }

    // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry dimensions.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      // Segment layout: length(2) precision(1) height(2 BE) width(2 BE)
      if (p + 7 <= buf.length) {
        const height = readU16BE(buf, p + 3);
        const width = readU16BE(buf, p + 5);
        return makeInfo(
          "jpeg",
          width > 0 ? width : null,
          height > 0 ? height : null,
        );
      }
      break;
    }

    p += segmentLength;
  }

  // Definitely JPEG by SOI magic even if the SOF frame was beyond the head.
  return makeInfo("jpeg", null, null);
}

function inspectGif(buf: Buffer): ImageInfo | null {
  const header = buf.toString("ascii", 0, Math.min(6, buf.length));
  if (header !== "GIF87a" && header !== "GIF89a") return null;
  if (buf.length < 10) return makeInfo("gif", null, null, header === "GIF89a");
  const width = readU16LE(buf, 6);
  const height = readU16LE(buf, 8);
  return makeInfo(
    "gif",
    width > 0 ? width : null,
    height > 0 ? height : null,
    header === "GIF89a",
  );
}

function inspectBmp(buf: Buffer): ImageInfo | null {
  if (buf.length < 26 || buf.toString("ascii", 0, 2) !== "BM") return null;
  // BITMAPINFOHEADER (and later variants): DIB size at 14, width i32 at 18,
  // height i32 at 22 (negative height = top-down).
  const widthSigned = buf.readInt32LE(18);
  const heightSigned = buf.readInt32LE(22);
  const width = widthSigned > 0 ? widthSigned : null;
  const height = heightSigned !== 0 ? Math.abs(heightSigned) : null;
  return makeInfo("bmp", width, height);
}

function inspectIco(buf: Buffer): ImageInfo | null {
  // ICONDIR: reserved(2, =0) type(2, =1 for icon) count(2).
  if (buf.length < 6) return null;
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null;
  const count = buf.readUInt16LE(4);
  if (count === 0) return makeInfo("ico", null, null);
  // ICONDIRENTRY[] starts at offset 6; each entry is 16 bytes. The browser
  // and image tools select the largest frame, so report the biggest declared
  // size (a dimension byte of 0 means 256).
  let width = 0;
  let height = 0;
  for (let i = 0; i < count; i++) {
    const entry = 6 + i * 16;
    if (entry + 8 > buf.length) break;
    const wByte = buf[entry];
    const hByte = buf[entry + 1];
    const w = wByte === 0 ? 256 : wByte;
    const h = hByte === 0 ? 256 : hByte;
    if (w * h > width * height) {
      width = w;
      height = h;
    }
  }
  return makeInfo("ico", width > 0 ? width : null, height > 0 ? height : null);
}

function inspectWebp(buf: Buffer): ImageInfo | null {
  if (
    buf.length < 12 ||
    buf.toString("ascii", 0, 4) !== "RIFF" ||
    buf.toString("ascii", 8, 12) !== "WEBP"
  ) {
    return null;
  }

  // Walk RIFF chunks inside the available head. Chunk header: FourCC(4) +
  // size u32LE(4); payload follows, padded to an even boundary. Dimension
  // fields live in the first bytes of the VP8* payload, so parse them even
  // when a large chunk (e.g. a lossless image) runs past the head budget.
  let p = 12;
  while (p + 8 <= buf.length) {
    const fourcc = buf.toString("ascii", p, p + 4);
    const chunkSize = buf.readUInt32LE(p + 4);
    const data = p + 8;

    if (fourcc === "VP8 " && data + 10 <= buf.length) {
      // Lossy bitstream: frame tag(3) + start code 9D 01 2A (3), then
      // width/height as 14-bit little-endian values.
      if (
        buf[data + 3] === 0x9d &&
        buf[data + 4] === 0x01 &&
        buf[data + 5] === 0x2a
      ) {
        const width = readU16LE(buf, data + 6) & 0x3fff;
        const height = readU16LE(buf, data + 8) & 0x3fff;
        return makeInfo("webp", width || null, height || null);
      }
      return makeInfo("webp", null, null);
    }

    if (fourcc === "VP8L" && data + 5 <= buf.length && buf[data] === 0x2f) {
      // Lossless: signature 0x2F then 32 packed bits:
      // width-1 in bits 0..13, height-1 in bits 14..27.
      const bits = buf.readUInt32LE(data + 1);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >>> 14) & 0x3fff) + 1;
      return makeInfo("webp", width, height);
    }

    if (fourcc === "VP8X" && data + 10 <= buf.length) {
      // Extended: flags(1) reserved(3) canvasWidthMinusOne u24LE,
      // canvasHeightMinusOne u24LE.
      const width = readU24LE(buf, data + 4) + 1;
      const height = readU24LE(buf, data + 7) + 1;
      return makeInfo("webp", width, height, true);
    }

    if (chunkSize === 0) break;
    const next = data + chunkSize + (chunkSize % 2);
    if (next > buf.length) break; // remaining chunks beyond the head
    p = next;
  }

  return makeInfo("webp", null, null);
}

// --- ISO-BMFF (AVIF) box walking -----------------------------------------

interface Box {
  type: string;
  start: number; // offset of the box's size field
  payload: number; // offset of box payload
  end: number; // exclusive end of the box (clamped to buffer)
}

function readBox(buf: Buffer, start: number): Box | null {
  if (start + 8 > buf.length) return null;
  let size = buf.readUInt32BE(start);
  const type = buf.toString("ascii", start + 4, start + 8);
  let payload = start + 8;
  let end = start + size;
  if (size === 1) {
    if (start + 16 > buf.length) return null;
    const big = Number(buf.readBigUInt64BE(start + 8));
    payload = start + 16;
    end = start + big;
  } else if (size === 0) {
    end = buf.length;
  }
  if (end > buf.length) end = buf.length;
  if (payload > end) return null;
  return { type, start, payload, end };
}

/**
 * Recursively search BMFF containers for an `ispe` (Image Spatial Extent)
 * box: size(4) "ispe"(4) version/flags(4) image_width u32BE image_height u32BE.
 */
const BMFF_FULL_CONTAINERS = new Set(["meta", "iinf", "iloc", "pitm", "iref"]);

function findIspeDimensions(
  buf: Buffer,
  box: Box,
  depth: number,
): { width: number; height: number } | null {
  if (depth > 8) return null;
  // FullBox containers carry a 4-byte version+flags prefix before children.
  let p = box.payload + (BMFF_FULL_CONTAINERS.has(box.type) ? 4 : 0);

  while (p + 8 <= box.end) {
    const child = readBox(buf, p);
    if (!child) break;
    if (child.type === "ispe" && child.payload + 8 <= buf.length) {
      // ispe is itself a FullBox: its payload starts with version/flags.
      const w = readU32BE(buf, child.payload + 4);
      const h = readU32BE(buf, child.payload + 8);
      if (w > 0 && h > 0) return { width: w, height: h };
    }
    const nested = findIspeDimensions(buf, child, depth + 1);
    if (nested) return nested;
    if (child.end <= p) break;
    p = child.end;
  }
  return null;
}

/**
 * Fallback for truncated/oddly-nested heads: locate the `ispe` FourCC and
 * read the dimensions that immediately follow its FullBox prefix.
 */
function findIspeByPattern(buf: Buffer): { width: number; height: number } | null {
  const marker = Buffer.from("ispe", "ascii");
  let from = 0;
  while (from + 16 <= buf.length) {
    const idx = buf.indexOf(marker, from);
    if (idx === -1 || idx + 16 > buf.length) break;
    const w = readU32BE(buf, idx + 8);
    const h = readU32BE(buf, idx + 12);
    if (w > 0 && h > 0 && w <= 100000 && h <= 100000) return { width: w, height: h };
    from = idx + 4;
  }
  return null;
}

function inspectAvif(buf: Buffer): ImageInfo | null {
  // Every ISO-BMFF file begins with an `ftyp` box whose type field is at 4.
  if (buf.length < 16 || buf.toString("ascii", 4, 8) !== "ftyp") return null;
  const ftyp = readBox(buf, 0);
  if (!ftyp || ftyp.type !== "ftyp") return null;

  // Major brand at payload+0; minor version at +4; compatible brands from +8.
  const brands: string[] = [];
  if (ftyp.payload + 4 <= ftyp.end) {
    brands.push(buf.toString("ascii", ftyp.payload, ftyp.payload + 4));
    for (let o = ftyp.payload + 8; o + 4 <= ftyp.end; o += 4) {
      brands.push(buf.toString("ascii", o, o + 4));
    }
  }
  const isAvif = brands.some((b) => b === "avif" || b === "avis");
  if (!isAvif) return null;

  // Prefer the structured walk through the top-level `meta` box; fall back
  // to a direct pattern scan when the head is truncated mid-container.
  let dims: { width: number; height: number } | null = null;
  let p = 0;
  while (p + 8 <= buf.length) {
    const box = readBox(buf, p);
    if (!box) break;
    if (box.type === "meta") {
      dims = findIspeDimensions(buf, box, 0);
      break;
    }
    if (box.end <= p) break;
    p = box.end;
  }
  if (!dims) dims = findIspeByPattern(buf);
  return makeInfo("avif", dims?.width ?? null, dims?.height ?? null);
}

function inspectSvg(buf: Buffer): ImageInfo | null {
  // SVG is text-based, so sniff a bounded prefix as UTF-8 (BOM tolerated).
  const head = buf.subarray(0, Math.min(buf.length, 8192)).toString("utf8");
  const stripped = head.replace(/^﻿/, "").trimStart();
  const svgMatch = stripped.match(/^(?:<\?xml\b[^>]*>\s*)?<svg\b([^>]*)>/i);
  if (!svgMatch) return null;
  const attrs = svgMatch[1] ?? "";

  const parseLength = (name: string): number | null => {
    const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i"))
      ?? attrs.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, "i"));
    if (!m) return null;
    const raw = m[1].trim();
    const num = Number.parseFloat(raw);
    if (!Number.isFinite(num)) return null;
    // Percentage / unit lengths without a viewport cannot yield pixels here.
    if (/[%a-z]/i.test(raw) && !/px$/i.test(raw)) return null;
    return num > 0 ? Math.round(num) : null;
  };

  let width = parseLength("width");
  let height = parseLength("height");

  if ((width === null || height === null)) {
    const vb = attrs.match(/\bviewBox\s*=\s*["']([^"']+)["']/i);
    if (vb) {
      const parts = vb[1].trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
        width ??= Math.round(parts[2]);
        height ??= Math.round(parts[3]);
      }
    }
  }

  return makeInfo("svg", width, height);
}

// --- Public entry point ----------------------------------------------------

/**
 * Identify an image from its content bytes. Returns null when the bytes are
 * not a recognized image (callers then treat the file as non-image binary or
 * text). `size` is the total file size from stat/SFTP attrs; callers pass it
 * through to the response metadata (the parser itself only sees the head).
 */
export function inspectImageBuffer(buf: Buffer): ImageInfo | null {
  if (!buf || buf.length === 0) return null;

  // Magic-byte formats first (all strict, extension-independent).
  const binarySniffers: Array<(b: Buffer) => ImageInfo | null> = [
    inspectPng,
    inspectJpeg,
    inspectGif,
    inspectWebp,
    inspectBmp,
    inspectIco,
    inspectAvif,
  ];
  for (const sniff of binarySniffers) {
    const info = sniff(buf);
    if (info) return info;
  }

  // Text-based SVG last (a text file that happens to start with <svg> IS svg).
  return inspectSvg(buf);
}

/** Human-friendly byte size, used by the UI and probe output. */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unitIndex]}`;
}
