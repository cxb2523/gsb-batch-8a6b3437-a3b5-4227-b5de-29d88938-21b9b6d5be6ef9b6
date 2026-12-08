<script lang="ts">
  import { untrack } from "svelte";
  import { contentManager } from "#lib/state/contentManager.svelte.ts";
  import { canvasManager } from "./state/canvasManager.svelte";
  import { textEditor, type InlineFormat, type TextDraft } from "./state/textEditor.svelte";
  import { resolveFontFamily, TEXT_FONT_FAMILY, TEXT_LINE_HEIGHT } from "./text";
  import { domToRichText, hydrateRichDom, isSafeCssValue, querySelectionStyle } from "./richDom";

  let el = $state<HTMLDivElement>();
  const zoom = $derived(contentManager.zoom);
  const d = $derived(textEditor.draft);
  const pos = $derived(d ? canvasManager.translateToAbsolute(d) : undefined);

  /** Tracks which draft instance has been hydrated into `el.innerHTML`. */
  let hydratedDraft: TextDraft | undefined;

  function syncFromDom() {
    if (!el || !textEditor.draft) return;
    const { text, runs } = domToRichText(el, {
      color: textEditor.draft.color,
      fontSize: textEditor.draft.fontSize,
      fontFamily: textEditor.draft.fontFamily,
    });
    textEditor.draft.text = text;
    textEditor.draft.runs = runs;
    textEditor.activeStyle = querySelectionStyle(el);
  }

  function hasNonCollapsedSelection(): Range | null {
    if (!el) return null;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    const range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return null;
    return range;
  }

  function wrapSelectionSpan(
    configure: (span: HTMLSpanElement) => void,
    clearDescendant: (child: HTMLElement) => void,
  ): boolean {
    const range = hasNonCollapsedSelection();
    if (!range || !el) return false;
    if (document.activeElement !== el) el.focus();
    const span = document.createElement("span");
    configure(span);
    const fragment = range.cloneContents();
    for (const child of fragment.querySelectorAll<HTMLElement>("*")) {
      clearDescendant(child);
    }
    span.appendChild(fragment);
    const marker = `rn-fmt-${Math.random().toString(36).slice(2)}`;
    span.setAttribute("data-rn-marker", marker);
    // Insert via execCommand so the formatting change is recorded in the text box's own undo stack.
    const inserted = document.execCommand("insertHTML", false, span.outerHTML);
    if (!inserted) {
      span.removeAttribute("data-rn-marker");
      range.deleteContents();
      range.insertNode(span);
    }
    const targets = [...el.querySelectorAll<HTMLElement>(`[data-rn-marker="${marker}"]`)];
    if (targets.length === 0 && !inserted) targets.push(span);
    for (const node of targets) node.removeAttribute("data-rn-marker");
    if (targets.length > 0) {
      const sel = window.getSelection();
      if (sel) {
        const next = document.createRange();
        next.setStartBefore(targets[0]);
        next.setEndAfter(targets[targets.length - 1]);
        sel.removeAllRanges();
        sel.addRange(next);
      }
    }
    syncFromDom();
    return true;
  }

  function execFormat(fmt: InlineFormat) {
    if (!el || !textEditor.draft) return;
    if (document.activeElement !== el) el.focus();
    const cmd = fmt === "strikethrough" ? "strikeThrough" : fmt;
    document.execCommand(cmd, false);
    syncFromDom();
  }

  // Register bridge so Toolbar buttons can format the active selection.
  $effect(() => {
    if (!d) {
      textEditor.registerBridge(undefined);
      hydratedDraft = undefined;
      return;
    }
    textEditor.registerBridge({
      toggleFormat: execFormat,
      applyColor(color: string) {
        return wrapSelectionSpan(
          (span) => {
            span.dataset.color = color;
            span.style.color = canvasManager.inkShown(color);
          },
          (child) => {
            delete child.dataset.color;
            child.style.removeProperty("color");
          },
        );
      },
      applyFontSize(size: number) {
        return wrapSelectionSpan(
          (span) => {
            span.dataset.fontSize = String(size);
            span.style.fontSize = `${size * contentManager.zoom}px`;
          },
          (child) => {
            delete child.dataset.fontSize;
            child.style.removeProperty("font-size");
          },
        );
      },
      applyFontFamily(family: string) {
        return wrapSelectionSpan(
          (span) => {
            span.dataset.fontFamily = family;
            span.style.fontFamily = resolveFontFamily(family);
          },
          (child) => {
            delete child.dataset.fontFamily;
            child.style.removeProperty("font-family");
          },
        );
      },
    });
    return () => textEditor.registerBridge(undefined);
  });

  // Hydrate contenteditable DOM when a new draft opens and focus at the end.
  $effect(() => {
    if (!d || !el || hydratedDraft === d) return;
    hydratedDraft = d;
    const initialZoom = untrack(() => contentManager.zoom);
    hydrateRichDom(
      el,
      d.text,
      d.runs,
      { color: d.color, fontSize: d.fontSize, fontFamily: d.fontFamily },
      initialZoom,
      (c) => canvasManager.inkShown(c),
    );
    el.focus();
    const sel = window.getSelection();
    if (sel) {
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    textEditor.activeStyle = querySelectionStyle(el);
  });

  // Keep inline font-size spans scaled with zoom while editing.
  $effect(() => {
    const z = zoom;
    if (!el || !d) return;
    for (const span of el.querySelectorAll<HTMLElement>("[data-font-size]")) {
      const sz = Number(span.dataset.fontSize);
      if (Number.isFinite(sz) && sz > 0) span.style.fontSize = `${sz * z}px`;
    }
  });

  // Keep inline coloured spans adapted when dark-paper mode changes while editing.
  $effect(() => {
    if (!el || !d) return;
    // Touch reactive ink adaptation so this re-runs on theme/paper changes.
    void canvasManager.inkShown(d.color);
    for (const span of el.querySelectorAll<HTMLElement>("[data-color]")) {
      if (span.dataset.color) span.style.color = canvasManager.inkShown(span.dataset.color);
    }
  });

  // Track caret/selection changes so toolbar toggles stay in sync.
  $effect(() => {
    if (!d || !el) return;
    const node = el;
    const onSelectionChange = () => {
      if (document.activeElement === node) {
        textEditor.activeStyle = querySelectionStyle(node);
      }
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  });

  // Drag the right edge to change the wrap width.
  let resizing: { startX: number; startY: number; startWidth: number } | undefined;
  function resizeStart(e: PointerEvent) {
    if (!d) return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    resizing = { startX: e.clientX, startY: e.clientY, startWidth: d.width };
  }
  function resizeMove(e: PointerEvent) {
    if (!resizing || !textEditor.draft) return;
    const r = textEditor.draft.rotation ?? 0;
    const delta =
      (e.clientX - resizing.startX) * Math.cos(r) +
      (e.clientY - resizing.startY) * Math.sin(r);
    textEditor.draft.width = Math.max(40, resizing.startWidth + delta / zoom);
  }
</script>

{#if d && pos}
  <div
    data-ui="true"
    class="absolute"
    style="left: {pos.x}px; top: {pos.y}px; width: {d.width * zoom}px;{d.rotation ? ` transform: rotate(${d.rotation}rad); transform-origin: center;` : ''}"
  >
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      bind:this={el}
      contenteditable="true"
      role="textbox"
      aria-multiline="true"
      aria-label="Edit text"
      tabindex="0"
      spellcheck="true"
      data-placeholder="Type…"
      class="block w-full min-h-[1.35em] bg-transparent p-0 m-0 border-0 outline-1 outline-dashed outline-primary/70 outline-offset-4 empty:before:content-[attr(data-placeholder)] empty:before:opacity-40 empty:before:pointer-events-none"
      style:font-family={isSafeCssValue(resolveFontFamily(d.fontFamily)) ? resolveFontFamily(d.fontFamily) : TEXT_FONT_FAMILY}
      style:font-size="{d.fontSize * zoom}px"
      style:line-height={TEXT_LINE_HEIGHT}
      style:color={isSafeCssValue(canvasManager.inkShown(d.color)) ? canvasManager.inkShown(d.color) : undefined}
      style:text-align={d.align}
      style:white-space="pre-wrap"
      style:overflow-wrap="anywhere"
      oninput={syncFromDom}
      onpaste={(e) => {
        e.preventDefault();
        const plain = e.clipboardData?.getData("text/plain") ?? "";
        if (plain) document.execCommand("insertText", false, plain);
        syncFromDom();
      }}
      onblur={() => {
        syncFromDom();
        textEditor.commit();
      }}
      onkeydown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          el?.blur();
          return;
        }
        if (e.ctrlKey || e.metaKey) {
          const k = e.key.toLowerCase();
          if (k === "b") {
            e.preventDefault();
            e.stopPropagation();
            execFormat("bold");
            return;
          }
          if (k === "i") {
            e.preventDefault();
            e.stopPropagation();
            execFormat("italic");
            return;
          }
          if (k === "u") {
            e.preventDefault();
            e.stopPropagation();
            execFormat("underline");
            return;
          }
          if (e.shiftKey && k === "x") {
            e.preventDefault();
            e.stopPropagation();
            execFormat("strikethrough");
            return;
          }
          // Ctrl+Z/Y should undo typing, not the canvas.
          if (k === "z" || k === "y") e.stopPropagation();
        }
      }}
    ></div>
    <!-- Width handle: wide enough to hit with a finger. -->
    <button
      type="button"
      tabindex="-1"
      aria-label="Resize text box"
      class="absolute top-0 -right-5 w-6 h-full flex items-center justify-center cursor-ew-resize touch-none"
      onmousedown={(e) => e.preventDefault()}
      onpointerdown={resizeStart}
      onpointermove={resizeMove}
      onpointerup={() => (resizing = undefined)}
      onpointercancel={() => (resizing = undefined)}
    >
      <span class="w-1.5 h-6 rounded-full bg-primary/80"></span>
    </button>
  </div>
{/if}
