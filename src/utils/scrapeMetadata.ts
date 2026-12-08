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

import got, { TimeoutError } from 'got';
import getMetaData from 'metadata-scraper';

import { FETCH_TIMEOUT_MS, USER_AGENT } from '../config';
import { HttpException } from '../exceptions/HttpException';

export interface ScrapedMetadata {
  title?: string;
  description?: string;
  icon?: string;
  image?: string;
  type?: string;
  url?: string;
  contentType?: string;
}

/**
 * Fetches the page HTML with a single bounded attempt (no automatic retries,
 * so the upstream is contacted exactly once per coalesced request) and parses
 * the metadata offline.
 *
 * Failures are normalized to HttpException so every caller — including all
 * requests waiting on a shared in-flight promise — receives an explicit,
 * uniform failure instead of hanging or getting an error rendered as an image.
 */
export async function scrapeMetadata(
  url: string,
  acceptLanguage: string
): Promise<ScrapedMetadata> {
  let html: string;
  let contentType = 'text/html';

  try {
    const response = await got(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': acceptLanguage,
      },
      timeout: { request: FETCH_TIMEOUT_MS },
      retry: { limit: 0 },
      followRedirect: true,
      maxRedirects: 10,
      // Keep large pages from exhausting memory; still generous.
      http2: false,
    });

    html = response.body;
    contentType = response.headers['content-type'] || contentType;
  } catch (error: any) {
    if (error instanceof TimeoutError || error?.name === 'TimeoutError') {
      throw new HttpException(
        504,
        `Upstream timeout while fetching preview: ${error.message}`
      );
    }

    const statusCode = Number(error?.response?.statusCode || 0);
    if (statusCode > 0) {
      throw new HttpException(
        statusCode >= 500 ? 502 : statusCode,
        `Upstream responded with ${statusCode} for "${url}"`
      );
    }

    throw new HttpException(
      502,
      `Failed to fetch preview: ${error?.message || 'unknown error'}`
    );
  }

  try {
    const metadata = (await getMetaData({
      url,
      lang: acceptLanguage,
      ua: USER_AGENT,
      html,
    })) as ScrapedMetadata;

    return { ...metadata, contentType };
  } catch (error: any) {
    throw new HttpException(
      502,
      `Failed to parse preview metadata: ${error?.message || 'unknown error'}`
    );
  }
}
