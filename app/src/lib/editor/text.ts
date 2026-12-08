/*
 * Text layout shared by the canvas renderer, hit-testing, SVG/PDF export, and
 * the rich-text editor overlay. All of them go through `layoutRichText` (or
 * `layoutText` for plain text) so line breaks and bounds always agree.
 */

import type { TextAlign, TextRun } from "#lib/tauri/bindings.ts";

export interface FontOption {
  id: string;
  label: string;
  css: string;
}

export const TEXT_FONTS: readonly FontOption[] = [
  { id: "sans", label: "Sans", css: '"Funnel Sans Variable", sans-serif' },
  { id: "display", label: "Display", css: '"Funnel Display Variable", sans-serif' },
  { id: "serif", label: "Serif", css: 'Georgia, "Liberation Serif", "Times New Roman", serif' },
  {
    id: "mono",
    label: "Mono",
    css: '"Cascadia Code", "JetBrains Mono", "Fira Code", Consolas, "Liberation Mono", monospace',
  },
  { id: "handwriting", label: "Script", css: '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive' },
] as const;

export const TEXT_FONT_FAMILY = TEXT_FONTS[0].css;
export const TEXT_LINE_HEIGHT = 1.35;

export function resolveFontFamily(family?: string | null): string {
  if (!family) return TEXT_FONT_FAMILY;
  const preset = TEXT_FONTS.find((f) => f.id === family);
  return preset ? preset.css : family;
}

export function fontLabel(family?: string | null): string {
  if (!family) return TEXT_FONTS[0].label;
  const preset = TEXT_FONTS.find((f) => f.id === family);
  return preset ? preset.label : family;
}

export interface TextFontOptions {
  bold?: boolean;
  italic?: boolean;
  fontFamily?: string | null;
}

export function textFont(fontSize: number, opts?: TextFontOptions): string {
  const style = opts?.italic ? "italic " : "";
  const weight = opts?.bold ? "700 " : "";
  return `${style}${weight}${fontSize}px ${resolveFontFamily(opts?.fontFamily)}`;
}

export interface TextLayout {
  lines: string[];
  height: number;
}

export interface RichSegment {
  text: string;
  /** X offset from the block's left edge (alignment already applied). */
  x: number;
  width: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  color: string;
  fontSize: number;
  fontFamily: string;
}

export interface RichLine {
  segments: RichSegment[];
  width: number;
  height: number;
  maxFontSize: number;
}

export interface RichTextLayout {
  lines: RichLine[];
  height: number;
}

export interface RichTextSource {
  text: string;
  width: number;
  font_size: number;
  color: string;
  font_family?: string | null;
  align?: TextAlign | null;
  runs?: TextRun[] | null;
}

/** Drops cached layouts; call when fonts finish loading. */
export function clearTextLayouts() {
  cache.clear();
  richCache.clear();
}

let measureCtx: CanvasRenderingContext2D | null | undefined;
const cache = new Map<string, TextLayout>();
const richCache = new Map<string, RichTextLayout>();
const CACHE_LIMIT = 500;

function measurer() {
  if (measureCtx === undefined) {
    measureCtx =
      typeof document === "undefined"
        ? null
        : document.createElement("canvas").getContext("2d");
  }
  return measureCtx;
}

function measureRun(
  s: string,
  fontSize: number,
  bold: boolean,
  italic: boolean,
  fontFamily: string,
): number {
  const ctx = measurer();
  if (!ctx) return s.length * fontSize * 0.55;
  ctx.font = textFont(fontSize, { bold, italic, fontFamily });
  return ctx.measureText(s).width;
}

/** Concatenates runs into plain text (kept in `TextBlock.text` for search). */
export function runsToPlainText(runs: readonly TextRun[]): string {
  return runs.map((r) => r.text).join("");
}

function sameRunStyle(a: TextRun, b: TextRun): boolean {
  return (
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    !!a.underline === !!b.underline &&
    !!a.strikethrough === !!b.strikethrough &&
    (a.color ?? null) === (b.color ?? null) &&
    (a.font_size ?? null) === (b.font_size ?? null) &&
    (a.font_family ?? null) === (b.font_family ?? null)
  );
}

/**
 * Cleans up runs before saving: drops empty runs, strips overrides that match
 * the block's defaults, merges adjacent runs with identical style, and returns
 * `undefined` when no run has any inline formatting.
 */
