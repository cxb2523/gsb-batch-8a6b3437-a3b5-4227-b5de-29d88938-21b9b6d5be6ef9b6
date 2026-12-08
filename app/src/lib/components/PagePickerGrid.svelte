<script lang="ts">
  import { IconBookmark, IconCheck } from "@tabler/icons-svelte";
  import type { Assets } from "#lib/editor/assets.ts";
  import { groups } from "#lib/editor/sections.ts";
  import type { Page } from "#lib/tauri/bindings.ts";
  import PageThumbnail from "./PageThumbnail.svelte";

  /**
   * Reusable section-grouped thumbnail grid for picking one or more pages.
   * Tap a page to toggle it, or tap a section header to toggle the whole section.
   */
  let {
    pages,
    selected,
    onChange,
    assets,
    compact = false,
  }: {
    pages: Page[];
    selected: string[];
    onChange: (next: string[]) => void;
    assets?: Assets;
    compact?: boolean;
  } = $props();

  const pageGroups = $derived(groups(pages));
  const selectedSet = $derived(new Set(selected));

  function togglePage(id: string) {
    onChange(selectedSet.has(id) ? selected.filter((p) => p !== id) : [...selected, id]);
  }

  function toggleGroup(ids: string[]) {
    const all = ids.every((id) => selectedSet.has(id));
    onChange(all ? selected.filter((p) => !ids.includes(p)) : [...new Set([...selected, ...ids])]);
  }
</script>

<div class="flex flex-col gap-5">
  {#each pageGroups as g (g.start)}
    {@const ids = g.pages.map((p) => p.id)}
    {@const all = ids.every((id) => selectedSet.has(id))}
    <section class="flex flex-col gap-3">
      {#if g.section}
        <button
          type="button"
          class="self-start h-10 px-3 rounded-xl flex flex-row items-center gap-2 font-semibold hover:bg-overlay/30 active:scale-95 transition-all"
          onclick={() => toggleGroup(ids)}
          aria-pressed={all}
          title={all ? "Leave out this section" : "Pick all pages of this section"}
        >
          <span
            class={[
              "w-5 h-5 rounded-md grid place-items-center border-2",
              all ? "bg-primary border-primary text-base-1" : "border-content-3",
            ]}
          >
            {#if all}<IconCheck size={14} stroke={3} />{/if}
          </span>
          <IconBookmark size={18} class="text-content-3" />
          {g.section.name}
        </button>
      {/if}
      <div
        class={[
          "grid gap-3",
          compact
            ? "grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))]"
            : "grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] gap-4",
        ]}
      >
        {#each g.pages as p, k (p.id)}
          {@const on = selectedSet.has(p.id)}
          <button
            type="button"
            class="flex flex-col gap-1.5 text-left active:scale-[0.98] transition-transform"
            onclick={() => togglePage(p.id)}
            aria-pressed={on}
            aria-label="Page {g.start + k + 1}: {p.name}"
          >
            <div
              class={[
                "relative rounded-sm shadow-lg ring-offset-2 ring-offset-base-3 transition-all",
                on ? "ring-4 ring-primary" : "opacity-50 hover:opacity-80",
              ]}
            >
              <PageThumbnail page={p} {assets} maxSize={compact ? 180 : 240} />
              <span
                class={[
                  "absolute top-2 right-2 rounded-full grid place-items-center border-2 shadow",
                  compact ? "w-6 h-6" : "w-7 h-7",
                  on ? "bg-primary border-primary text-base-1" : "bg-base-1/80 border-content-3",
                ]}
              >
                {#if on}<IconCheck size={compact ? 14 : 16} stroke={3} />{/if}
              </span>
            </div>
            <span class="text-xs text-content-3 truncate">{g.start + k + 1} · {p.name}</span>
          </button>
        {/each}
      </div>
    </section>
  {/each}
</div>
