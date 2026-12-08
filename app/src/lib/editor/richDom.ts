/*
 * Lossless, CSS-injection-safe conversion between `TextRun[]` and the
 * contenteditable DOM used by `TextEditorOverlay.svelte`. Raw colours, font
 * sizes and font family keys are carried in `data-*` attributes so dark-paper
 * ink adaptation and zoom scaling never corrupt stored values on save.
 */

import type { TextRun } from "#lib/tauri/bindings.ts";
import { normalizeRuns, resolveFontFamily } from "./text";

export interface RichDomDefaults {
  color: string;
  fontSize: number;
  fontFamily: string;
}

const UNSAFE_CSS_RE = /[;{}\n\r]|url\s*\(|expression\s*\(|@import/i;

/** Rejects CSS declaration breaks or external resource functions from untrusted `.rnpf` values. */
export function isSafeCssValue(value: string): boolean {
  return value.length > 0 && !UNSAFE_CSS_RE.test(value);
}

/**
 * Hydrates `root` with DOM nodes built via CSSOM (`span.style.color`,
 * `span.style.fontFamily`, etc.) rather than `innerHTML`, so crafted note
 * files cannot inject arbitrary CSS declarations or remote URLs.
 */
export function hydrateRichDom(
  root: HTMLElement,
  text: string,
  runs: readonly TextRun[] | null | undefined,
  defaults: RichDomDefaults,
  zoom: number,
  inkShown: (color: string) => string,
) {
  const frag = document.createDocumentFragment();
  const list: readonly TextRun[] =
    runs && runs.length > 0
      ? runs
      : text
        ? [{ text, bold: false, italic: false, underline: false, strikethrough: false }]
        : [];

  for (const r of list) {
    if (!r.text) continue;
    let styled = false;
    const span = document.createElement("span");

    if (r.bold) {
      span.style.fontWeight = "700";
      styled = true;
    }
    if (r.italic) {
      span.style.fontStyle = "italic";
      styled = true;
    }
    const dec: string[] = [];
    if (r.underline) dec.push("underline");
    if (r.strikethrough) dec.push("line-through");
    if (dec.length) {
      span.style.textDecoration = dec.join(" ");
      styled = true;
    }
    if (r.color && r.color !== defaults.color && isSafeCssValue(r.color)) {
      const shown = inkShown(r.color);
      if (isSafeCssValue(shown)) span.style.color = shown;
      span.dataset.color = r.color;
      styled = true;
    }
    if (r.font_size && Number.isFinite(r.font_size) && r.font_size > 0 && Math.abs(r.font_size - defaults.fontSize) > 0.01) {
      span.style.fontSize = `${r.font_size * zoom}px`;
      span.dataset.fontSize = String(r.font_size);
      styled = true;
    }
    if (r.font_family && r.font_family !== defaults.fontFamily && isSafeCssValue(r.font_family)) {
      const resolved = resolveFontFamily(r.font_family);
      if (isSafeCssValue(resolved)) span.style.fontFamily = resolved;
      span.dataset.fontFamily = r.font_family;
      styled = true;
    }

    if (styled) {
      span.appendChild(document.createTextNode(r.text));
      frag.appendChild(span);
    } else {
      frag.appendChild(document.createTextNode(r.text));
    }
  }

  // A trailing newline needs a <br> in contenteditable so the caret can sit on it.
  if (text.endsWith("\n")) {
    frag.appendChild(document.createElement("br"));
  }

  root.replaceChildren(frag);
}

interface StyleCtx {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  color?: string;
  fontSize?: number;
  fontFamily?: string;
}

const BLOCK_TAGS = new Set(["DIV", "P", "LI", "H1", "H2", "H3", "H4", "H5", "H6"]);

/** Parses a contenteditable element back into plain text + normalized runs. */
export function domToRichText(
  root: HTMLElement,
  defaults: RichDomDefaults,
): { text: string; runs: TextRun[] | undefined } {
  const out: TextRun[] = [];

  const push = (text: string, ctx: StyleCtx) => {
    if (!text) return;
    out.push({
      text,
      bold: ctx.bold,
      italic: ctx.italic,
      underline: ctx.underline,
      strikethrough: ctx.strikethrough,
      ...(ctx.color ? { color: ctx.color } : {}),
      ...(ctx.fontSize ? { font_size: ctx.fontSize } : {}),
      ...(ctx.fontFamily ? { font_family: ctx.fontFamily } : {}),
    });
  };

  const walk = (node: Node, ctx: StyleCtx, isRoot = false) => {
    if (node.nodeType === Node.TEXT_NODE) {
      // Strip zero-width spaces browsers sometimes insert inside empty spans.
      const t = (node.textContent ?? "").replace(/\u200B/g, "");
      if (t) push(t, ctx);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;

    if (tag === "BR") {
      push("\n", ctx);
      return;
    }

    const next: StyleCtx = { ...ctx };
    if (tag === "B" || tag === "STRONG") next.bold = true;
    if (tag === "I" || tag === "EM") next.italic = true;
    if (tag === "U") next.underline = true;
    if (tag === "S" || tag === "STRIKE" || tag === "DEL") next.strikethrough = true;

    const st = el.style;
    if (st.fontWeight) {
      const w = st.fontWeight;
      next.bold = w === "bold" || w === "bolder" || Number(w) >= 600;
    }
    if (st.fontStyle) {
      next.italic = st.fontStyle === "italic" || st.fontStyle === "oblique";
    }
    const dec = st.textDecoration || st.textDecorationLine || "";
    if (dec) {
      if (dec.includes("underline")) next.underline = true;
      if (dec.includes("line-through")) next.strikethrough = true;
      if (dec === "none") {
        next.underline = false;
        next.strikethrough = false;
      }
    }
    if (el.dataset.color && isSafeCssValue(el.dataset.color)) next.color = el.dataset.color;
    if (el.dataset.fontSize) {
      const n = Number(el.dataset.fontSize);
      if (Number.isFinite(n) && n > 0) next.fontSize = n;
    }
    if (el.dataset.fontFamily && isSafeCssValue(el.dataset.fontFamily))
      next.fontFamily = el.dataset.fontFamily;

    const isBlock = !isRoot && BLOCK_TAGS.has(tag);
    if (isBlock && out.length > 0) {
      const last = out[out.length - 1];
      if (!last.text.endsWith("\n")) push("\n", ctx);
    }

    const children = el.childNodes;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      // Ignore a trailing sentinel <br> inside an otherwise non-empty block/root.
      if (
        child.nodeType === Node.ELEMENT_NODE &&
        (child as HTMLElement).tagName === "BR" &&
        i === children.length - 1 &&
        children.length > 1
      ) {
        const prev = children[i - 1];
        if ((prev.textContent ?? "").endsWith("\n")) {
          continue;
        }
      }
      walk(child, next, false);
    }
  };

  walk(
    root,
    { bold: false, italic: false, underline: false, strikethrough: false },
    true,
  );

  const text = out.map((r) => r.text).join("");
  const runs = normalizeRuns(out, defaults);
  return { text, runs };
}

/** Reads the active inline formatting at the current selection/caret inside `root`. */
export function querySelectionStyle(root: HTMLElement): {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
} {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !root.contains(sel.anchorNode)) {
    return { bold: false, italic: false, underline: false, strikethrough: false };
  }
  let bold = false;
  let italic = false;
  let underline = false;
  let strikethrough = false;

  // Prefer native queryCommandState when available (handles collapsed toggled state too).
  try {
    bold = document.queryCommandState("bold");
    italic = document.queryCommandState("italic");
    underline = document.queryCommandState("underline");
    strikethrough = document.queryCommandState("strikeThrough");
  } catch {
    // Fallback: walk ancestors up to root.
    let node: Node | null = sel.anchorNode;
    while (node && node !== root) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        const tag = el.tagName;
        if (tag === "B" || tag === "STRONG" || Number(el.style.fontWeight) >= 600 || el.style.fontWeight === "bold")
          bold = true;
        if (tag === "I" || tag === "EM" || el.style.fontStyle === "italic") italic = true;
        if (tag === "U" || el.style.textDecoration.includes("underline")) underline = true;
        if (tag === "S" || tag === "STRIKE" || tag === "DEL" || el.style.textDecoration.includes("line-through"))
          strikethrough = true;
      }
      node = node.parentNode;
    }
  }
  return { bold, italic, underline, strikethrough };
}
