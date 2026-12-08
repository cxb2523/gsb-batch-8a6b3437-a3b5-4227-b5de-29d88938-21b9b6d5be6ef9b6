<script lang="ts">
  import { tick } from "svelte";
  import { IconCheck } from "@tabler/icons-svelte";
  import {
    libraryDialog,
    moveNotebooks,
    renameFolder,
    renameNotebook,
    saveToLibrary,
    setNotebookTags,
    shareNotebook,
  } from "#lib/library/actions.svelte.ts";
  import { formatPageRanges, parsePageRanges } from "#lib/editor/import/pageRanges.ts";
  import { sessionAssets } from "#lib/editor/assets.ts";
  import PagePickerGrid from "./PagePickerGrid.svelte";
  import Switch from "./Switch.svelte";
  import { allTags } from "#lib/library/tags.ts";
  import { fsStore } from "#lib/state/fsStore.svelte.ts";
  import TagInput from "./TagInput.svelte";
  import FolderPicker from "./FolderPicker.svelte";
  import Overlay from "./Overlay.svelte";

  /*
   * The dialogs behind the notebook context menu: rename a notebook, move it
   * to a folder, rename a folder. Enter confirms, Escape cancels.
   */
  const d = $derived(libraryDialog.current);

  let text = $state("");
  let folder = $state<string | null>(null);
  let tags = $state<string[]>([]);
  let input = $state<HTMLInputElement>();
  let busy = $state(false);

  // Share: what the copy leaves out, and which pages it has.
  let strip = $state({ folder: true, tags: true, timestamps: false, bookmarks: false, regions: false });
  let allPages = $state(true);
  let pickedIds = $state<string[]>([]);
  let rangeDraft = $state<string>();
  const sharePages = $derived(d?.kind === "share" ? d.tab.note.content.pages : []);
  const shareAssets = $derived(d?.kind === "share" ? sessionAssets(d.tab.assets) : undefined);
  const pageCount = $derived(sharePages.length);
  const pickedNumbers = $derived(
    sharePages.flatMap((p, i) => (pickedIds.includes(p.id) ? [i + 1] : [])),
  );
  const rangeValid = $derived(
    rangeDraft === undefined || rangeDraft.trim() === "" || parsePageRanges(rangeDraft, pageCount) !== null,
  );

  function setPickedIds(next: string[]) {
    rangeDraft = undefined;
    pickedIds = next;
  }

  function typeShareRange(val: string) {
    rangeDraft = val;
    const nums = parsePageRanges(val, pageCount);
    if (nums) pickedIds = nums.map((n) => sharePages[n - 1].id);
    else if (val.trim() === "") pickedIds = [];
  }

  // Prefill when a dialog opens, and select the text so typing replaces it.
  $effect(() => {
    if (!d) return;
    if (d.kind === "rename") text = d.file.title;
    else if (d.kind === "renameFolder") text = d.folder;
    else if (d.kind === "tags") tags = [...d.file.tags];
    else if (d.kind === "saveToLibrary") {
      text = d.tab.note.meta.title;
      folder = d.tab.note.meta.folder;
      tags = [...d.tab.note.meta.tags];
    } else if (d.kind === "share") {
      allPages = true;
      rangeDraft = undefined;
      pickedIds = d.tab.note.content.pages.map((p) => p.id);
    } else folder = d.files[0]?.folder ?? null;
    tick().then(() => input?.select());
  });

  const close = () => (libraryDialog.current = undefined);

  async function confirm() {
    if (!d || busy) return;
    busy = true;
    try {
      if (d.kind === "rename") await renameNotebook(d.file, text);
      else if (d.kind === "move") await moveNotebooks(d.files, folder);
      else if (d.kind === "tags") await setNotebookTags(d.file, tags);
      else if (d.kind === "saveToLibrary") {
        if (!(await saveToLibrary(d.tab, { title: text, folder, tags }))) return;
      } else if (d.kind === "share") {
        const ids = allPages ? undefined : pickedIds;
        if (!(await shareNotebook(d.tab, { ...strip, pages: ids }))) return;
      } else {
        const to = text.split("/").map((s) => s.trim()).filter(Boolean).join("/");
        if (to && to !== d.folder) await renameFolder(d.folder, to);
      }
      close();
    } finally {
      busy = false;
    }
  }

  const titles = {
    rename: "Rename notebook",
    move: "Move to folder",
    tags: "Tags",
    renameFolder: "Rename folder",
    saveToLibrary: "Save to library",
    share: "Share notebook",
  } as const;

  const confirmLabel = $derived(
    !d
      ? ""
      : d.kind === "move"
        ? "Move"
        : d.kind === "tags"
          ? "Save"
          : d.kind === "saveToLibrary"
            ? "Save to library"
            : d.kind === "share"
              ? "Save copy…"
              : "Rename",
  );
  const canConfirm = $derived(
    !d
      ? false
      : d.kind === "share"
        ? allPages || (rangeValid && pickedIds.length > 0)
        : d.kind === "move" || d.kind === "tags" || !!text.trim(),
  );
</script>

