import { describe, expect, it } from "vitest";
import type { Block, Layer, Page } from "#lib/tauri/bindings.ts";
import { record, unrecorded } from "./historyGuard";

const layer = (id: string, blocks: Block[] = []): Layer =>
  ({ id, name: id, blocks, visible: true, locked: false }) as Layer;
const page = (...layers: Layer[]): Page => ({ id: "p", layers }) as unknown as Page;

describe("historyGuard", () => {
  it("reports nothing when the note is as history left it", () => {
    const pages = [page(layer("a"), layer("b"))];
    expect(unrecorded(record(pages), pages)).toEqual([]);
  });

  it("reports a layer whose blocks were replaced outside history", () => {
    const a = layer("a");
    const pages = [page(a)];
    const seen = record(pages);
    a.blocks = [...a.blocks, { type: "Stroke" } as Block];
    expect(unrecorded(seen, pages)).toEqual(['layer "a"']);
  });

  it("checks layers on every page, not only the current one", () => {
    const far = layer("far");
    const pages = [page(layer("a")), page(far)];
    const seen = record(pages);
    far.blocks = [];
    expect(unrecorded(seen, pages)).toEqual(['layer "far"']);
  });

  it("reports a new page list, but not the layers it brought", () => {
    const pages = [page(layer("a"))];
    const seen = record(pages);
    expect(unrecorded(seen, [...pages, page(layer("new"))])).toEqual(["pages"]);
  });
});