export function normalizeRuns(
  runs: readonly TextRun[] | null | undefined,
  defaults: { color: string; fontSize: number; fontFamily?: string | null },
): TextRun[] | undefined {
  if (!runs || runs.length === 0) return undefined;
  const defFamily = defaults.fontFamily || "sans";
  const merged: TextRun[] = [];

  for (const raw of runs) {
    if (!raw.text) continue;
    const cleaned: TextRun = {
      text: raw.text,
      bold: !!raw.bold,
      italic: !!raw.italic,
      underline: !!raw.underline,
      strikethrough: !!raw.strikethrough,
    };
    if (raw.color && raw.color !== defaults.color) cleaned.color = raw.color;
    if (raw.font_size && Math.abs(raw.font_size - defaults.fontSize) > 0.01)
      cleaned.font_size = raw.font_size;
    if (raw.font_family && raw.font_family !== defFamily)
      cleaned.font_family = raw.font_family;

    const prev = merged[merged.length - 1];
    if (prev && sameRunStyle(prev, cleaned)) {
      prev.text += cleaned.text;
    } else {
      merged.push(cleaned);
    }
  }

  const hasAnyStyle = merged.some(
    (r) =>
      r.bold ||
      r.italic ||
      r.underline ||
      r.strikethrough ||
      r.color !== undefined ||
      r.font_size !== undefined ||
      r.font_family !== undefined,
  );
  return hasAnyStyle ? merged : undefined;
}

/**
 * Greedy word wrap for plain text. Explicit newlines are kept; a single word
 * wider than the box is broken by characters.
 */
