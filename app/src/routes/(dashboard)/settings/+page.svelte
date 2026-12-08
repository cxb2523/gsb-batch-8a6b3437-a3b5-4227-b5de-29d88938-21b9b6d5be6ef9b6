<script lang="ts">
  import {
    IconAppWindow,
    IconDeviceFloppy,
    IconFileText,
    IconInfoCircle,
    IconPointer,
    IconPresentation,
    IconSearch,
    IconX,
  } from "@tabler/icons-svelte";
  import { replaceState } from "$app/navigation";
  import { page } from "$app/state";
  import { onMount, tick } from "svelte";
  import Switch from "#lib/components/Switch.svelte";
  import AboutSettings from "#lib/components/settings/AboutSettings.svelte";
  import PenSettings from "#lib/components/settings/PenSettings.svelte";
  import PluginsSettings from "#lib/components/settings/PluginsSettings.svelte";
  import {
    SETTINGS_CATEGORIES,
    SETTINGS_JUMP_EVENT,
    type SettingsCategoryId,
  } from "#lib/library/settingsCategories.ts";
  import { matchesSetting, pickActiveCategory, type SectionMetric } from "#lib/library/settingsSearch.ts";
  import { settingsStore, updateSettings } from "#lib/state/settingsStore.svelte.ts";
  import { titleBar } from "#lib/state/titleBar.svelte.ts";

  const RETENTION_OPTIONS: { days: number; label: string }[] = [
    { days: 7, label: "7 days" },
    { days: 30, label: "30 days" },
    { days: 90, label: "90 days" },
    { days: 365, label: "1 year" },
    { days: 0, label: "Forever" },
  ];

  let query = $state("");
  let activeId = $state<SettingsCategoryId>("pen");
  let container = $state<HTMLDivElement>();
  let ignoreScrollUntil = 0;
  let syncedHash = "";
  let syncActive: (() => void) | null = null;

  let penHasMatch = $state(true);
  let pluginsHasMatch = $state(true);
  let aboutHasMatch = $state(true);

  // Editing
  const showTransformAnywhere = $derived(
    matchesSetting(
      query,
      "Editing",
      "Move selections from anywhere",
      "With something selected, drag anywhere on the page to move it, and use two fingers to scale and rotate it instead of the view. A tap outside the selection still deselects. Text and images stay upright when rotated.",
    ),
  );
  const showShapeSnap = $derived(
    matchesSetting(
      query,
      "Editing",
      "Hold to draw shapes",
      "Draw a line, rectangle, triangle, circle or ellipse and keep the pen still at the end: it turns into a clean shape. A line's end then follows the pen until you lift it. Small strokes, like handwriting, never change.",
    ),
  );
  const showRulerGrid = $derived(
    matchesSetting(
      query,
      "Editing",
      "Ruler follows the grid",
      "On grid and dot paper, the ruler counts grid boxes instead of centimetres and snaps onto the grid lines when level or upright, so lines drawn along it lie on the grid. On other paper it measures in centimetres.",
    ),
  );
  const showAttachmentsLayer = $derived(
    matchesSetting(
      query,
      "Editing",
      "Put attachments on their own layer",
      "Inserted images and PDF pages placed onto a page go onto a dedicated \"Attachments\" layer below the Background pattern layer instead of the active layer, so ruling can sit above them and ink stays separate.",
    ),
  );
  const editingHasMatch = $derived(
    showTransformAnywhere || showShapeSnap || showRulerGrid || showAttachmentsLayer,
  );

  // Pages
  const showLastPage = $derived(
    matchesSetting(
      query,
      "Pages",
      "New pages copy the current page",
      "A new page gets the size, paper and colour of the page you are on. Turn this off to always start from a blank A4 page.",
    ),
  );
  const showPageDates = $derived(
    matchesSetting(
      query,
      "Pages",
      "Show the date on pages",
      "Writes the day and time each page was added in its top right margin, to date your lectures. Also in exports, thumbnails and the presenter view. You can edit or set any page's date in Page setup.",
    ),
  );
  const showDarkPages = $derived(
    matchesSetting(
      query,
      "Pages",
      "Dark pages",
      "Shows light pages dark while you work, e.g. in a dim lecture hall: white paper turns dark grey, imported PDF pages are inverted, and dark ink is shown light. Your notes keep their colours: exports, thumbnails and the presenter view are unchanged. Ink that is hard to read on dark paper is always shown lighter.",
    ),
  );
  const pagesHasMatch = $derived(showLastPage || showPageDates || showDarkPages);

  // Saving
  const showAutosave = $derived(
    matchesSetting(
      query,
      "Saving",
      "Save automatically",
      "autosave Saves open notes a moment after you stop writing. New notes are saved into your notebooks folder. Turn this off to save only with Ctrl+S or the save button on the tab.",
    ),
  );
  const showPromptExternal = $derived(
    matchesSetting(
      query,
      "Saving",
      "Offer to save external notebooks to the library",
      "When you open a .rnpf file from outside your library (e.g. Downloads, drag and drop, or Open with), open the “Save to library…” dialog right away. Off: show a banner in the editor instead.",
    ),
  );
  const showVersionHistory = $derived(
    matchesSetting(
      query,
      "Saving",
      "Keep earlier versions",
      "Saves periodic backups of a note before overwriting it, so you can restore an earlier copy from Version history. Keep versions for retention days forever",
    ),
  );
  const savingHasMatch = $derived(showAutosave || showPromptExternal || showVersionHistory);

  // Window
  const windowHasMatch = $derived(
    matchesSetting(
      query,
      "Window",
      "Use the system title bar",
      "Show your operating system's title bar above the tabs instead of putting the window buttons into the tab bar. Useful with tiling window managers, or if moving and resizing the window misbehaves.",
    ),
  );

  // Presenting
  const presentingHasMatch = $derived(
    matchesSetting(
      query,
      "Presenting",
      "Full screen on a second display",
      "Presenter mode (F5) fills your second display. Turn this off to open it as a maximized window there instead, e.g. to keep the taskbar. Without a second display it always opens as a window behind the editor.",
    ),
  );

  const sectionMatches = $derived<Record<SettingsCategoryId, boolean>>({
    pen: penHasMatch,
    editing: editingHasMatch,
    pages: pagesHasMatch,
    saving: savingHasMatch,
    window: windowHasMatch,
    presenting: presentingHasMatch,
    plugins: pluginsHasMatch,
    about: aboutHasMatch,
  });

  const anyMatch = $derived(Object.values(sectionMatches).some(Boolean));

  function isCategoryId(s: string): s is SettingsCategoryId {
    return SETTINGS_CATEGORIES.some((c) => c.id === s);
  }

  async function jumpTo(id: SettingsCategoryId, behavior: ScrollBehavior = "smooth", syncHash = false) {
    ignoreScrollUntil = Date.now() + (behavior === "smooth" ? 600 : 100);
    if (!sectionMatches[id]) {
      query = "";
      await tick();
    }
    activeId = id;
    if (syncHash && page.url.hash !== `#${id}`) {
      syncedHash = id;
      replaceState(`#${id}`, page.state);
    }
    document.getElementById(id)?.scrollIntoView({ behavior, block: "start" });
  }

  // Keep the sidebar highlight in sync with the visible sections as the filter changes.
  let prevQuery = "";
  $effect(() => {
    const q = query;
    const changed = q !== prevQuery;
    prevQuery = q;
    if (!sectionMatches[activeId]) {
      const first = SETTINGS_CATEGORIES.find((c) => sectionMatches[c.id]);
      if (first) activeId = first.id;
      return;
    }
    if (changed) void tick().then(() => syncActive?.());
  });

  // Follow `#section` navigation from QuickOpen or the dashboard update banner.
  let initializedHash = false;
  $effect(() => {
    const hash = page.url.hash.replace(/^#/, "");
    const behavior: ScrollBehavior = initializedHash ? "smooth" : "instant";
    initializedHash = true;
    if (hash && hash === syncedHash) {
      syncedHash = "";
      return;
    }
    syncedHash = "";
    if (!hash || !isCategoryId(hash)) return;
    void tick().then(() => jumpTo(hash, behavior));
  });

  onMount(() => {
    const scroller = container?.closest<HTMLElement>(".overflow-y-auto");
    if (!scroller) return;

    const updateActive = () => {
      if (Date.now() < ignoreScrollUntil) return;
      const scrollerTop = scroller.getBoundingClientRect().top;
      const atBottom =
        scroller.scrollHeight > scroller.clientHeight + 16 &&
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 16;

      const metrics: SectionMetric<SettingsCategoryId>[] = [];
      for (const c of SETTINGS_CATEGORIES) {
        const el = document.getElementById(c.id);
        if (el) metrics.push({ id: c.id, offsetTop: el.getBoundingClientRect().top - scrollerTop });
      }
      const current = pickActiveCategory(metrics, { atBottom });
      if (current) activeId = current;
    };

    const onJump = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id === "string" && isCategoryId(id)) {
        void jumpTo(id, "smooth");
      }
    };

    syncActive = updateActive;
    scroller.addEventListener("scroll", updateActive, { passive: true });
    window.addEventListener(SETTINGS_JUMP_EVENT, onJump);
    if (!page.url.hash) updateActive();
    return () => {
      syncActive = null;
      scroller.removeEventListener("scroll", updateActive);
      window.removeEventListener(SETTINGS_JUMP_EVENT, onJump);
    };
  });
