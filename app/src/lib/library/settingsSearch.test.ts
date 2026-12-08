import { describe, expect, it } from "vitest";
import { matchesSetting, pickActiveCategory } from "./settingsSearch";

describe("matchesSetting", () => {
  it("matches everything for empty or whitespace queries", () => {
    expect(matchesSetting("", "Pen pressure")).toBe(true);
    expect(matchesSetting("   ", "Pen pressure")).toBe(true);
  });

  it("matches case-insensitively across multiple fields", () => {
    expect(matchesSetting("dark pdf", "Pages", "Dark pages", "imported PDF pages are inverted")).toBe(true);
    expect(matchesSetting("F5 second", "Presenting", "Full screen", "Presenter mode (F5) fills your second display")).toBe(true);
  });

  it("requires every query term to match", () => {
    expect(matchesSetting("dark ruler", "Pages", "Dark pages", "white paper turns dark grey")).toBe(false);
  });

  it("ignores null and undefined fields", () => {
    expect(matchesSetting("autosave", null, undefined, "Save automatically autosave")).toBe(true);
  });
});

describe("pickActiveCategory", () => {
  const sections = [
    { id: "pen", offsetTop: 16 },
    { id: "editing", offsetTop: 420 },
    { id: "about", offsetTop: 900 },
  ] as const;

  it("returns null when no sections are visible", () => {
    expect(pickActiveCategory([], { atBottom: false })).toBeNull();
    expect(pickActiveCategory([], { atBottom: true })).toBeNull();
  });

  it("picks the last section whose top is within the threshold", () => {
    expect(pickActiveCategory(sections, { atBottom: false })).toBe("pen");
    expect(
      pickActiveCategory(
        [
          { id: "pen", offsetTop: -350 },
          { id: "editing", offsetTop: 50 },
          { id: "about", offsetTop: 530 },
        ],
        { atBottom: false },
      ),
    ).toBe("editing");
  });

  it("falls back to the first visible section when all sections lie below the threshold", () => {
    expect(
      pickActiveCategory(
        [
          { id: "editing", offsetTop: 120 },
          { id: "about", offsetTop: 500 },
        ],
        { atBottom: false },
      ),
    ).toBe("editing");
  });

  it("picks the last visible section when scrolled to the bottom", () => {
    expect(pickActiveCategory(sections, { atBottom: true })).toBe("about");
  });
});
