import { describe, expect, test } from "vitest";
import { layoutRichText, layoutText, normalizeRuns, resolveFontFamily, textFont } from "./text";

// Without a DOM, layoutText estimates every character as 0.55 * fontSize.
// With fontSize 10 that is 5.5 units per character.
describe("layoutText", () => {
  test("keeps short text on one line", () => {
    expect(layoutText("hello", 100, 10).lines).toEqual(["hello"]);
  });

  test("wraps on word boundaries without leading spaces", () => {
    // "aaaa bbbb" = 9 chars = 49.5 > 40
    expect(layoutText("aaaa bbbb", 40, 10).lines).toEqual(["aaaa", "bbbb"]);
  });

  test("keeps explicit newlines and empty lines", () => {
    expect(layoutText("a\n\nb", 100, 10).lines).toEqual(["a", "", "b"]);
  });

  test("breaks words wider than the box", () => {
    // 4 chars = 22 units fit in 25; the fifth does not.
    expect(layoutText("abcdefgh", 25, 10).lines).toEqual(["abcd", "efgh"]);
  });

  test("breaks a long word that follows other text", () => {
    expect(layoutText("x abcdefgh", 25, 10).lines).toEqual([
      "x",
      "abcd",
      "efgh",
    ]);
  });

  test("height follows the line count", () => {
    expect(layoutText("a\nb", 100, 10).height).toBeCloseTo(27);
  });
});

describe("rich text & fonts", () => {
  test("resolves preset font families and builds canvas font strings", () => {
    expect(resolveFontFamily("serif")).toContain("serif");
    expect(resolveFontFamily("mono")).toContain("monospace");
    expect(textFont(16, { bold: true, italic: true, fontFamily: "mono" })).toMatch(
      /^italic 700 16px .*monospace$/,
    );
  });

  test("normalizeRuns merges adjacent identical runs and drops plain-only overrides", () => {
    const plain = normalizeRuns(
      [
        { text: "hello ", bold: false, italic: false, underline: false, strikethrough: false, color: "#000" },
        { text: "world", bold: false, italic: false, underline: false, strikethrough: false, font_size: 16 },
      ],
      { color: "#000", fontSize: 16, fontFamily: "sans" },
    );
    expect(plain).toBeUndefined();

    const rich = normalizeRuns(
      [
        { text: "a", bold: true, italic: false, underline: false, strikethrough: false },
        { text: "b", bold: true, italic: false, underline: false, strikethrough: false },
        { text: "c", bold: false, italic: true, underline: false, strikethrough: false, color: "#f00" },
      ],
      { color: "#000", fontSize: 16, fontFamily: "sans" },
    );
    expect(rich).toEqual([
      { text: "ab", bold: true, italic: false, underline: false, strikethrough: false },
      { text: "c", bold: false, italic: true, underline: false, strikethrough: false, color: "#f00" },
    ]);
  });

  test("layoutRichText wraps styled runs and applies alignment", () => {
    const layout = layoutRichText({
      text: "aaaa bbbb",
      width: 40,
      font_size: 10,
      color: "#000",
      align: "center",
      runs: [
        { text: "aaaa ", bold: true, italic: false, underline: false, strikethrough: false },
        { text: "bbbb", bold: false, italic: true, underline: false, strikethrough: false, color: "#f00" },
      ],
    });
    expect(layout.lines).toHaveLength(2);
    expect(layout.lines[0].segments[0].text).toBe("aaaa");
    expect(layout.lines[0].segments[0].bold).toBe(true);
    expect(layout.lines[0].segments[0].x).toBeCloseTo((40 - 22) / 2);
    expect(layout.lines[1].segments[0].text).toBe("bbbb");
    expect(layout.lines[1].segments[0].italic).toBe(true);
    expect(layout.lines[1].segments[0].color).toBe("#f00");
  });

  test("keeps a mid-word formatting change together instead of breaking at the span boundary", () => {
    // At fontSize 10 each char is 5.5 units:
    // "ab " = 16.5, "cd" = 11, "ef" = 11 -> "ab cd" = 27.5 <= 30, "ab cdef" = 38.5 > 30.
    // "cdef" must move together to line 2 instead of splitting into "cd" + "ef".
    const layout = layoutRichText({
      text: "ab cdef",
      width: 30,
      font_size: 10,
      color: "#000",
      runs: [
        { text: "ab cd", bold: false, italic: false, underline: false, strikethrough: false },
        { text: "ef", bold: true, italic: false, underline: false, strikethrough: false },
      ],
    });
    expect(layout.lines).toHaveLength(2);
    expect(layout.lines[0].segments.map((s) => s.text).join("")).toBe("ab");
    expect(layout.lines[1].segments.map((s) => s.text).join("")).toBe("cdef");
    expect(layout.lines[1].segments).toHaveLength(2);
    expect(layout.lines[1].segments[1].bold).toBe(true);
  });
});
