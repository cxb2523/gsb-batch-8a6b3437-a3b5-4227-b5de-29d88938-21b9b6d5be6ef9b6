import { describe, expect, test } from "vitest";
import { placeTooltip, splitShortcut } from "./tooltip";

describe("splitShortcut", () => {
  test("extracts trailing keyboard shortcuts", () => {
    expect(splitShortcut("Save (Ctrl+S)")).toEqual({ label: "Save", shortcut: "Ctrl+S" });
    expect(splitShortcut("Show toolbars (Ctrl+Shift+H)")).toEqual({
      label: "Show toolbars",
      shortcut: "Ctrl+Shift+H",
    });
    expect(splitShortcut("Close (Esc)")).toEqual({ label: "Close", shortcut: "Esc" });
    expect(splitShortcut("Present (F5)")).toEqual({ label: "Present", shortcut: "F5" });
  });

  test("leaves prose parentheticals alone", () => {
    expect(splitShortcut("Clear the list (the notebooks stay)")).toEqual({
      label: "Clear the list (the notebooks stay)",
    });
    expect(splitShortcut("Plain label")).toEqual({ label: "Plain label" });
  });
});

describe("placeTooltip", () => {
  const vp = { width: 800, height: 600 };

  test("prefers below the anchor and centres horizontally", () => {
    const pos = placeTooltip(
      { left: 380, top: 20, right: 420, bottom: 60, width: 40, height: 40 },
      { width: 100, height: 28 },
      vp,
    );
    expect(pos).toEqual({ x: 350, y: 68, side: "bottom" });
  });

  test("flips above when near the bottom edge", () => {
    const pos = placeTooltip(
      { left: 380, top: 550, right: 420, bottom: 590, width: 40, height: 40 },
      { width: 100, height: 28 },
      vp,
    );
    expect(pos).toEqual({ x: 350, y: 514, side: "top" });
  });

  test("clamps horizontally inside viewport margins", () => {
    const left = placeTooltip(
      { left: 2, top: 10, right: 22, bottom: 40, width: 20, height: 30 },
      { width: 120, height: 28 },
      vp,
    );
    expect(left.x).toBe(8);

    const right = placeTooltip(
      { left: 770, top: 10, right: 798, bottom: 40, width: 28, height: 30 },
      { width: 120, height: 28 },
      vp,
    );
    expect(right.x).toBe(800 - 120 - 8);
  });
});
