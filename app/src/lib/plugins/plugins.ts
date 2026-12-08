import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { IconPuzzle } from "@tabler/icons-svelte";
import { commandRegistry, type CommandDef } from "#lib/commands/registry.svelte.ts";
import { isContentLayer } from "#lib/editor/layers.ts";
import { snapshotNote } from "#lib/editor/plain.svelte.ts";
import { sidebarItems, toolbarItems, type SidebarItem, type ToolbarItem } from "#lib/slots/slots.svelte.ts";
import { contentManager } from "#lib/state/contentManager.svelte.ts";
import { popupManager, type PopupType } from "#lib/state/popupManager.svelte.ts";
import { tabManager } from "#lib/state/tabManager.svelte.ts";
import { timeout } from "#lib/util/timeout.ts";
import { importers } from "./importers.svelte.ts";
import type { Importer } from "./importTypes.ts";
import { commands, events, type Block, type NoteData, type Page, type PluginInfo } from "#lib/tauri/bindings.ts";

/*
 * Loads enabled plugins into this window. Rust decides what is enabled
 * (`plugins.rs`: only after the user confirms in the consent window), so nothing
 * here can turn a plugin on; it only follows `enabled_plugins`.
 *
 * Everything a plugin registers goes through `api` and is tracked, so
 * disabling it removes its commands and buttons without a restart.
 */

type Unregister = () => void;
type WithoutIcon<T> = Omit<T, "icon">;

/** What a plugin's `activate(api)` receives. Version 1 facade. */
export interface PluginApi {
  apiVersion: 1;
  plugin: { id: string; name: string; version: string };
  /** A command for shortcuts and Quick Open; its id is prefixed with the plugin's. */
  registerCommand(def: WithoutIcon<CommandDef>): Unregister;
  registerSidebarItem(item: WithoutIcon<SidebarItem>): Unregister;
  registerToolbarItem(item: WithoutIcon<ToolbarItem>): Unregister;
  /**
   * Opens files of other apps as notebooks: by drag and drop, open dialog,
   * CLI / "Open with", and through "Import…". See `importTypes.ts`.
   */
  registerImporter(importer: Importer): Unregister;
  /** Safe read/write facade over the active notebook (snapshots + undoable transactions). */
  note: {
    current(): NoteData | null;
    currentPage(): Page | null;
    /** Appends blocks to the active unlocked content layer as one undo step, minting fresh ids. */
    addBlocks(blocks: Block[], label?: string): boolean;
  };
  /** Scoped JSON storage persisted at `<data>/plugins/<id>/data.json`. */
  storage: {
    get<T = unknown>(): Promise<T | null>;
    set(value: unknown): Promise<void>;
  };
  notify(message: string, type?: PopupType): void;
  /** Runs when the plugin is disabled or the window closes. */
  onUnload(fn: () => void): void;
}

interface Loaded {
  info: PluginInfo;
  dispose: () => void;
}

const loaded = new Map<string, Loaded>();
let base: string | undefined;

/** `rnplugin://localhost/`, or `http://rnplugin.localhost/` on Windows and Android. */
function schemeBase() {
  return (base ??= convertFileSrc("", "rnplugin"));
}

