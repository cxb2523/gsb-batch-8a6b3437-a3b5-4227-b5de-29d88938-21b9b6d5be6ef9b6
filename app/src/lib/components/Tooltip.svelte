<script lang="ts">
  import { onMount, tick } from "svelte";
  import { fade } from "svelte/transition";
  import { placeTooltip, splitShortcut } from "#lib/util/tooltip.ts";

  /*
   * Global delegated tooltip: intercepts native `title` attributes on hover
   * (mouse/pen) or keyboard focus-visible and renders a styled floating pill.
   * Restores `title` on leave so reactive Svelte updates stay in sync and
   * accessibility/lint rules (`title` + `aria-label`) keep working unchanged.
   */

  const DELAY_MS = 350;
  const WARM_DELAY_MS = 80;
  const WARM_WINDOW_MS = 300;

  let activeEl: HTMLElement | null = null;
  let observer: MutationObserver | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastHiddenAt = -Infinity;

  let visible = $state(false);
  let text = $state("");
  let x = $state(0);
  let y = $state(0);
  let tipEl = $state<HTMLDivElement>();

  const parts = $derived(splitShortcut(text));

  function restoreTitle(el: HTMLElement | null) {
    if (!el) return;
    observer?.disconnect();
    observer = null;
    const orig = el.dataset.tooltipOrig;
    if (orig !== undefined) {
      if (!el.hasAttribute("title")) el.setAttribute("title", orig);
      delete el.dataset.tooltipOrig;
    }
  }

  function suppressTitle(el: HTMLElement): string {
    const raw = el.getAttribute("title");
    if (raw !== null) {
      el.dataset.tooltipOrig = raw;
      el.removeAttribute("title");
      return raw;
    }
    return el.dataset.tooltipOrig ?? el.getAttribute("data-tooltip") ?? "";
  }

  async function reposition() {
    if (!visible || !activeEl) return;
    await tick();
    if (!visible || !activeEl || !tipEl) return;
    if (!activeEl.isConnected) {
      hide(false);
      return;
    }
    const anchor = activeEl.getBoundingClientRect();
    const tip = tipEl.getBoundingClientRect();
    const pos = placeTooltip(anchor, tip, {
      width: window.innerWidth,
      height: window.innerHeight,
    });
    x = pos.x;
    y = pos.y;
  }

  function hide(recordWarm = true) {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (visible && recordWarm) lastHiddenAt = performance.now();
    visible = false;
    restoreTitle(activeEl);
    activeEl = null;
  }

  function attach(el: HTMLElement, immediate = false) {
    if (el === activeEl) return;
    hide(true);

    const content = suppressTitle(el).trim();
    if (!content) {
      restoreTitle(el);
      return;
    }

    activeEl = el;
    text = content;

    observer = new MutationObserver(() => {
      if (!activeEl) return;
      const updated = activeEl.getAttribute("title");
      if (updated === null) return;
      activeEl.dataset.tooltipOrig = updated;
      activeEl.removeAttribute("title");
      const trimmed = updated.trim();
      if (!trimmed) {
        hide(false);
      } else {
        text = trimmed;
        reposition();
      }
    });
    observer.observe(el, { attributes: true, attributeFilter: ["title"] });

    const warm = performance.now() - lastHiddenAt <= WARM_WINDOW_MS;
    const delay = immediate ? 0 : warm ? WARM_DELAY_MS : DELAY_MS;

    const show = () => {
      if (activeEl !== el) return;
      if (!el.isConnected) {
        hide(false);
        return;
      }
      visible = true;
      reposition();
    };

    if (delay === 0) show();
    else timer = setTimeout(show, delay);
  }

  function findTooltipHost(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element)) return null;
    return target.closest<HTMLElement>(
      "[title]:not([title='']), [data-tooltip-orig]:not([data-tooltip-orig='']), [data-tooltip]:not([data-tooltip=''])",
    );
  }

  onMount(() => {
    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const host = findTooltipHost(e.target);
      if (host) attach(host);
    };

    const onPointerOut = (e: PointerEvent) => {
      if (!activeEl) return;
      const related = e.relatedTarget instanceof Node ? e.relatedTarget : null;
      if (related && activeEl.contains(related)) return;
      hide(true);
    };

    const onFocusIn = (e: FocusEvent) => {
      if (!(e.target instanceof HTMLElement)) return;
      if (!e.target.matches(":focus-visible")) return;
      const host = findTooltipHost(e.target);
      if (host) attach(host, true);
    };

    const onFocusOut = () => hide(false);
    const onDismiss = () => hide(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide(false);
    };

    document.addEventListener("pointerover", onPointerOver, true);
    document.addEventListener("pointerout", onPointerOut, true);
    document.addEventListener("pointerdown", onDismiss, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("scroll", onDismiss, true);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onDismiss);

    return () => {
      hide(false);
      document.removeEventListener("pointerover", onPointerOver, true);
      document.removeEventListener("pointerout", onPointerOut, true);
      document.removeEventListener("pointerdown", onDismiss, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("scroll", onDismiss, true);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onDismiss);
    };
  });
</script>

{#if visible && text}
  <div
    bind:this={tipEl}
    role="tooltip"
    transition:fade={{ duration: 90 }}
    class="fixed z-[120] pointer-events-none select-none max-w-64 px-2.5 py-1.5 rounded-lg bg-base-1/95 backdrop-blur-md text-content-1 text-xs font-medium shadow-lg border border-content-1/10 flex items-center gap-1.5 leading-snug"
    style="left: {x}px; top: {y}px;"
  >
    <span>{parts.label}</span>
    {#if parts.shortcut}
      <kbd class="px-1.5 py-0.5 rounded bg-base-2 text-content-3 font-mono text-[10px] leading-none shrink-0 border border-content-1/10">
        {parts.shortcut}
      </kbd>
    {/if}
  </div>
{/if}
