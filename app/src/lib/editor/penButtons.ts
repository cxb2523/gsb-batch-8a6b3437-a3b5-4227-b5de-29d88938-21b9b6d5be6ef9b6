import type { Tool } from "./tools/registry";

/*
 * What the physical buttons of a stylus do. The pen *tip* never changes the
 * tool: it always uses whatever is selected in the toolbar (pen, marker,
 * text, ...). Mapping the tip to "pen" made choosing the highlighter
 * pointless, since the next stroke switched straight back.
 *
 * - Eraser end: erases for as long as it touches ("hold"); the selected
 *   tool is untouched, so lifting the pen returns to it.
 * - Barrel button, by the `barrel_button` setting:
 *   - "lasso" (default): switches to the lasso ("sticky", because a
 *     selection is then dragged with the tip). The previous tool comes back
 *     once nothing is selected any more.
 *   - "eraser" / "highlighter": that tool only while the button is held
 *     ("hold"), like the eraser end; lifting the pen returns to the tool.
 */

export type BarrelAction = "lasso" | "eraser" | "highlighter";

export const BUTTON_PRIMARY = 1;
export const BUTTON_SECONDARY = 2; // barrel button
export const BUTTON_AUXILIARY = 4; // second barrel button on some pens
export const BUTTON_ERASER = 32; // eraser end

export type PenOverride = { tool: Tool; mode: "hold" | "sticky" };

export function penOverride(
  buttons: number,
  current: Tool,
  { disabled = false, barrel = "lasso" }: { disabled?: boolean; barrel?: BarrelAction } = {},
): PenOverride | undefined {
  if (disabled) return undefined;
  if (buttons & BUTTON_ERASER) return { tool: "eraser", mode: "hold" };
  if (buttons & (BUTTON_SECONDARY | BUTTON_AUXILIARY) && current !== barrel)
    return { tool: barrel, mode: barrel === "lasso" ? "sticky" : "hold" };
  return undefined;
}

/**
 * Target tool for the pen/highlighter double-press toggle: swaps between pen
 * and highlighter, and defaults to pen when coming from any other tool.
 */
export function nextPenHighlighterTool(current: Tool): "pen" | "highlighter" {
  return current === "pen" ? "highlighter" : "pen";
}

/** Max gap between two barrel-button presses/taps to count as a double-press. */
export const DOUBLE_PRESS_MS = 400;
/** Max duration of a single barrel-held tap (longer counts as a press/hold). */
export const BARREL_TAP_MAX_MS = 300;
/** Max pointer movement (CSS px) during a single barrel-held tap. */
export const BARREL_TAP_MAX_MOVE = 12;
/** Max distance (CSS px) between the two taps of a barrel-held double-tap. */
export const BARREL_TAP_MAX_DIST = 28;

/**
 * Detects a stylus barrel-button double-press in either of two ways:
 * 1. Hover double-press: two rising edges of `BUTTON_SECONDARY | BUTTON_AUXILIARY`
 *    while hovering (Wacom EMR / Linux).
 * 2. Barrel-held double-tap: holding the barrel button and tapping the screen
 *    twice quickly without dragging (Windows MPP / AES, which only report the
 *    barrel bit when the tip touches).
 */
export class BarrelDoublePressDetector {
  #wasPressed = false;
  #lastRise = -Infinity;
  #pendingTap: { x: number; y: number; start: number } | null = null;
  #lastTap: { x: number; y: number; time: number } | null = null;

  /** Hover-only rising-edge check (`pointermove` / `pointerup`). */
  public feed(buttons: number, timeStamp: number): boolean {
    const tipDown = (buttons & BUTTON_PRIMARY) !== 0;
    const pressed = (buttons & (BUTTON_SECONDARY | BUTTON_AUXILIARY)) !== 0;

    if (tipDown) {
      this.#wasPressed = pressed;
      this.#lastRise = -Infinity;
      return false;
    }

    const rose = pressed && !this.#wasPressed;
    this.#wasPressed = pressed;
    if (!rose) return false;

    if (timeStamp - this.#lastRise <= DOUBLE_PRESS_MS) {
      this.#lastRise = -Infinity;
      return true;
    }
    this.#lastRise = timeStamp;
    return false;
  }

  /**
   * Call on pen `pointerdown`. Returns `true` when the barrel button is held
   * and this completes a quick double-tap (caller should skip starting ink).
   */
  public onTipDown(buttons: number, x: number, y: number, timeStamp: number): boolean {
    const barrel = (buttons & (BUTTON_SECONDARY | BUTTON_AUXILIARY)) !== 0;
    this.#lastRise = -Infinity;
    this.#wasPressed = barrel;
    if (!barrel) {
      this.#pendingTap = null;
      this.#lastTap = null;
      return false;
    }
    if (
      this.#lastTap &&
      timeStamp - this.#lastTap.time <= DOUBLE_PRESS_MS &&
      Math.hypot(x - this.#lastTap.x, y - this.#lastTap.y) <= BARREL_TAP_MAX_DIST
    ) {
      this.#pendingTap = null;
      this.#lastTap = null;
      return true;
    }
    this.#pendingTap = { x, y, start: timeStamp };
    return false;
  }

  /** Call on pen `pointermove` while tip is down to cancel tap detection on drags. */
  public onTipMove(x: number, y: number) {
    if (!this.#pendingTap) return;
    if (Math.hypot(x - this.#pendingTap.x, y - this.#pendingTap.y) > BARREL_TAP_MAX_MOVE) {
      this.#pendingTap = null;
    }
  }

  /** Call on pen `pointerup` to record a completed barrel-held tap. */
  public onTipUp(timeStamp: number) {
    const tap = this.#pendingTap;
    this.#pendingTap = null;
    if (tap && timeStamp - tap.start <= BARREL_TAP_MAX_MS) {
      this.#lastTap = { x: tap.x, y: tap.y, time: timeStamp };
    }
  }

  /** Clears button-held state on `pointerleave` without wiping a recent press/tap. */
  public onLeave() {
    this.#wasPressed = false;
    this.#pendingTap = null;
  }

  public reset() {
    this.#wasPressed = false;
    this.#lastRise = -Infinity;
    this.#pendingTap = null;
    this.#lastTap = null;
  }
}
