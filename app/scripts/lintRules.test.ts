import { describe, expect, it } from "vitest";
import { iconButtonsWithoutTitle, rawLayerIndex, tagEnd, unusedDependencies } from "./lintRules";

describe("tagEnd", () => {
  it("skips a > inside an expression or a quoted value", () => {
    const tag = `<button onclick={() => go()} data-x="a>b">`;
    expect(tagEnd(tag, 7)).toBe(tag.length - 1);
  });
});

describe("iconButtonsWithoutTitle", () => {
  const check = (s: string) => iconButtonsWithoutTitle("x.svelte", s).map((p) => p.message);

  it("flags an icon-only button with aria-label but no title", () => {
    expect(check(`<button aria-label="Close" onclick={() => close()}>\n  <IconX size={18} />\n</button>`)).toHaveLength(1);
  });

  it("flags an icon-only button with no label at all", () => {
    expect(check(`<button><IconX /></button>`)[0]).toContain("no aria-label");
  });

  it("accepts title and aria-label, in any order and as expressions", () => {
    expect(check(`<button title="Close" aria-label="Close"><IconX /></button>`)).toEqual([]);
    expect(check(`<button aria-label={label} title={label}><item.icon /></button>`)).toEqual([]);
  });

  it("leaves buttons with visible text alone", () => {
    expect(check(`<button aria-label="Next line"><IconCornerDownLeft /> Next line</button>`)).toEqual([]);
  });

  it("is not fooled by an attribute that merely contains the word", () => {
    expect(check(`<button aria-label="Close" data-title-x="1"><IconX /></button>`)).toHaveLength(1);
  });

  it("reports the line of the button", () => {
    expect(iconButtonsWithoutTitle("x.svelte", `<div>\n\n<button aria-label="A"><IconX /></button>`)[0].line).toBe(3);
  });
});

describe("rawLayerIndex", () => {
  it("flags layers indexed with state.current_layer", () => {
    expect(rawLayerIndex("a.ts", "const l = contentManager.layers[tab.note.state.current_layer];")).toHaveLength(1);
  });

  it("allows setting it", () => {
    expect(rawLayerIndex("a.ts", "data.state.current_layer = 0;\nstate: { current_layer: 0 }")).toEqual([]);
  });
});

describe("unusedDependencies", () => {
  it("finds packages no source mentions, ignoring tools", () => {
    const pkg = { dependencies: { "perfect-freehand": "1", pdfjs: "1" }, devDependencies: { vitest: "5" } };
    expect(unusedDependencies(pkg, [`import x from "pdfjs";`])).toEqual(["perfect-freehand"]);
  });
});