</script>

<div bind:this={container} class="flex flex-row gap-6 items-start">
  <nav class="flex flex-col gap-1 w-56 shrink-0 sticky top-0" aria-label="Settings categories">
    <h2 class="text-2xl font-semibold px-3 pb-2">Settings</h2>
    <div class="flex flex-row items-center gap-2 px-3 h-10 mb-2 rounded-xl bg-base-2 border border-content-1/10 focus-within:border-primary/60 transition-colors">
      <IconSearch size={18} class="text-content-3 shrink-0" />
      <input
        type="text"
        bind:value={query}
        placeholder="Search settings…"
        aria-label="Search settings"
        autocomplete="off"
        class="w-full min-w-0 bg-transparent text-sm focus:outline-none select-text"
        onkeydown={(e) => {
          if (e.key === "Escape" && query) {
            e.stopPropagation();
            query = "";
          }
        }}
      />
      {#if query}
        <button
          type="button"
          class="text-content-3 hover:text-content-1 transition-colors"
          title="Clear search"
          aria-label="Clear search"
          onclick={() => (query = "")}
        >
          <IconX size={16} />
        </button>
      {/if}
    </div>
    {#each SETTINGS_CATEGORIES as c (c.id)}
      {@const active = activeId === c.id && sectionMatches[c.id]}
      {@const dimmed = query.trim().length > 0 && !sectionMatches[c.id]}
      <a
        href="#{c.id}"
        onclick={(e) => {
          e.preventDefault();
          void jumpTo(c.id, "smooth", true);
        }}
        class={[
          "flex flex-row gap-3 items-center px-3 h-11 rounded-lg font-semibold transition-all active:scale-95",
          active ? "bg-primary text-base-1" : "text-content-2 hover:bg-overlay/30 hover:text-content-1",
          dimmed && "opacity-40",
        ]}
        aria-current={active ? "location" : undefined}
      >
        <c.icon size={20} />
        {c.label}
      </a>
    {/each}
  </nav>

  <div class="flex-1 min-w-0 flex flex-col gap-6 pb-8">
    <PenSettings {query} bind:hasMatch={penHasMatch} />

    {#if editingHasMatch}
      <section id="editing" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconPointer /> Editing
        </h3>
        <div class="flex gap-4 flex-col">
          {#if showTransformAnywhere}
            <Switch
              id="transform-anywhere"
              label="Move selections from anywhere"
              description="With something selected, drag anywhere on the page to move it, and use two fingers to scale and rotate it instead of the view. A tap outside the selection still deselects. Text and images stay upright when rotated."
              checked={settingsStore.store.transform_anywhere}
              onChange={(v) => updateSettings({ transform_anywhere: v })}
            />
          {/if}
          {#if showShapeSnap}
            <Switch
              id="shape-snap"
              label="Hold to draw shapes"
              description="Draw a line, rectangle, triangle, circle or ellipse and keep the pen still at the end: it turns into a clean shape. A line's end then follows the pen until you lift it. Small strokes, like handwriting, never change."
              checked={settingsStore.store.shape_snap}
              onChange={(v) => updateSettings({ shape_snap: v })}
            />
          {/if}
          {#if showRulerGrid}
            <Switch
              id="ruler-grid"
              label="Ruler follows the grid"
              description="On grid and dot paper, the ruler counts grid boxes instead of centimetres and snaps onto the grid lines when level or upright, so lines drawn along it lie on the grid. On other paper it measures in centimetres."
              checked={settingsStore.store.ruler_grid}
              onChange={(v) => updateSettings({ ruler_grid: v })}
            />
          {/if}
          {#if showAttachmentsLayer}
            <Switch
              id="attachments-own-layer"
              label="Put attachments on their own layer"
              description="Inserted images and PDF pages placed onto a page go onto a dedicated &quot;Attachments&quot; layer below the Background pattern layer instead of the active layer, so ruling can sit above them and ink stays separate."
              checked={settingsStore.store.attachments_own_layer}
              onChange={(v) => updateSettings({ attachments_own_layer: v })}
            />
          {/if}
        </div>
      </section>
    {/if}

    {#if pagesHasMatch}
      <section id="pages" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconFileText /> Pages
        </h3>
        <div class="flex gap-4 flex-col">
          {#if showLastPage}
            <Switch
              id="use-last-page-settings"
              label="New pages copy the current page"
              description="A new page gets the size, paper and colour of the page you are on. Turn this off to always start from a blank A4 page."
              checked={settingsStore.store.use_last_page_settings}
              onChange={(v) => updateSettings({ use_last_page_settings: v })}
            />
          {/if}
          {#if showPageDates}
            <Switch
              id="page-dates"
              label="Show the date on pages"
              description="Writes the day and time each page was added in its top right margin, to date your lectures. Also in exports, thumbnails and the presenter view. You can edit or set any page's date in Page setup."
              checked={settingsStore.store.page_dates}
              onChange={(v) => updateSettings({ page_dates: v })}
            />
          {/if}
          {#if showDarkPages}
            <Switch
              id="dark-pages"
              label="Dark pages"
              description="Shows light pages dark while you work, e.g. in a dim lecture hall: white paper turns dark grey, imported PDF pages are inverted, and dark ink is shown light. Your notes keep their colours: exports, thumbnails and the presenter view are unchanged. Ink that is hard to read on dark paper is always shown lighter."
              checked={settingsStore.store.dark_pages}
              onChange={(v) => updateSettings({ dark_pages: v })}
            />
          {/if}
        </div>
      </section>
    {/if}

    {#if savingHasMatch}
      <section id="saving" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconDeviceFloppy /> Saving
        </h3>
        <div class="flex gap-4 flex-col">
          {#if showAutosave}
            <Switch
              id="autosave"
              label="Save automatically"
              description="Saves open notes a moment after you stop writing. New notes are saved into your notebooks folder. Turn this off to save only with Ctrl+S or the save button on the tab."
              checked={settingsStore.store.autosave}
              onChange={(v) => updateSettings({ autosave: v })}
            />
          {/if}
          {#if showPromptExternal}
            <Switch
              id="prompt-save-external"
              label="Offer to save external notebooks to the library"
              description="When you open a .rnpf file from outside your library (e.g. Downloads, drag and drop, or Open with), open the “Save to library…” dialog right away. Off: show a banner in the editor instead."
              checked={settingsStore.store.prompt_save_external}
              onChange={(v) => updateSettings({ prompt_save_external: v })}
            />
          {/if}
          {#if showVersionHistory}
            <Switch
              id="version-history"
              label="Keep earlier versions"
              description="Saves periodic backups of a note before overwriting it, so you can restore an earlier copy from Version history."
              checked={settingsStore.store.version_history}
              onChange={(v) => updateSettings({ version_history: v })}
            />
            <div
              class={[
                "flex flex-col gap-2 pl-1 transition-opacity",
                !settingsStore.store.version_history && "opacity-45 pointer-events-none",
              ]}
            >
              <span class="text-sm font-semibold text-content-2">Keep versions for</span>
              <div class="flex flex-row flex-wrap gap-2" role="radiogroup" aria-label="Keep versions for">
                {#each RETENTION_OPTIONS as opt (opt.days)}
                  {@const active = settingsStore.store.version_history_days === opt.days}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={active}
                    class={[
                      "h-9 px-3 rounded-xl text-sm font-semibold active:scale-95 transition-all cursor-pointer",
                      active
                        ? "bg-primary text-base-1"
                        : "bg-base-1 text-content-2 hover:bg-overlay/30 hover:text-content-1",
                    ]}
                    onclick={() => updateSettings({ version_history_days: opt.days })}
                  >
                    {opt.label}
                  </button>
                {/each}
              </div>
              <p class="text-xs text-content-3">
                Thinned to hourly after an hour and daily after a day, within a per-note size budget.
              </p>
            </div>
          {/if}
        </div>
      </section>
    {/if}

    {#if windowHasMatch}
      <section id="window" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconAppWindow /> Window
        </h3>
        <div class="flex gap-4 flex-col">
          <Switch
            id="system-title-bar"
            label="Use the system title bar"
            description="Show your operating system's title bar above the tabs instead of putting the window buttons into the tab bar. Useful with tiling window managers, or if moving and resizing the window misbehaves."
            checked={settingsStore.store.system_title_bar}
            onChange={(v) => updateSettings({ system_title_bar: v })}
          />
          {#if titleBar.needsRestart}
            <p class="flex flex-row gap-2 items-center text-sm text-content-2 rounded-lg bg-primary/10 border border-primary/30 px-3 py-2">
              <IconInfoCircle size={18} class="shrink-0 text-primary" />
              Restart RedNotes Plus to apply this. On Linux the title bar can only be chosen when the window opens.
            </p>
          {/if}
        </div>
      </section>
    {/if}

    {#if presentingHasMatch}
      <section id="presenting" class="scroll-mt-4 flex flex-col gap-4 p-4 rounded-xl bg-base-2">
        <h3 class="text-xl flex flex-row gap-2 items-center font-semibold">
          <IconPresentation /> Presenting
        </h3>
        <div class="flex gap-4 flex-col">
          <Switch
            id="present-fullscreen"
            label="Full screen on a second display"
            description="Presenter mode (F5) fills your second display. Turn this off to open it as a maximized window there instead, e.g. to keep the taskbar. Without a second display it always opens as a window behind the editor."
            checked={settingsStore.store.present_fullscreen}
            onChange={(v) => updateSettings({ present_fullscreen: v })}
          />
        </div>
      </section>
    {/if}

    <PluginsSettings {query} bind:hasMatch={pluginsHasMatch} />
    <AboutSettings {query} bind:hasMatch={aboutHasMatch} />

    {#if !anyMatch}
      <div class="flex flex-col items-start gap-3 p-6 rounded-xl bg-base-2 text-content-2">
        <p>No settings match “{query.trim()}”.</p>
        <button
          type="button"
          class="h-10 px-4 rounded-xl bg-base-3 text-content-1 hover:bg-overlay/30 font-semibold active:scale-95 transition-all"
          onclick={() => (query = "")}
        >
          Clear search
        </button>
      </div>
    {/if}
  </div>
</div>
