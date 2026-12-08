/*
 * Smoke test of the zoom writing box in the running dev app (see cdp.ts).
 *
 *   bun scripts/smoke/zoomStrip.ts
 *
 * Works in a new notebook marked unfiled, so autosave never writes it to
 * the library, and closes it at the end. Checks what a review once found
 * broken: strip strokes are undoable, other tools do not draw, and
 * auto-advance fires in the tinted zone only. It also checks the dev-mode
 * history guard: no "[history]" warning during normal use, and one for a
 * change made outside history on purpose.
 */
import { Page, Report, scribble, sleep, until } from "./cdp";

const page = await Page.connect("localhost:1420");
const report = new Report();
const m = Page.module;

// Shared helpers in the page, so the checks below stay short.
await page.eval(`(async () => {
  const [notes, tabs, content, canvas, zoom] = await Promise.all([
    ${m("/src/lib/util/notes.svelte.ts")},
    ${m("/src/lib/state/tabManager.svelte.ts")},
    ${m("/src/lib/state/contentManager.svelte.ts")},
    ${m("/src/lib/editor/state/canvasManager.svelte.ts")},
    ${m("/src/lib/editor/state/zoomBoxManager.svelte.ts")},
  ]);
  window.__smoke = {
    notes, tabs: tabs.tabManager, content: content.contentManager,
    canvas: canvas.canvasManager, zoom: zoom.zoomBoxManager,
    blocks: () => content.contentManager.layers.reduce((n, l) => n + l.blocks.length, 0),
    rect: (label) => document.querySelector('[aria-label="' + label + '"]')?.getBoundingClientRect().toJSON(),
  };
})()`);

const s = (expr: string) => page.eval(`(() => { const S = window.__smoke; return ${expr}; })()`);

await page.eval(`window.__smoke.notes.newNote()`);
await until(() => page.eval(`location.pathname.startsWith("/edit/")`) as Promise<boolean>, 15_000, "the editor");
// Unfiled: autosave skips it, so nothing reaches the library.
await s(`(S.tabs.tab.external = true)`);
await until(() => s(`!!S.rect("Zoom writing box")`) as Promise<boolean>, 10_000, "the view controls");

try {
  await s(`(S.canvas.tool = "pen", document.querySelector('[aria-label="Zoom writing box"]').click())`);
  await until(() => s(`!!S.rect("Zoom writing canvas")`) as Promise<boolean>, 5000, "the zoom strip");
  const strip = (await s(`S.rect("Zoom writing canvas")`)) as DOMRect;
  const y = strip.top + strip.height / 2;
  const at = (f: number) => strip.left + strip.width * f;

  // 1. A pen stroke in the strip lands on the page and is one undo step.
  const before = (await s(`S.blocks()`)) as number;
  const undoBefore = (await s(`S.tabs.tab.history.index`)) as number;
  const boxBefore = (await s(`S.zoom.box.x`)) as number;
  await page.drag(scribble(at(0.1), at(0.3), y));
  await sleep(200);
  report.check("strip stroke is added to the page", (await s(`S.blocks()`)) === before + 1);
  report.check("strip stroke is an undo step", (await s(`S.tabs.tab.history.index`)) === undoBefore + 1);

  // 2. A stroke at the far left does not advance the box.
  await sleep(700);
  report.check("no auto-advance outside the tinted zone", (await s(`S.zoom.box.x`)) === boxBefore);

  // 3. Undo removes it.
  await s(`S.tabs.undo()`);
  report.check("undo removes the strip stroke", (await s(`S.blocks()`)) === before);

  // 4. The eraser does not draw in the strip.
  await s(`(S.canvas.tool = "eraser")`);
  await page.drag(scribble(at(0.1), at(0.3), y));
  await sleep(200);
  report.check("eraser leaves no stroke in the strip", (await s(`S.blocks()`)) === before);
  await s(`(S.canvas.tool = "pen")`);

  // 5. Just left of the tint: no advance. Inside it: the box moves right.
  const tint = (await s(
    `document.querySelector('[aria-label="Zoom writing canvas"] .bg-info\\\\/10')?.getBoundingClientRect().left`,
  )) as number | undefined;
  report.check("the strip shows the advance zone", tint !== undefined);
  if (tint !== undefined) {
    const x0 = (await s(`S.zoom.box.x`)) as number;
    await page.drag(scribble(tint - 60, tint - 8, y, 8));
    await sleep(800);
    report.check("no auto-advance just left of the tint", (await s(`S.zoom.box.x`)) === x0);
    await page.drag(scribble(tint + 8, tint + 40, y, 8));
    await sleep(800);
    report.check("auto-advance inside the tint", ((await s(`S.zoom.box.x`)) as number) > x0);
  }

  // 6. History guard: normal use so far warned nothing...
  const historyWarnings = () => page.console.filter((c) => c.text.includes("[history]"));
  report.check("no history warning during normal use", historyWarnings().length === 0, historyWarnings()[0]?.text);
  // ...and a change made outside history is reported at the next gesture.
  await s(`(() => { const l = S.content.layers[S.content.activeLayer]; l.blocks = [...l.blocks]; })()`);
  await page.drag(scribble(at(0.1), at(0.2), y, 6));
  await sleep(200);
  report.check("history guard reports a change outside history", historyWarnings().length === 1);
} finally {
  await s(`(S.zoom.close(), S.tabs.remove(S.tabs.tabs.indexOf(S.tabs.tab), true))`);
  page.close();
}
report.done();
