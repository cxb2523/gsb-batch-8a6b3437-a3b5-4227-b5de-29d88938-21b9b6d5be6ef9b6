import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getImage, imageCacheStats, pruneImages, pruneSession } from "./images";

/*
 * The decoded-image cache must stay bounded no matter how many large images a
 * session inserts, and must release images once their note/page no longer
 * references them. The node test environment has no `Image`, so a stub stands
 * in whose size the tests control.
 */

class StubImage {
  src = "";
  crossOrigin: string | null = null;
  onload: null | (() => void) = null;
  onerror: null | (() => void) = null;
  naturalWidth = 0;
  naturalHeight = 0;
  width = 0;
  height = 0;
  complete = false;
  constructor(public w = 0, public h = 0) {
    this.naturalWidth = w;
    this.naturalHeight = h;
    this.width = w;
    this.height = h;
  }
  async decode() {
    this.complete = true;
  }
}

describe("decoded image cache bounds", () => {
  beforeEach(() => {
    vi.stubGlobal("Image", StubImage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    // Empty the module-private cache between cases.
    pruneImages(new Set());
    pruneSession("");
  });

  it("keeps only the most recently used entries under the entry limit", () => {
    const urls = Array.from({ length: 60 }, (_, i) => `http://rnasset.localhost/sess/a${i}`);
    for (const u of urls) getImage(u);
    expect(imageCacheStats().entries).toBeLessThanOrEqual(48);
  });

  it("evicts by decoded bytes so a run of large images stays under the cap", () => {
    // Each image is 4000x4000 = 64 MB decoded; the 256 MB cap holds few of
    // them even though the entry limit (48) would allow more. The stub
    // reports its size on construction, the way a completed load does.
    class BigImage extends StubImage {
      constructor() {
        super(4000, 4000);
        this.complete = true;
      }
    }
    vi.stubGlobal("Image", BigImage);
    const urls = Array.from({ length: 20 }, (_, i) => `http://rnasset.localhost/big/b${i}`);
    for (const u of urls) getImage(u);
    const stats = imageCacheStats();
    expect(stats.entries).toBeLessThan(48);
    const cap = 256 * 1024 * 1024;
    expect(stats.bytes).toBeLessThanOrEqual(cap + 4000 * 4000 * 4);
  });

  it("releases images of a closed asset session", () => {
    getImage("http://rnasset.localhost/session-one/keep1");
    getImage("http://rnasset.localhost/session-two/go2");
    const before = imageCacheStats().entries;
    pruneSession("session-two");
    expect(imageCacheStats().entries).toBe(before - 1);
  });

  it("drops only URLs the live set no longer contains", () => {
    const live = new Set(["http://rnasset.localhost/live/used"]);
    getImage("http://rnasset.localhost/live/used");
    getImage("http://rnasset.localhost/live/gone");
    pruneImages(live);
    expect(imageCacheStats().entries).toBe(1);
  });

  it("leaves standalone data URLs to the LRU rather than pruning them", () => {
    getImage("data:image/png;base64,AAAA");
    pruneImages(new Set());
    expect(imageCacheStats().entries).toBe(1);
  });
});
