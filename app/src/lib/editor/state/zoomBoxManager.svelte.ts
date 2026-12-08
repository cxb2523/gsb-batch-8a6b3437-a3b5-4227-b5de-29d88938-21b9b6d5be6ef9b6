import { contentManager } from "#lib/state/contentManager.svelte.ts";
import type { Point } from "#lib/tauri/bindings.ts";
import {
  clampZoomBox,
  defaultZoomBox,
  newlineZoomBox,
  shouldAutoAdvance,
  stepZoomBoxLeft,
  stepZoomBoxRight,
  type ZoomBoxRect,
} from "../zoomBox";

class ZoomBoxManager {
  public open = $state(false);
  public autoAdvance = $state(true);
  public box = $state<ZoomBoxRect>({ x: 80, y: 120, width: 500, height: 170 });
  public leftMargin = $state(80);
  #pageId = "";

  public toggle() {
    if (this.open) {
      this.open = false;
      return;
    }
    const page = contentManager.page;
    this.#pageId = page.id;
    const b = defaultZoomBox(page);
    this.box = b;
    this.leftMargin = b.x;
    this.open = true;
  }

  public close() {
    this.open = false;
  }

  /** Keeps the box valid when switching pages or resizing a page. */
  public syncPage() {
    if (!this.open) return;
    const page = contentManager.page;
    if (page.id !== this.#pageId) {
      this.#pageId = page.id;
      const b = defaultZoomBox(page);
      this.box = b;
      this.leftMargin = b.x;
    } else {
      const clamped = clampZoomBox(this.box, page);
      if (
        clamped.x !== this.box.x ||
        clamped.y !== this.box.y ||
        clamped.width !== this.box.width ||
        clamped.height !== this.box.height
      ) {
        this.box = clamped;
      }
    }
  }

  public moveTo(x: number, y: number, updateMargin = true) {
    const next = clampZoomBox({ ...this.box, x, y }, contentManager.page);
    this.box = next;
    if (updateMargin) this.leftMargin = next.x;
  }

  public stepLeft() {
    this.box = stepZoomBoxLeft(this.box, contentManager.page);
  }

  public stepRight() {
    this.box = stepZoomBoxRight(this.box, contentManager.page, this.leftMargin);
  }

  public newline() {
    this.box = newlineZoomBox(this.box, contentManager.page, this.leftMargin);
  }

  public maybeAdvance(points: readonly Point[]) {
    if (!this.open || !this.autoAdvance) return;
    if (shouldAutoAdvance(this.box, points)) {
      this.stepRight();
    }
  }
}

export const zoomBoxManager = new ZoomBoxManager();
