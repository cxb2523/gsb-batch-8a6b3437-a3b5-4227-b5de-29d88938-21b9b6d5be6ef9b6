/**
 * Self-check for the content-based image inspector.
 *
 * Run:  npm run check:image
 *   or:  npx tsx server/lib/image-inspect.check.ts [fixtureDir]
 *
 * The synthetic buffers below exercise every supported magic/header parser
 * without external image libraries. When a fixture directory is passed as the
 * first argument, every file in it is inspected and a one-line verdict is
 * printed (useful together with a ground-truth manifest).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import {
  inspectImageBuffer,
  containsNulByte,
  IMAGE_CHUNK_BUDGET,
  IMAGE_META_HEAD_BUDGET,
} from "./image-inspect.js";

function u32be(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0, 0);
  return b;
}
function u16be(n: number): Buffer {
  const b = Buffer.alloc(2);
  b.writeUInt16BE(n, 0);
  return b;
}
function u16le(n: number): Buffer {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n, 0);
  return b;
}

const cases: Array<{ name: string; buf: Buffer; kind: string; w: number | null; h: number | null }> = [];

// PNG: signature + IHDR with 1920x1080.
{
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = Buffer.concat([u32be(1920), u32be(1080), Buffer.from([8, 6, 0, 0, 0])]);
  const buf = Buffer.concat([sig, u32be(13), Buffer.from("IHDR", "ascii"), ihdrData, Buffer.alloc(4)]);
  cases.push({ name: "png", buf, kind: "png", w: 1920, h: 1080 });
}

// JPEG: SOI + APP0 length segment + SOF0 with 1920x1080 at known offsets.
{
  const buf = Buffer.alloc(64);
  buf[0] = 0xff; buf[1] = 0xd8;
  buf[2] = 0xff; buf[3] = 0xe0;
  buf.writeUInt16BE(16, 4); // APP0 segment length (covers offset 4..19)
  buf[20] = 0xff; buf[21] = 0xc0; // SOF0
  buf.writeUInt16BE(17, 22); // segment length
  buf[24] = 8; // precision
  buf.writeUInt16BE(1080, 25); // height
  buf.writeUInt16BE(1920, 27); // width
  cases.push({ name: "jpeg", buf, kind: "jpeg", w: 1920, h: 1080 });
}

// GIF89a logical screen 320x240.
{
  const buf = Buffer.concat([Buffer.from("GIF89a", "ascii"), u16le(320), u16le(240), Buffer.alloc(4)]);
  cases.push({ name: "gif", buf, kind: "gif", w: 320, h: 240 });
}

// BMP BITMAPINFOHEADER 800x600.
{
  const buf = Buffer.alloc(54);
  buf.write("BM", 0, "ascii");
  buf.writeUInt32LE(54, 2);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(800, 18);
  buf.writeInt32LE(600, 22);
  cases.push({ name: "bmp", buf, kind: "bmp", w: 800, h: 600 });
}

// ICO with a 256x256 entry (byte 0) and a 32x32 entry; report largest.
{
  const buf = Buffer.alloc(6 + 2 * 16);
  buf.writeUInt16LE(0, 0); // reserved
  buf.writeUInt16LE(1, 2); // type icon
  buf.writeUInt16LE(2, 4); // count
  buf[6] = 0; buf[7] = 0; // entry0: 0 => 256
  const e1 = 6 + 16;
  buf[e1] = 32; buf[e1 + 1] = 32;
  cases.push({ name: "ico-largest", buf, kind: "ico", w: 256, h: 256 });
}

// WebP lossy VP8 bitstream with 640x480.
{
  const payload = Buffer.alloc(18);
  payload[3] = 0x9d; payload[4] = 0x01; payload[5] = 0x2a; // start code
  payload.writeUInt16LE(640, 6);
  payload.writeUInt16LE(480, 8);
  const buf = Buffer.concat([
    Buffer.from("RIFF", "ascii"), u32le(30), Buffer.from("WEBP", "ascii"),
    Buffer.from("VP8 ", "ascii"), u32le(payload.length), payload,
  ]);
  cases.push({ name: "webp-vp8", buf, kind: "webp", w: 640, h: 480 });
}

// WebP lossless VP8L packed dimensions 400x300.
{
  const payload = Buffer.alloc(5);
  payload[0] = 0x2f;
  const bits = (399 & 0x3fff) | ((299 & 0x3fff) << 14);
  payload.writeUInt32LE(bits >>> 0, 1);
  const buf = Buffer.concat([
    Buffer.from("RIFF", "ascii"), u32le(25), Buffer.from("WEBP", "ascii"),
    Buffer.from("VP8L", "ascii"), u32le(payload.length), payload,
  ]);
  cases.push({ name: "webp-vp8l", buf, kind: "webp", w: 400, h: 300 });
}

// AVIF ftyp(avif) followed by an ispe box (pattern fallback path) 512x512.
{
  const ftyp = Buffer.concat([u32be(16), Buffer.from("ftyp", "ascii"), Buffer.from("avif", "ascii"), u32be(0)]);
  const ispe = Buffer.concat([u32be(20), Buffer.from("ispe", "ascii"), Buffer.alloc(4), u32be(512), u32be(512)]);
  cases.push({ name: "avif", buf: Buffer.concat([ftyp, ispe]), kind: "avif", w: 512, h: 512 });
}

// SVG text with explicit width/height.
{
  const svg = `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="720" height="400" viewBox="0 0 720 400"></svg>`;
  cases.push({ name: "svg", buf: Buffer.from(svg, "utf8"), kind: "svg", w: 720, h: 400 });
}

function u32le(n: number): Buffer {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0, 0);
  return b;
}

for (const c of cases) {
  const info = inspectImageBuffer(c.buf);
  assert.ok(info, `${c.name}: expected detection`);
  assert.equal(info!.kind, c.kind, `${c.name}: kind`);
  assert.equal(info!.width, c.w, `${c.name}: width`);
  assert.equal(info!.height, c.h, `${c.name}: height`);
  console.log(`ok   ${c.name.padEnd(12)} ${info!.format} ${info!.width}x${info!.height} mime=${info!.mime}`);
}

// Negative cases: arbitrary binary and plain text are not images.
assert.equal(inspectImageBuffer(Buffer.from([0x00, 0x01, 0x02, 0xff, 0xd8].slice(0, 4))), null, "random bytes");
assert.equal(inspectImageBuffer(Buffer.from("hello world\nthis is text", "utf8")), null, "plain text");
assert.equal(inspectImageBuffer(Buffer.alloc(0)), null, "empty");
assert.equal(containsNulByte(Buffer.from([0x41, 0x00, 0x42])), true, "nul detection");
assert.equal(containsNulByte(Buffer.from("abc")), false, "no nul");
assert.ok(IMAGE_CHUNK_BUDGET >= 512 * 1024, "chunk budget above text cap");
assert.ok(IMAGE_META_HEAD_BUDGET >= 8192, "head budget sane");
console.log("ok   negative cases + budget constants");

// Optional: scan a real fixture directory (recursive, one level is enough for
// the probe-project layout but walk recursively for robustness).
const fixtureDir = process.argv[2];
if (fixtureDir) {
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
      const fp = join(dir, name);
      if (statSync(fp).isDirectory()) out.push(...walk(fp));
      else out.push(fp);
    }
    return out;
  };
  let images = 0;
  for (const fp of walk(fixtureDir)) {
    const head = readFileSync(fp).subarray(0, IMAGE_META_HEAD_BUDGET);
    const info = inspectImageBuffer(head);
    if (info) {
      images += 1;
      console.log(`fixture ${fp.replace(fixtureDir, "")}: ${info.format} ${info.width}x${info.height}`);
    }
  }
  console.log(`fixture scan: ${images} images recognized under ${fixtureDir}`);
}

console.log("image-inspect.check: ok");
