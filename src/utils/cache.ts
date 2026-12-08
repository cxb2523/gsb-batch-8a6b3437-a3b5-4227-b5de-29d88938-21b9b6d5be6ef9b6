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

import LRUCache from 'lru-cache';

import { CACHE_MAX_ITEMS, CACHE_MAX_SIZE, CACHE_TTL } from '../config';

export const cache = new LRUCache<string, string | object | Buffer>({
  max: CACHE_MAX_ITEMS,
  maxSize: CACHE_MAX_SIZE,
  ttl: CACHE_TTL,
  sizeCalculation: (value) => {
    if (Buffer.isBuffer(value) || typeof value === 'string') {
      return value.length;
    }
    return JSON.stringify(value).length;
  },
  allowStale: false,
  updateAgeOnGet: false,
});

/**
 * Promises for upstream fetches that are currently in flight. Concurrent
 * requests for the same cache key share a single promise, so the upstream is
 * contacted at most once per key.
 *
 * Rejected promises are removed (and never written into the LRU cache), so a
 * later retry performs a fresh fetch.
 */
const inFlight = new Map<string, Promise<unknown>>();

/**
 * Returns the cached value for `key` or runs `producer` once. All concurrent
 * callers for the same key wait on the same producer promise.
 *
 * On success the value is cached (subject to the LRU/TTL policy). On failure
 * nothing is cached and every waiting caller receives the same rejection.
 */
export function getOrFetch<T>(
  key: string,
  producer: () => Promise<T>
): Promise<T> {
  const cached = cache.get(key);
  if (cached !== undefined) {
    return Promise.resolve(cached as T);
  }

  const pending = inFlight.get(key);
  if (pending) {
    return pending as Promise<T>;
  }

  const promise = (async () => {
    try {
      const value = await producer();
      cache.set(key, value as unknown as string | object | Buffer);
      return value;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, promise);

  return promise;
}
