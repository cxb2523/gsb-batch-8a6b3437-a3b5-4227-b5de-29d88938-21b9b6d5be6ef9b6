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

import { Response } from 'express';
import { decode } from 'html-entities';
import fetch from 'node-fetch';
import {
  Controller,
  Get,
  HeaderParam,
  QueryParam,
  Res,
} from 'routing-controllers';

import { ENABLE_DEBUG_ENDPOINTS, USER_AGENT } from '../config';
import { HttpException } from '../exceptions/HttpException';
import { cache, getOrFetch } from '../utils/cache';
import { decodeFromPng, encodeToPng } from '../utils/encodeToPng';
import { scrapeMetadata } from '../utils/scrapeMetadata';

interface LinkPreviewData {
  url: string;
  originalUrl: string;
  title: string;
  description?: string;
  mediaType: string;
  contentType?: string;
  image?: string;
  icon?: string;
}

@Controller('/v1/link-preview')
export class LinkPreviewController {
  protected async fetchLinkPreviewData(
    url: string,
    acceptLanguage?: string
  ): Promise<LinkPreviewData> {
    if (!url) {
      throw new HttpException(400, 'Query parameter "url" is required');
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new HttpException(400, `Invalid URL: "${url}"`);
    }

    if (!/^https?:$/.test(parsedUrl.protocol)) {
      throw new HttpException(
        400,
        `Unsupported URL protocol: "${parsedUrl.protocol}"`
      );
    }

    const language = acceptLanguage || 'en-US,en';

    const key = `${url} - ${language}`;

    // Concurrent callers for the same key share one upstream fetch. Failures
    // reject every waiter and are never written into the cache.
    return getOrFetch<LinkPreviewData>(key, async () => {
      const preview = await scrapeMetadata(url, language);

      if (!preview || !preview.title) {
        throw new HttpException(404, `Preview link not found for "${url}"`);
      }

      const title = preview.title ? decode(preview.title) : preview.title;
      const description = preview.description
        ? decode(preview.description)
        : preview.description;

      return {
        url: preview.url || url,
        originalUrl: url,
        title,
        description,
        mediaType: preview.type || 'website',
        contentType: preview.contentType || 'text/html',
        image: preview.image || preview.icon,
        icon: preview.icon,
      };
    });
  }

  @Get('/fetch-data.json')
  async fetchJson(
    @QueryParam('url') url: string,
    @HeaderParam('Accept-Language') acceptLanguage?: string
  ) {
    const preview = await this.fetchLinkPreviewData(url, acceptLanguage);

    return {
      status: 200,
      ...preview,
    };
  }

  @Get('/fetch-data.png')
  async fetchPng(
    @QueryParam('url') url: string,
    @Res() response: Response,
    @HeaderParam('Accept-Language') acceptLanguage?: string
  ) {
    // Any failure throws before the response is touched, so the error
    // middleware answers with a non-200 status and a JSON error body instead
    // of an image carrying error content.
    const preview = await this.fetchLinkPreviewData(url, acceptLanguage);

    const buffer = encodeToPng(JSON.stringify({ status: 200, ...preview }));

    response.setHeader('Content-Type', 'image/png');
    response.setHeader('Content-Length', buffer.length);

    return response.send(buffer);
  }

  @Get('/debug/roundtrip')
  async debugRoundtrip(
    @QueryParam('url') url: string,
    @HeaderParam('Accept-Language') acceptLanguage?: string
  ) {
    if (ENABLE_DEBUG_ENDPOINTS !== 'true') {
      throw new HttpException(404, 'Not found');
    }

    const preview = await this.fetchLinkPreviewData(url, acceptLanguage);
    const json = JSON.stringify({ status: 200, ...preview });
    const png = encodeToPng(json);
    const decoded = decodeFromPng(png).toString('utf8');

    return {
      status: 200,
      jsonLength: Buffer.byteLength(json, 'utf8'),
      pngBytes: png.length,
      decoded,
      roundtripExact: decoded === json,
    };
  }

  @Get('/debug/cache')
  debugCache() {
    if (ENABLE_DEBUG_ENDPOINTS !== 'true') {
      throw new HttpException(404, 'Not found');
    }

    return {
      status: 200,
      itemCount: cache.size,
      calculatedSize: cache.calculatedSize,
      maxItems: cache.max,
      maxSize: cache.maxSize,
      ttlMs: cache.ttl,
    };
  }

  @Get('/debug/memory')
  debugMemory() {
    if (ENABLE_DEBUG_ENDPOINTS !== 'true') {
      throw new HttpException(404, 'Not found');
    }

    if (global.gc) {
      global.gc();
    }

    const usage = process.memoryUsage();

    return {
      status: 200,
      rss: usage.rss,
      heapUsed: usage.heapUsed,
      heapTotal: usage.heapTotal,
      external: usage.external,
      arrayBuffers: usage.arrayBuffers,
      gcAvailable: Boolean(global.gc),
    };
  }

  @Get('/download-image')
  async downloadImage(
    @QueryParam('url') url: string,
    @Res() response: Response
  ) {
    const data = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
      },
    });

    if (!data.ok) {
      throw new HttpException(404, `image not found for "${url}"`);
    }

    const mimeType =
      data.headers.get('content-type') || 'application/octet-stream';

    if (!/^image\//.test(mimeType)) {
      throw new HttpException(
        400,
        `The content of "${url}" is not an image, current mime type: "${mimeType}"`
      );
    }

    const headers: { [key: string]: string } = {};
    if (data.headers.has('Content-Type')) {
      headers['Content-Type'] = data.headers.get('Content-Type')!;
    }
    if (data.headers.has('Content-Length')) {
      headers['Content-Length'] = data.headers.get('Content-Length')!;
    }

    response.writeHead(200, headers);

    return data.body?.pipe(response);
  }
}
