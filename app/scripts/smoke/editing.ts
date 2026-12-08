/*
 * Smoke test of everyday editing in the running dev app (see cdp.ts):
 * pen, highlighter, shapes, eraser, a lasso drag, pages and undo/redo, with
 * real pointer input. Its main job is to keep the dev-mode history guard
 * honest: none of this may log a "[history]" warning or a console error.
 *
 *   bun scripts/smoke/editing.ts
 *
 * Works in a new unfiled notebook (autosave skips it) and closes it.
 */
import { Page, Report, sleep, until } from "./cdp";

const page = await Page.connect("localhost:1420");
const report = new Report();
const m = Page.module;

await page.eval(`(async () => {
  const [notes, tabs, content, canvas, lasso] = await Promise.all([
    ${m("/src/lib/util/notes.svelte.ts")},
    ${m("/src/lib/state/tabManager.svelte.ts")},
    ${m("/src/lib/state/contentManager.svelte.ts")},
    ${m("/src/lib/editor/state/canvasManager.svelte.ts")},
    ${m("/src/lib/editor/state/lassoManager.svelte.ts")},
  ]);
  window.__smoke = {
    notes, tabs: tabs.tabManager, content: content.contentManager, canvas: canvas.canvasManager,
    lasso: lasso.lassoManager,
    blocks: () => content.contentManager.layers.reduce((n, l) => n + l.blocks.length, 0),
    // Window position of a point given as fractions of the page.
    onPage: (fx, fy) => {
      const cm = canvas.canvasManager;
      const pg = content.contentManager.page;
      let el = document.querySelector("canvas");
      while (el && Math.abs(el.getBoundingClientRect().width - cm.width) > 1) el = el.parentElement;
      const r = el.getBoundingClientRect();
      const a = cm.translateToAbsolute({ x: pg.width * fx, y: pg.height * fy });
      return [r.left + a.x, r.top + a.y];
    },
    // Whether a pointer at (x, y) lands on the canvas and not on a bar or button.
    onCanvas: (x, y) => {
      const el = document.elementFromPoint(x, y);
      return el?.tagName === "CANVAS" && !el.closest('[data-ui="true"]');
    },
  };
})()`);
const s = (expr: string) => page.eval(`(() => { const S = window.__smoke; return ${expr}; })()`);
const settle = () => sleep(250);

/** Page-fraction points to window points. */
const onPage = async (pts: [number, number][]) =>
  (await Promise.all(pts.map(([fx, fy]) => s(`S.onPage(${fx}, ${fy})`)))) as [number, number][];
/** A drag on the page; fails the run if it would start on UI instead of the canvas. */
const draw = async (pts: [number, number][]) => {
  const win = await onPage(pts);
  if (!(await s(`S.onCanvas(${win[0][0]}, ${win[0][1]})`)))
    throw new Error(`A drag would start on UI at ${win[0]}; the window is too small or a bar covers the page.`);
  await page.drag(win);
};
/** A wavy horizontal stroke across the page at height fy. */
const line = (fy: number, from = 0.2, to = 0.8): [number, number][] =>
  Array.from({ length: 25 }, (_, i) => [from + ((to - from) * i) / 24, fy + Math.sin(i / 2) * 0.01]);

await page.eval(`window.__smoke.notes.newNote()`);
await until(() => page.eval(`location.pathname.startsWith("/edit/")`) as Promise<boolean>, 15_000, "the editor");
await s(`(S.tabs.tab.external = true)`);
await sleep(800);

try {
  const tool = (t: string) => s(`(S.canvas.tool = "${t}")`);

  await tool("pen");
  await draw(line(0.3));
  await settle();
  report.check("pen stroke", (await s(`S.blocks()`)) === 1);

  await tool("highlighter");
  await draw(line(0.4));
  await settle();
  report.check("highlighter stroke", (await s(`S.blocks()`)) === 2);

  await tool("shape");
  await draw([[0.25, 0.5], [0.5, 0.55], [0.75, 0.6]]);
  await settle();
  report.check("shape", ((await s(`S.blocks()`)) as number) >= 3);

  const beforeErase = (await s(`S.blocks()`)) as number;
  await tool("eraser");
  await draw(Array.from({ length: 13 }, (_, i) => [0.5, 0.2 + i * 0.04] as [number, number]));
  await settle();
  report.check("eraser changes the strokes it crosses", (await s(`S.blocks()`)) !== beforeErase);

  // Lasso around everything, then drag the selection.
  await tool("lasso");
  const loop: [number, number][] = Array.from({ length: 33 }, (_, i) => {
    const a = (i / 32) * Math.PI * 2;
    return [0.5 + Math.cos(a) * 0.4, 0.45 + Math.sin(a) * 0.3];
  });
  await draw(loop);
  await settle();
  report.check("lasso selects the strokes", (await s(`!!S.lasso.selection`)) === true);
  await page.drag(await onPage([[0.5, 0.4], [0.55, 0.42], [0.6, 0.44]]));
  await settle();
  await tool("pen");
  await settle();

  // Pages: add one, draw on it, go back.
  await s(`S.content.addPage()`);
  await settle();
  report.check("page added", (await s(`S.content.pages.length`)) === 2);
  await draw(line(0.5));
  await settle();
  await s(`(S.content.currentPage = 0)`);
  await settle();

  // Undo and redo a few steps, then draw again (the guard checks at each gesture).
  for (let i = 0; i < 4; i++) await s(`S.tabs.undo()`);
  await s(`S.tabs.redo()`);
  await settle();
  await draw(line(0.7));
  await settle();
  await s(`S.content.deletePage(1)`);
  await settle();
  await draw(line(0.8));
  await settle();

  const warnings = page.console.filter((c) => c.text.includes("[history]"));
  report.check("no history warning", warnings.length === 0, warnings.map((c) => c.text).join(" | "));
  const errors = page.console.filter((c) => c.type === "error");
  report.check("no console error", errors.length === 0, errors.map((c) => c.text).join(" | "));
} finally {
  await s(`S.tabs.remove(S.tabs.tabs.indexOf(S.tabs.tab), true)`);
  page.close();
}
report.done();
