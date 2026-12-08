import { describe, expect, test } from "vitest";
import {
  BarrelDoublePressDetector,
  BUTTON_AUXILIARY,
  BUTTON_ERASER,
  BUTTON_PRIMARY,
  BUTTON_SECONDARY,
  DOUBLE_PRESS_MS,
  nextPenHighlighterTool,
  penOverride,
} from "./penButtons";

describe("penOverride", () => {
  test("the tip keeps the selected tool", () => {
    expect(penOverride(BUTTON_PRIMARY, "highlighter")).toBeUndefined();
    expect(penOverride(BUTTON_PRIMARY, "text")).toBeUndefined();
  });

  test("the eraser end erases only while held", () => {
    expect(penOverride(BUTTON_ERASER, "highlighter")).toEqual({ tool: "eraser", mode: "hold" });
  });

  test("the barrel button switches to the lasso", () => {
    expect(penOverride(BUTTON_PRIMARY | BUTTON_SECONDARY, "pen")).toEqual({ tool: "lasso", mode: "sticky" });
    expect(penOverride(BUTTON_SECONDARY, "lasso")).toBeUndefined();
  });

  test("the barrel button can instead erase or highlight while held", () => {
    expect(penOverride(BUTTON_SECONDARY, "pen", { barrel: "eraser" })).toEqual({ tool: "eraser", mode: "hold" });
    expect(penOverride(BUTTON_SECONDARY, "pen", { barrel: "highlighter" })).toEqual({
      tool: "highlighter",
      mode: "hold",
    });
    // Already that tool: nothing to switch.
    expect(penOverride(BUTTON_SECONDARY, "highlighter", { barrel: "highlighter" })).toBeUndefined();
    // The eraser end still erases, whatever the barrel button does.
    expect(penOverride(BUTTON_ERASER, "pen", { barrel: "highlighter" })).toEqual({ tool: "eraser", mode: "hold" });
  });

  test("the setting turns all of it off", () => {
    expect(penOverride(BUTTON_ERASER, "pen", { disabled: true })).toBeUndefined();
  });
});

describe("BarrelDoublePressDetector", () => {
  test("fires once on two rising edges within DOUBLE_PRESS_MS and not on a third", () => {
    const d = new BarrelDoublePressDetector();
    expect(d.feed(BUTTON_SECONDARY, 100)).toBe(false);
    expect(d.feed(BUTTON_SECONDARY, 120)).toBe(false); // held, not a new press
    expect(d.feed(0, 150)).toBe(false);
    expect(d.feed(BUTTON_SECONDARY, 250)).toBe(true);
    expect(d.feed(0, 280)).toBe(false);
    expect(d.feed(BUTTON_SECONDARY, 340)).toBe(false); // 3rd press starts a new pair
  });

  test("ignores presses further apart than DOUBLE_PRESS_MS", () => {
    const d = new BarrelDoublePressDetector();
    expect(d.feed(BUTTON_AUXILIARY, 100)).toBe(false);
    expect(d.feed(0, 150)).toBe(false);
    expect(d.feed(BUTTON_AUXILIARY, 100 + DOUBLE_PRESS_MS + 1)).toBe(false);
  });

  test("resets when the pen tip touches down between presses", () => {
    const d = new BarrelDoublePressDetector();
    expect(d.feed(BUTTON_SECONDARY, 100)).toBe(false);
    expect(d.feed(0, 130)).toBe(false);
    expect(d.feed(BUTTON_PRIMARY, 160)).toBe(false);
    expect(d.feed(0, 200)).toBe(false);
    expect(d.feed(BUTTON_SECONDARY, 240)).toBe(false);
  });

  test("preserves hover press timing across a brief pointerleave", () => {
    const d = new BarrelDoublePressDetector();
    expect(d.feed(BUTTON_SECONDARY, 100)).toBe(false);
    d.onLeave();
    expect(d.feed(BUTTON_SECONDARY, 250)).toBe(true);
  });

  test("fires on barrel-held double-tap and ignores drags or distant taps", () => {
    const d = new BarrelDoublePressDetector();
    const held = BUTTON_PRIMARY | BUTTON_SECONDARY;
    // Two quick taps in place -> fires on 2nd down, not on 3rd.
    expect(d.onTipDown(held, 100, 100, 100)).toBe(false);
    d.onTipUp(160);
    expect(d.onTipDown(held, 104, 103, 300)).toBe(true);
    d.onTipUp(340);
    expect(d.onTipDown(held, 104, 103, 420)).toBe(false);

    // Dragged 1st stroke (> 12 px) -> does not count as a tap.
    d.reset();
    expect(d.onTipDown(held, 100, 100, 100)).toBe(false);
    d.onTipMove(130, 100);
    d.onTipUp(160);
    expect(d.onTipDown(held, 130, 100, 250)).toBe(false);

    // Distant 2nd tap (> 28 px) -> does not fire.
    d.reset();
    expect(d.onTipDown(held, 100, 100, 100)).toBe(false);
    d.onTipUp(150);
    expect(d.onTipDown(held, 200, 100, 260)).toBe(false);
  });
});

describe("nextPenHighlighterTool", () => {
  test("swaps between pen and highlighter and defaults to pen from other tools", () => {
    expect(nextPenHighlighterTool("pen")).toBe("highlighter");
    expect(nextPenHighlighterTool("highlighter")).toBe("pen");
    expect(nextPenHighlighterTool("eraser")).toBe("pen");
    expect(nextPenHighlighterTool("lasso")).toBe("pen");
    expect(nextPenHighlighterTool("text")).toBe("pen");
  });
});
