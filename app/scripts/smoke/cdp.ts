/*
 * A small Chrome DevTools Protocol client for the smoke tests: they drive
 * the running dev app through WebView2's remote debugging (see "Driving the
 * running app" in AGENTS.md). Start the app with
 *
 *   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9333" bun tauri dev
 *
 * then run a smoke script with bun.
 */

const PORT = Number(process.env.CDP_PORT ?? 9333);

interface Target {
  type: string;
  url: string;
  webSocketDebuggerUrl: string;
}

export class Page {
  #ws: WebSocket;
  #next = 0;
  #pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  /** Console warnings and errors since `connect`, for checks like "no [history] warning". */
  readonly console: { type: string; text: string }[] = [];

  private constructor(ws: WebSocket) {
    this.#ws = ws;
    ws.addEventListener("message", (e) => {
      const msg = JSON.parse(String(e.data));
      if (msg.id !== undefined) {
        const p = this.#pending.get(msg.id);
        this.#pending.delete(msg.id);
        if (msg.error) p?.reject(new Error(msg.error.message));
        else p?.resolve(msg.result);
      } else if (msg.method === "Runtime.consoleAPICalled") {
        const text = msg.params.args.map((a: { value?: unknown; description?: string }) => a.value ?? a.description).join(" ");
        this.console.push({ type: msg.params.type, text });
      }
    });
  }

  /** Connects to the first page whose URL contains `urlPart` (each window is a target). */
  static async connect(urlPart = "localhost"): Promise<Page> {
    const list = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()) as Target[];
    const target = list.find((t) => t.type === "page" && t.url.includes(urlPart));
    if (!target) throw new Error(`No page with "${urlPart}" in its URL. Is the dev app running with remote debugging?`);
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", reject, { once: true });
    });
    const page = new Page(ws);
    await page.send("Runtime.enable");
    // Attaching replays old messages; only what happens from here counts.
    page.console.length = 0;
    return page;
  }

  send(method: string, params: object = {}): Promise<any> {
    const id = ++this.#next;
    this.#ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.#pending.set(id, { resolve, reject }));
  }

  /** Evaluates `expression` in the page (awaiting promises) and returns its value. */
  async eval<T = unknown>(expression: string): Promise<T> {
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value as T;
  }

  /**
   * A JS expression that imports the app's own instance of a module: only
   * the exact URL the app loaded gives it (a later HMR adds a `?t=` query).
   */
  static module(path: string): string {
    return `(await import(performance.getEntriesByType("resource").map((e) => e.name).filter((n) => n.includes(${JSON.stringify(path)})).at(-1) ?? ${JSON.stringify(path)}))`;
  }

  /** A real pointer drag through CSS-pixel points (mouse, so pressure 0.5). */
  async drag(points: [number, number][]) {
    const [first, ...rest] = points;
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x: first[0], y: first[1], button: "left", buttons: 1, clickCount: 1 });
    for (const [x, y] of rest) await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "left", buttons: 1 });
    const last = points.at(-1)!;
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: last[0], y: last[1], button: "left", buttons: 0, clickCount: 1 });
  }

  close() {
    this.#ws.close();
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls `check` until it returns true or `ms` pass. */
export async function until(check: () => Promise<boolean>, ms = 10_000, what = "condition") {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

/** A wavy stroke from (x0, y) to (x1, y), as a list of points. */
export function scribble(x0: number, x1: number, y: number, steps = 24): [number, number][] {
  return Array.from({ length: steps + 1 }, (_, i) => [x0 + ((x1 - x0) * i) / steps, y + Math.sin(i / 2) * 8]);
}

/** Collects pass/fail results and prints a summary. */
export class Report {
  #failed = 0;
  check(name: string, ok: boolean, detail = "") {
    if (!ok) this.#failed++;
    console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  }
  done(): never {
    console.log(this.#failed ? `\n${this.#failed} check(s) failed.` : "\nAll checks passed.");
    process.exit(this.#failed ? 1 : 0);
  }
}