export function layoutText(
  text: string,
  width: number,
  fontSize: number,
  fontFamily?: string | null,
): TextLayout {
  const fam = fontFamily ?? "sans";
  const key = `${fam}|${fontSize}|${width}|${text}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const ctx = measurer();
  const measure = ctx
    ? (s: string) => ctx.measureText(s).width
    : (s: string) => s.length * fontSize * 0.55; // no DOM (tests): estimate

  if (ctx) ctx.font = textFont(fontSize, { fontFamily: fam });

  const lines: string[] = [];
  const isSpace = (s: string) => /^\s+$/.test(s);

  for (const paragraph of text.split("\n")) {
    let line = "";
    let wrapped = false;

    const breakLine = () => {
      lines.push(line.trimEnd());
      line = "";
      wrapped = true;
    };

    for (const word of paragraph.split(/(\s+)/)) {
      if (word === "") continue;
      // Whitespace that caused a wrap is not carried to the next line.
      if (line === "" && wrapped && isSpace(word)) continue;
      if (measure(line + word) <= width) {
        line += word;
        continue;
      }
      if (isSpace(word)) {
        breakLine();
        continue;
      }
      if (line !== "") breakLine();
      if (measure(word) <= width) {
        line = word;
        continue;
      }
      // A single word wider than the box: break it by characters.
      for (const ch of word) {
        if (line !== "" && measure(line + ch) > width) breakLine();
        line += ch;
      }
    }
    lines.push(line.trimEnd());
  }

  const layout = {
    lines,
    height: Math.max(1, lines.length) * fontSize * TEXT_LINE_HEIGHT,
  };

  if (cache.size > CACHE_LIMIT) cache.clear();
  cache.set(key, layout);
  return layout;
}

interface ResolvedSpan {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  color: string;
  fontSize: number;
  fontFamily: string;
}

/**
 * Rich-text word wrap with per-run font/style measurement and horizontal
 * alignment. Plain blocks without `runs` take the fast path through `layoutText`.
 */
export function layoutRichText(block: RichTextSource): RichTextLayout {
  const family = block.font_family || "sans";
  const align: TextAlign = block.align ?? "left";
  const runs = block.runs;

  // Fast path: no inline runs.
  if (!runs || runs.length === 0) {
    const plain = layoutText(block.text, block.width, block.font_size, family);
    const lh = block.font_size * TEXT_LINE_HEIGHT;
    const lines: RichLine[] = plain.lines.map((line) => {
      const w = line ? measureRun(line, block.font_size, false, false, family) : 0;
      const offset =
        align === "center"
          ? Math.max(0, (block.width - w) / 2)
          : align === "right"
            ? Math.max(0, block.width - w)
            : 0;
      return {
        segments: line
          ? [
              {
                text: line,
                x: offset,
                width: w,
                bold: false,
                italic: false,
                underline: false,
                strikethrough: false,
                color: block.color,
                fontSize: block.font_size,
                fontFamily: family,
              },
            ]
          : [],
        width: w,
        height: lh,
        maxFontSize: block.font_size,
      };
    });
    return { lines, height: plain.height };
  }

  const key = `${family}|${align}|${block.font_size}|${block.width}|${block.color}|${JSON.stringify(runs)}`;
  const hit = richCache.get(key);
  if (hit) return hit;

  // Split runs into paragraphs on explicit newlines.
  const paragraphs: ResolvedSpan[][] = [[]];
  for (const r of runs) {
    const base = {
      bold: !!r.bold,
      italic: !!r.italic,
      underline: !!r.underline,
      strikethrough: !!r.strikethrough,
      color: r.color || block.color,
      fontSize: r.font_size || block.font_size,
      fontFamily: r.font_family || family,
    };
    const parts = r.text.split("\n");
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) paragraphs.push([]);
      if (parts[i]) paragraphs[paragraphs.length - 1].push({ text: parts[i], ...base });
    }
  }

  const isSpace = (s: string) => /^\s+$/.test(s);
  const lines: RichLine[] = [];

  for (const para of paragraphs) {
    let segs: RichSegment[] = [];
    let curX = 0;
    let wrapped = false;

    const flushLine = () => {
      // Trim trailing whitespace on wrapped/finished lines.
      while (segs.length > 0) {
        const last = segs[segs.length - 1];
        const trimmed = last.text.trimEnd();
        if (trimmed === last.text) break;
        if (trimmed === "") {
          curX -= last.width;
          segs.pop();
        } else {
          const nw = measureRun(
            trimmed,
            last.fontSize,
            last.bold,
            last.italic,
            last.fontFamily,
          );
          curX -= last.width - nw;
          last.text = trimmed;
          last.width = nw;
          break;
        }
      }
      const lineW = Math.max(0, curX);
      const maxFs = segs.reduce((m, s) => Math.max(m, s.fontSize), block.font_size);
      const offset =
        align === "center"
          ? Math.max(0, (block.width - lineW) / 2)
          : align === "right"
            ? Math.max(0, block.width - lineW)
            : 0;
      if (offset > 0) {
        for (const s of segs) s.x += offset;
      }
      lines.push({
        segments: segs,
        width: lineW,
        height: maxFs * TEXT_LINE_HEIGHT,
        maxFontSize: maxFs,
      });
      segs = [];
      curX = 0;
      wrapped = true;
    };

    const appendSeg = (text: string, span: ResolvedSpan, w: number) => {
      const prev = segs[segs.length - 1];
      if (
        prev &&
        prev.bold === span.bold &&
        prev.italic === span.italic &&
        prev.underline === span.underline &&
        prev.strikethrough === span.strikethrough &&
        prev.color === span.color &&
        prev.fontSize === span.fontSize &&
        prev.fontFamily === span.fontFamily
      ) {
        prev.text += text;
        prev.width += w;
      } else {
        segs.push({
          text,
          x: curX,
          width: w,
          bold: span.bold,
          italic: span.italic,
          underline: span.underline,
          strikethrough: span.strikethrough,
          color: span.color,
          fontSize: span.fontSize,
          fontFamily: span.fontFamily,
        });
      }
      curX += w;
    };

    // Group contiguous non-whitespace pieces across spans into whole word tokens
    // so an inline style change inside a word never becomes a wrap break point.
    interface TokenPiece {
      text: string;
      span: ResolvedSpan;
      width: number;
    }
    interface Token {
      space: boolean;
      pieces: TokenPiece[];
      width: number;
    }
    const tokens: Token[] = [];
    for (const span of para) {
      for (const part of span.text.split(/(\s+)/)) {
        if (!part) continue;
        const space = isSpace(part);
        const pw = measureRun(part, span.fontSize, span.bold, span.italic, span.fontFamily);
        const last = tokens[tokens.length - 1];
        if (last && last.space === space) {
          last.pieces.push({ text: part, span, width: pw });
          last.width += pw;
        } else {
          tokens.push({ space, pieces: [{ text: part, span, width: pw }], width: pw });
        }
      }
    }

    for (const token of tokens) {
      if (segs.length === 0 && wrapped && token.space) continue;
      if (curX + token.width <= block.width) {
        for (const p of token.pieces) appendSeg(p.text, p.span, p.width);
        continue;
      }
      if (token.space) {
        flushLine();
        continue;
      }
      if (segs.length > 0) flushLine();
      if (token.width <= block.width) {
        for (const p of token.pieces) appendSeg(p.text, p.span, p.width);
        continue;
      }
      // Single word wider than the box: break by characters across its styled pieces.
      for (const p of token.pieces) {
        let chunk = "";
        let chunkW = 0;
        for (const ch of p.text) {
          const cw = measureRun(ch, p.span.fontSize, p.span.bold, p.span.italic, p.span.fontFamily);
          if (curX + chunkW + cw > block.width && (segs.length > 0 || chunk)) {
            if (chunk) {
              appendSeg(chunk, p.span, chunkW);
              chunk = "";
              chunkW = 0;
            }
            flushLine();
          }
          chunk += ch;
          chunkW += cw;
        }
        if (chunk) appendSeg(chunk, p.span, chunkW);
      }
    }
    flushLine();
  }

  const height =
    lines.length > 0
      ? lines.reduce((sum, l) => sum + l.height, 0)
      : block.font_size * TEXT_LINE_HEIGHT;

  const layout: RichTextLayout = { lines, height };
  if (richCache.size > CACHE_LIMIT) richCache.clear();
  richCache.set(key, layout);
  return layout;
}
