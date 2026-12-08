/*!
 * Copyright 2021 WPPConnect Team
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { PNG } from 'pngjs';

/**
 * Maximum image width. Small payloads keep a compact (near-square) size; once
 * the content no longer fits at this width, the height keeps growing instead,
 * so the image becomes a vertical strip. Unused area is always bounded by one
 * row plus one pixel, instead of up to ~2x the payload for a purely square
 * layout.
 */
export const PNG_MAX_WIDTH = 256;

/**
 * Header occupies the first 3 RGBA pixels (12 bytes):
 *  - 1 byte: payload type/version (currently always 0)
 *  - 8 bytes: payload length, big-endian uint64
 *  - 3 bytes: reserved (always 0)
 * The payload itself is stored 3 bytes per pixel in the RGB channels.
 */
const HEADER_SIZE = 12;

function buildPng(input: Buffer) {
  const length = input.length;
  const totalPixels = Math.ceil((HEADER_SIZE + length) / 3);

  // Compact near-square size for small payloads, capped width for large ones.
  const width = Math.min(
    PNG_MAX_WIDTH,
    Math.max(1, Math.ceil(Math.sqrt(totalPixels)))
  );
  const bytesPerRow = width * 3;
  const height = Math.max(1, Math.ceil((HEADER_SIZE + length) / bytesPerRow));

  const png = new PNG({ width, height });
  const data = png.data;

  // Every pixel is fully opaque. Fill alpha first so padding pixels never
  // end up transparent.
  const pixelCount = width * height;
  for (let p = 0; p < pixelCount; p++) {
    data[p * 4 + 3] = 255;
  }

  // Header: type byte + 8 byte length, spread over the RGB channels of the
  // first three pixels (alpha stays 255).
  const sizeBuf = Buffer.alloc(8);
  sizeBuf.writeBigUInt64BE(BigInt(length));

  data[0] = 0; // type / version
  data[1] = sizeBuf[0];
  data[2] = sizeBuf[1];
  data[4] = sizeBuf[2];
  data[5] = sizeBuf[3];
  data[6] = sizeBuf[4];
  data[8] = sizeBuf[5];
  data[9] = sizeBuf[6];
  data[10] = sizeBuf[7];

  // Payload: 3 bytes per pixel, RGB channels only.
  let i = 0;
  let o = HEADER_SIZE;
  while (i < length) {
    data[o] = input[i];
    data[o + 1] = i + 1 < length ? input[i + 1] : 0;
    data[o + 2] = i + 2 < length ? input[i + 2] : 0;

    i += 3;
    o += 4;
  }

  return png;
}

export function encodeToPng(content: ArrayBufferView | string): Buffer {
  let input: Buffer;
  if (typeof content === 'string') {
    input = Buffer.from(content, 'utf8');
  } else {
    input = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  }

  const png = buildPng(input);

  // pngjs writes only IHDR/IDAT/IEND (no timestamp or other random chunks),
  // so identical input always produces byte-identical output.
  return PNG.sync.write(png);
}

export function decodeFromPng(image: Buffer): Buffer {
  const png = PNG.sync.read(image);
  const data = png.data;

  if (data.length < HEADER_SIZE) {
    throw new Error('Invalid PNG payload: image is smaller than the header');
  }

  const type = data[0];
  if (type !== 0) {
    throw new Error(`Unsupported PNG payload type: ${type}`);
  }

  const sizeBytes = Buffer.from([
    data[1],
    data[2],
    data[4],
    data[5],
    data[6],
    data[8],
    data[9],
    data[10],
  ]);
  const length = Number(sizeBytes.readBigUInt64BE(0));

  const capacity = png.width * png.height * 3 - HEADER_SIZE;
  if (length > capacity) {
    throw new Error(
      `Invalid PNG payload: declared length ${length} exceeds capacity ${capacity}`
    );
  }

  const output = Buffer.allocUnsafe(length);
  let i = 0;
  let o = HEADER_SIZE;
  while (i < length) {
    const chunk = Math.min(3, length - i);
    data.copy(output, i, o, o + chunk);
    i += chunk;
    o += 4;
  }

  return output;
}