<Overlay visible={!!d} closeCb={close} title={d ? titles[d.kind] : ""} minHeight>
  {#if d}
    <form
      class="flex flex-col gap-4"
      onsubmit={(e) => {
        e.preventDefault();
        confirm();
      }}
    >
      {#if d.kind === "saveToLibrary"}
        <p class="text-content-2">
          This notebook is a file outside your library, so it is not on Home
          or in search. A copy goes into your library and this tab continues
          with it; the original file stays where it is.
        </p>
        <input
          bind:this={input}
          bind:value={text}
          class="h-12 px-3 rounded-xl bg-base-3 text-lg focus:outline-none focus:ring-2 focus:ring-primary"
          aria-label="Notebook name"
          autocomplete="off"
        />
        <FolderPicker id="library-folder" bind:value={folder} />
        <TagInput
          id="library-tags"
          {tags}
          suggestions={allTags(fsStore.store.allFiles)}
          onChange={(t) => (tags = t)}
        />
      {:else if d.kind === "share"}
        <p class="text-content-2">
          Saves a copy of <span class="font-semibold text-content-1">{d.tab.note.meta.title}</span> to
          send to someone. It gets its own identity and opens on the first page;
          your notebook is not changed.
        </p>
        <div class="flex flex-col gap-3">
          <Switch id="share-folder" label="Leave out the folder" checked={strip.folder} onChange={(v) => { strip.folder = v; }} />
          <Switch id="share-tags" label="Leave out the tags" checked={strip.tags} onChange={(v) => { strip.tags = v; }} />
          <Switch
            id="share-dates"
            label="Leave out dates"
            description="When the notebook and its pages were created and edited."
            checked={strip.timestamps}
            onChange={(v) => { strip.timestamps = v; }}
          />
          <Switch id="share-bookmarks" label="Leave out bookmarks" checked={strip.bookmarks} onChange={(v) => { strip.bookmarks = v; }} />
          <Switch id="share-regions" label="Leave out export regions" checked={strip.regions} onChange={(v) => { strip.regions = v; }} />
          <Switch
            id="share-all-pages"
            label="All {pageCount} pages"
            description="Off: share only some pages, with only their images."
            checked={allPages}
            onChange={(v) => { allPages = v; }}
          />
          {#if !allPages && pageCount > 1}
            <div class="flex flex-col gap-3">
              <div class="flex flex-row gap-2">
                <input
                  value={rangeDraft ?? formatPageRanges(pickedNumbers)}
                  oninput={(e) => typeShareRange(e.currentTarget.value)}
                  onblur={() => {
                    if (rangeValid) rangeDraft = undefined;
                  }}
                  class={[
                    "flex-1 min-w-0 h-11 px-3 rounded-xl bg-base-3 focus:outline-none focus:ring-2",
                    rangeValid ? "focus:ring-primary" : "ring-2 ring-destructive",
                  ]}
                  placeholder="e.g. 1-3, 7"
                  aria-label="Pages to share"
                  aria-invalid={!rangeValid}
                  autocomplete="off"
                />
                <button
                  type="button"
                  class="h-11 px-3 rounded-xl border-2 border-content-1/10 text-content-2 hover:text-content-1 hover:bg-overlay/30 font-semibold active:scale-95 transition-all"
                  onclick={() => setPickedIds(sharePages.map((p) => p.id))}
                >
                  All
                </button>
                <button
                  type="button"
                  class="h-11 px-3 rounded-xl border-2 border-content-1/10 text-content-2 hover:text-content-1 hover:bg-overlay/30 font-semibold active:scale-95 transition-all"
                  onclick={() => setPickedIds([])}
                >
                  None
                </button>
              </div>
              <div class="max-h-72 overflow-y-auto p-3 rounded-xl bg-base-1/60 border border-content-1/10">
                <PagePickerGrid
                  pages={sharePages}
                  selected={pickedIds}
                  onChange={setPickedIds}
                  assets={shareAssets}
                  compact
                />
              </div>
            </div>
          {/if}
        </div>
      {:else if d.kind === "move"}
        <p class="text-content-2">
          {#if d.files.length === 1}
            Where should <span class="font-semibold text-content-1">{d.files[0].title}</span> go?
          {:else}
            Where should these <span class="font-semibold text-content-1">{d.files.length} notebooks</span> go?
          {/if}
        </p>
        <FolderPicker id="move-folder" bind:value={folder} />
      {:else if d.kind === "tags"}
        <p class="text-content-2">
          Tags for <span class="font-semibold text-content-1">{d.file.title}</span>, to find and
          filter it on the dashboard and in search (Ctrl+K).
        </p>
        <TagInput
          id="notebook-tags"
          {tags}
          suggestions={allTags(fsStore.store.allFiles)}
          onChange={(t) => (tags = t)}
        />
      {:else}
        {#if d.kind === "renameFolder"}
          <p class="text-content-2">
            Every notebook in this folder moves along. Use slashes to nest it,
            like <span class="font-mono">Uni/Physics</span>.
          </p>
        {/if}
        <input
          bind:this={input}
          bind:value={text}
          class="h-12 px-3 rounded-xl bg-base-3 text-lg focus:outline-none focus:ring-2 focus:ring-primary"
          aria-label={d.kind === "rename" ? "Notebook name" : "Folder path"}
          autocomplete="off"
        />
      {/if}
      <div class="flex flex-row justify-end gap-2">
        <button
          type="button"
          class="h-11 px-4 rounded-xl text-content-2 hover:bg-overlay/30 active:scale-95 transition-all"
          onclick={close}
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy || !canConfirm}
          class="h-11 px-4 flex flex-row gap-2 items-center rounded-xl border-2 border-success text-success hover:bg-success hover:text-success-content font-semibold active:scale-95 transition-all disabled:opacity-40 disabled:pointer-events-none"
        >
          <IconCheck size={20} />
          {confirmLabel}
        </button>
      </div>
    </form>
  {/if}
</Overlay>