function makeApi(info: PluginInfo, disposers: (() => void)[]): PluginApi {
  // Prefixed, so a plugin can never replace a built-in or another plugin's item.
  const own = (id: string) => `plugin:${info.id}:${id}`;
  const track = (dispose: Unregister): Unregister => {
    disposers.push(dispose);
    return dispose;
  };
  return {
    apiVersion: 1,
    plugin: { id: info.id, name: info.name, version: info.version },
    registerCommand: (def) =>
      track(commandRegistry.register({ ...def, id: own(def.id), icon: IconPuzzle })),
    registerSidebarItem: (item) =>
      track(sidebarItems.register({ ...item, id: own(item.id), icon: IconPuzzle })),
    registerToolbarItem: (item) =>
      track(toolbarItems.register({ ...item, id: own(item.id), icon: IconPuzzle })),
    registerImporter: (importer) => track(importers.register({ ...importer, id: own(importer.id) })),
    note: {
      current: () => (tabManager.tab ? snapshotNote(tabManager.tab.note) : null),
      currentPage: () => {
        if (!tabManager.tab) return null;
        const snap = snapshotNote(tabManager.tab.note);
        return snap.content.pages[snap.state.current_page] ?? null;
      },
      addBlocks: (blocks, label = info.name) => {
        const tab = tabManager.tab;
        if (!tab || blocks.length === 0) return false;
        // activeLayer clamps a stale index and skips the Background/PDF layers.
        const layer = contentManager.layers[contentManager.activeLayer];
        if (!layer || !isContentLayer(layer) || layer.locked || !layer.visible) return false;
        const fresh = blocks.map((b) => ({ ...structuredClone(b), id: crypto.randomUUID() }));
        tabManager.transact(label, () => {
          layer.blocks = [...layer.blocks, ...fresh];
        });
        return true;
      },
    },
    storage: {
      get: async <T = unknown>() => {
        const raw = await commands.getPluginData(info.id);
        if (!raw) return null;
        try {
          return JSON.parse(raw) as T;
        } catch {
          return null;
        }
      },
      set: async (value: unknown) => {
        const res = await commands.setPluginData(info.id, JSON.stringify(value));
        if (res.status === "error") throw new Error(res.error);
      },
    },
    notify: (message, type = "info") => popupManager.add({ type, message, title: info.name }),
    onUnload: (fn) => void disposers.push(fn),
  };
}

function disposeAll(name: string, disposers: (() => void)[]) {
  for (const dispose of disposers.reverse()) {
    try {
      dispose();
    } catch (e) {
      console.error(`Plugin "${name}" failed while unloading`, e);
    }
  }
}

async function load(info: PluginInfo) {
  const disposers: (() => void)[] = [];
  try {
    // The query makes a re-enabled plugin load its current code, not a cached module.
    const url = `${schemeBase()}${info.id}/${info.main}?v=${Date.now()}`;
    const mod = await import(/* @vite-ignore */ url);
    const activate = mod.default ?? mod.activate;
    if (typeof activate !== "function")
      throw new Error("its main file exports no activate function (default export or `activate`)");
    const cleanup = await activate(makeApi(info, disposers));
    if (typeof cleanup === "function") disposers.push(cleanup);
    loaded.set(info.id, { info, dispose: () => disposeAll(info.name, disposers) });
  } catch (e) {
    disposeAll(info.name, disposers);
    popupManager.add({
      type: "destructive",
      message: `The plugin "${info.name}" could not start: ${e instanceof Error ? e.message : e}`,
    });
  }
}

/** Loads and unloads plugins so this window matches the enabled set. */
async function sync() {
  const enabled = await commands.enabledPlugins();
  const current = new Map(enabled.map((p) => [p.id, p.fingerprint]));
  for (const [id, plugin] of loaded) {
    // Still enabled with the same code: keep it. Changed code, confirmed
    // again, loads anew instead of the old module staying in place.
    if (current.has(id) && current.get(id) === plugin.info.fingerprint) continue;
    plugin.dispose();
    loaded.delete(id);
  }
  for (const info of enabled) if (!loaded.has(info.id)) await load(info);
}

/** The first load of the enabled plugins in this window. */
let firstSync: Promise<void> = Promise.resolve();

/**
 * Resolves once the enabled plugins have loaded, or after `maxMs`, so one
 * slow plugin cannot hold up the window. Files opened at start that only a
 * plugin's importer can read must wait for this (see `AppShell`).
 */
export function pluginsLoaded(maxMs: number): Promise<void> {
  return Promise.race([firstSync, timeout(maxMs)]);
}

/** Starts plugins in this window and follows later changes; returns a stop function. */
export function startPlugins(): () => void {
  let stopped = false;
  let unlisten: (() => void) | undefined;
  firstSync = sync().catch((e) => console.error("Plugins could not be loaded", e));
  void events.pluginsChanged(getCurrentWebviewWindow()).listen(() => void sync()).then((u) => {
    if (stopped) u();
    else unlisten = u;
  });
  return () => {
    stopped = true;
    unlisten?.();
    for (const plugin of loaded.values()) plugin.dispose();
    loaded.clear();
  };
}
