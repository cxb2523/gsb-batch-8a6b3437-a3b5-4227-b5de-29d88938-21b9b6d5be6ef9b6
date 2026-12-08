# RedNotes Plus Roadmap

Where the app goes from "works in class" to a notes app you would pick over
OneNote, Notability, or GoodNotes. `AGENTS.md` keeps the record of what is
built and why; this file is the plan.

**Current release:** `v0.1.0-alpha.8` · **Target:** `v0.1.0` (stable file format + rock-solid lecture workflow on Windows and Linux)

### Legend

| Status | Meaning | Size | Rough effort |
| :--- | :--- | :--- | :--- |
| ✅ | Done | **S** | An evening |
| 🚧 | In progress / partial | **M** | A few days |
| 📋 | Planned | **L** | A week or more |
| 💭 | Maybe / someday | | |

Platform-specific items are tagged **`[Windows]`**, **`[Linux]`**, or **`[Android]`**.
Within each section, items are in suggested order.

---

## At a Glance

| Track / Phase | Status | Summary |
| :--- | :--- | :--- |
| **Windows & Linux Parity** | 🚧 | CI & Linux desktop integration done; WebKitGTK pen/perf & Flatpak remain |
| **Phase 1 — Feel & Reliability** | ✅ | Eraser, async I/O, lasso perf, window drag, workspace persistence |
| **Phase 2 — Ink Quality** | ✅ | Denoising, pressure, shapes, fills, dark paper, rotation, presets *(1 follow-up)* |
| **Phase 3 — Pages & Organisation** | ✅ | Scroll/Endless pages, overview, sections, templates, clipboard, dashboard *(1 follow-up)* |
| **Phase 4 — Finding Things** | 🚧 | Ctrl+K, search, tags done; handwriting OCR & note links remain |
| **Phase 5 — Classroom Superpowers** | 🚧 | Multi-window & presenter extras done; audio, zoom box, split view, study mode, rich text, LaTeX remain |
| **Phase 6 — Your Notes Everywhere** | 🚧 | Version history, vector PDF, GoodNotes import done; safe sync & more importers remain |
| **Plugin System** | 🚧 | Runtime, consent, registries & importer hook done; `PluginAPI` facade & UI extensions remain |
| **Phase 7 — Under the Hood** | 📋 | Lazy pages, stroke-level patches, raw state, off-main-thread rendering (as needed) |
| **Android Tablets & Phones** | 📋 | Tablets after desktop parity; phones maybe last |

---

## Platforms

| Platform | Priority | Webview | Status |
| :--- | :--- | :--- | :--- |
| **Windows** | Primary | WebView2 (Chromium) | ✅ Daily driver |
| **Linux (X11 & Wayland)** | Primary | WebKitGTK | 🚧 Builds; title bar, MIME/desktop integration & presenter handled |
| **Android tablets** | Next | Android System WebView (Chromium) | 📋 Not started |
| **Android phones** | Maybe | Android System WebView | 💭 Not started |

**Ground rules:**
- **One codebase, no platform forks.** Platform code lives behind small seams (`#[cfg(...)]` in Rust, a `platform` module in the frontend — no scattered `userAgent` checks).
- **Windows and Linux ship together.** Windows-only APIs (handwriting recognition, native pen drag) need a Linux equivalent or graceful fallback.
- **WebKitGTK is the odd one out.** Windows and Android both run Chromium, so web-platform surprises show up on Linux first. Test pen input, performance, and rendering there before calling something done.
- **Android assumes no plain file system.** Notes live in app storage; import/export goes through the system file picker and share sheet.

---

## Platform Track

Runs alongside the feature phases below.

### Windows & Linux Parity

- ✅ **CI for both** `(M)` — GitHub Actions (`ci.yml`, `release.yml`) checks, tests, and builds installers on Windows (NSIS/MSI) and Linux (AppImage, `.deb`, `.rpm`).
- ✅ **Desktop integration** `[Linux]` `(S)` — `.rnpf` MIME type (`application/x-rednotes-plus`), `.desktop` metadata, `file://` URI decoding in `handle_args.rs`, and single-instance handoff.
- 📋 **Pen input on WebKitGTK** `[Linux]` `(M)` — Verify pressure, eraser end, barrel buttons, and `getCoalescedEvents` with a real tablet on X11 and Wayland. Document any WebKitGTK limitations in-app instead of failing silently.
- 📋 **Rendering performance on WebKitGTK** `[Linux]` `(M)` — Profile a dense page (the "Lag" note) on Linux with and without GPU acceleration; decides how early Phase 7 off-main-thread / WebGPU work is needed.
- 📋 **Window behaviour** `[Linux]` `(S)` — Verify custom title bar dragging and resizing under GNOME, KDE, and tiling compositors; pen window drag on Wayland (use compositor `start_dragging`, not cursor polling).
- 📋 **Flatpak** `[Linux]` `(M)` — Single package for all distros; notebooks folder accessed via the file chooser portal or a granted folder.

### Android Tablets *(after desktop parity)*

Tablets come first: students write on them, and the desktop layout mostly fits.

- 📋 **Get it running** `(M)` — `tauri android init`, debug build on a real tablet, and gate desktop-only Rust code behind `cfg(desktop)` (window controls, presenter window, drag-and-drop, single instance, opener).
- 📋 **Storage** `[Android]` `(M)` — Notebooks in app storage; import/export via system file picker and share sheet ("Open with RedNotes" for `.rnpf`, PDF, and `.rnpp` plugin packages). Sync via a chosen folder or an app like Nextcloud.
- 📋 **Lifecycle** `[Android]` `(S)` — Save on pause (Android kills backgrounded apps without warning) and restore open tabs on next start.
- 📋 **Pen & touch** `[Android]` `(M)` — Stylus pressure, S Pen button, palm rejection while hovering/touching, and two-finger gestures that do not fight system edge gestures.
- 📋 **Tablet UI** `(M)` — Larger touch targets where needed, no window controls, toolbar respecting display cutouts and gesture bar, on-screen keyboard not covering active text.
- 📋 **Presenting** `[Android]` `(L)` — External display via a native plugin using Android's `Presentation` API.
- 📋 **Release** `(M)` — Signing, Play Store listing, and an F-Droid build to stay true to free and offline.

### Android Phones *(maybe, last)*

A phone is a different app more than a smaller tablet: mostly reading, quick notes, and board photos.

- 💭 **Phone layout** `(M)` — One panel at a time, compact bottom toolbar, page fitted to width with vertical scrolling.
- 💭 **Capture** `(M)` — Photograph the board or a handout straight onto a page with perspective correction.
- 💭 **Read & find first** `(S)` — Open quickly at the last page, search, and quick jot notes; full editing stays available but secondary.

---

## Active & Upcoming Phases

### Phase 4 — Finding Things 🚧

- ✅ **Quick Open (`Ctrl+K`)** — Fuzzy search over current note's pages/sections, open tabs, all notebooks, and commands (`lib/palette/`).
- ✅ **Tab shortcuts** — `Ctrl+Tab`, `Ctrl+1…9`, `Ctrl+W`, `Ctrl+Shift+T`.
- ✅ **Search across notes & tags** — Full-text search (`common::io::search`, cached in `search.rs`) over titles, folders, tags, page/section names, typed text, and imported PDF text; tag chips on dashboard and in `Ctrl+K`.
- 📋 **Searchable handwriting** `(L)` — Recognise pages in the background and store text in the file so search works everywhere once recognised. One Rust trait, platform-specific backends:
  - `[Windows]` Built-in offline recogniser (`Windows.UI.Input.Inking`).
  - `[Android]` ML Kit Digital Ink Recognition (on-device after one-time model download).
  - `[Linux]` No system recogniser — evaluate a bundled ONNX model in Rust vs. read-only display of text recognised on other devices.
- 📋 **Links between notes** `(M)` — Link a selection to another page or note; backlinks in the sidebar.

### Phase 5 — Classroom Superpowers 🚧

Features the big apps charge for.

- ✅ **Notes side by side — Step 1: Several windows** `(M)` — `WindowRegistry`, tab drag-out tear-off, "Move to new window", and synced "Duplicate in new window" with live block-level diff sync.
- ✅ **Presenter extras** `(S)` — Page-only laser trails, spotlight around the laser tip, and a pauseable/resettable timer in `PresenterBar`.
- 📋 **Audio recording synced to ink** `(L)` — Record a lecture; store stroke timestamps; tap a stroke to jump to that moment and replay the page being written.
- 📋 **Zoom writing box** `(M)` — Magnified strip at the bottom of the screen that lands small on the page, with auto-advance to the next line.
- 📋 **Notes side by side — Step 2: Split view in one window** `(L)` — Two editor panes in one window with cross-pane drag-and-drop. Requires per-pane view/editor state instead of singletons.
- 📋 **Study mode** `(M)` — "Tape" over parts of a page that you tap to reveal, plus flashcards made from selections.
- 📋 **Rich text support** `(M–L)` — Inline formatting inside `TextBlock` (bold, italic, underline, colour runs, lists, headings), replacing plain `<textarea>` + `measureText` with a shared rich-text model across canvas, SVG, and vector PDF.
- 📋 **LaTeX & handwriting-to-maths** `(L)` — LaTeX blocks first; convert handwritten formulas later.

### Phase 6 — Your Notes Everywhere 🚧

- ✅ **Vector PDF export** `(M)` — Vector paths, fills, transparency/multiply blend modes, ruling, and selectable text (`vectorPdf.ts` / `pdfWriter.ts`), with raster fallback for non-WinAnsi Unicode text.
- 🚧 **Version history & backups** — Periodic snapshots with configurable retention and restore/open-as-copy are done.
  - *Remaining:* Deduplicate / share attachments across snapshots instead of copying them.
- 🚧 **Import from other apps** `(L)` — Plugin-based importers (`api.registerImporter`). First shipped: `.goodnotes` (`plugins/goodnotes/`: ink with pressure, highlighters, shapes, connectors, sticky notes, text, images, RTF text boxes, paper/PDF).
  - *Remaining for GoodNotes:* Stroke width calibration against GoodNotes, rotated shapes, arrowheads, and export back to `.goodnotes`.
  - *Future importers:* `.xopp` (Xournal++), Markdown, editable ink extraction from GoodNotes/Notability PDFs, OneNote via Microsoft Graph export.
- 📋 **Folder sync that is safe** `(L)` — For OneDrive, Nextcloud, Synology Drive, etc. Watch the notebooks folder (`notify` on Windows/Linux), reload open notes changed on disk, and never silently overwrite: write a conflict copy or merge stroke-by-stroke (enabled by Phase 7 stroke-level patches).
- 📋 **Mobile builds** — See [Android Tablets](#android-tablets-after-desktop-parity) above. iOS/iPadOS is not planned.

---

## Plugin System 🚧

Runtime-loaded plugins (no app recompilation) across Windows, Linux, and Android.
Core hot paths (ink rendering, `.rnpf` I/O, `AssetStore`, tabs, undo/redo) stay
compiled in; plugins talk to a small, versioned facade API.

- 🚧 **Runtime & trust model** `(M)` — Plugins live in `<data>/plugins/<id>/` (`manifest.json` + single-file ESM `main.js`), served read-only over `rnplugin://` only when enabled (verified on Windows and Linux/Fedora in `alpha.8`, never in the `audience` window), with explicit hash-bound consent in an isolated consent window and `--safe-mode`.
  - *Remaining:* Installable plugin archive extension (`.rnpp` — *RedNotes Plus Plugin*, pairing with `.rnpf`) for one-click import/open across desktop and Android, plugin-bundled `.wasm`, and scoped plugin settings storage.
- ✅ **Step 1 — Unify internal registries** `(M)` — Single `commandRegistry` (`lib/commands/`) and UI slot registries (`sidebarItems`, `toolbarItems` in `lib/slots/`).
- 📋 **Step 2 — Versioned `PluginAPI` facade** `(M)` — Never expose raw Svelte singletons (`tabManager`, `contentManager`, `canvasManager`). Plugins read via `$state.snapshot`, mutate via `tabManager.transact`-wrapped methods (preserving immutability and fresh UUIDs), store settings in `plugins/<id>/data.json` via Rust, and register everything through tracked disposables. Publish types-only `@rednotes-plus/plugin-api`.
- 🚧 **Step 3 — Declarative file handlers** `(M)` — `api.registerImporter` is live (handles dropped foreign files and "Import…" in sidebar/Quick Open).
  - *Remaining:* Declare `fileHandlers` in `manifest.json` so Rust knows extensions before JS runs — adding filters to `open_notes_dialog`, routing CLI/"Open with" paths (`handle_args.rs`), and optional export handlers.
- 📋 **Step 4 — Two-tier UI extensions** `(M)` — Never share the host Svelte 5 runtime with external plugins:
  1. *Declarative descriptors* for host chrome: sidebar items, editor toolbar buttons (`w-11 h-11` stylus targets, docking, focus preservation), and toasts.
  2. *Framework-agnostic `mount(container, ctx) => cleanup`* for custom modals (`Overlay.svelte` + `<svelte:boundary>` + `data-ui="true"`) and custom dashboard views (`/plugin/[id]`), styled with Catppuccin CSS custom properties.
- 📋 **Step 5 — Dogfood before locking v1** `(S)` — Build 1–2 real external plugins (e.g. `.xopp` or Markdown importer + a toolbar/sidebar utility) strictly via the public API before freezing `apiVersion: 1`.

---

## Phase 7 — Under the Hood 📋

Tackle these when a feature or benchmark demands them, not up front.

- 📋 **Load pages lazily** `(L)` — Keep only visible pages' blocks in the frontend; needed for very large notes.
- 📋 **Stroke-level history patches** `(M)` — Lighter undo; prerequisite for stroke-by-stroke sync merging.
- 📋 **Raw note state** `(L)` — Replace deep `$state` proxies on block arrays with `$state.raw` (relying on the immutability rule everywhere) to remove proxy overhead permanently.
- 📋 **Rendering off the main thread** `(M)` — Render thumbnails, previews, and exports in a Web Worker with `OffscreenCanvas`. If the live canvas hits a wall, move only the canvas to WebGPU inside Tauri (keeping Canvas 2D as fallback where WebKitGTK lags).

---

## Eventually / Distribution

- 📋 **Update policy for managed machines** `(S)` — Guarantee the app never checks for updates in schools/enterprises: Windows registry (`HKLM\Software\Policies\RedNotes Plus\DisableUpdates = 1`), Linux `/etc/rednotes-plus/policy.json` (`{"disable_updates": true}`), and `REDNOTES_DISABLE_UPDATES=1` on both. Checked in Rust before registering the updater plugin; Settings → About shows *"Updates are managed by your administrator"*.
- 📋 **Windows code signing** — Stop SmartScreen warnings on the Windows installer (evaluate SignPath Foundation, Certum Open Source, or Azure Trusted Signing). Independent of the Tauri updater key.

---

## Completed Phases (1–3)

<details>
<summary><strong>✅ Phase 1 — Feel & Reliability</strong> (Nov 2026) — 1 hardware check remaining</summary>

- ✅ **Eraser**: works outside reactive state, commits on lift, cut pieces preserve shape (`Stroke.smoothed`), whole-stroke mode.
- ✅ **Async backend commands**: non-blocking file I/O with loading spinner on notebook cards.
- ✅ **Lasso**: dedicated selection canvas with CSS-transform drag, linear drop, barrel-button auto-end, even page dimming.
- ✅ **Pen & touch window drag**: `app-region: drag` on Windows; frontend drag on Linux (X11).
- ✅ **Workspace persistence**: tool, colour, size, eraser mode, zoom lock saved per device.
- ✅ **Laser trail**, pen-friendly **`Slider`**, and listener/test housekeeping.
- 🚧 *Follow-up:* Confirm barrel-button lasso and pen window drag on real pen hardware.

</details>

<details>
<summary><strong>✅ Phase 2 — Ink Quality</strong> (Nov 2026) — 1 follow-up remaining</summary>

- ✅ **Smoother ink** (device-pixel staircase `denoise` + perfect-freehand smoothing), **pressure** (`pen_pressure` / per-stroke `thinning`), and **fractional stroke widths** (0.5 steps).
- ✅ **Selection transforms**: scale, rotate (handle + two-finger twist), mirror X/Y, restyle width, arrange within layer, rotate text & images, "move from anywhere", touch vs. contain lasso modes, selection hit-testing fixes.
- ✅ **Pen presets**, **hold-to-snap shapes & ruler**, **shape fills** (format v7), **hold-to-switch barrel button**.
- ✅ **Dark paper** (OKLab lightness flip + editor-only dark mode) and **right-sized scanned PDFs** (`pdfScale.ts`).
- 🚧 *Follow-up:* Long-press radial context menu at the pen tip.

</details>

<details>
<summary><strong>✅ Phase 3 — Pages & Organisation</strong> (Nov 2026) — 1 follow-up remaining</summary>

- ✅ **Page scale** (smart PDF sizing + "Scale page and content"), **vertical scroll mode** & **Endless** pages.
- ✅ **Page management**: move selection to page, merge pages, copy/cut/paste pages & selections across notebooks, page dates (`Page.created_at`), bookmarks/outline, 9 paper templates (including Cornell, isometric, staff, weekly planner).
- ✅ **Export & sharing**: pick pages / sections / ranges in Export, copy export/selection to clipboard (`arboard`), save external `.rnpf` to library, share clean `.rnpf` copies, embed `.rnpf` inside PDF/PNG/SVG exports.
- ✅ **Dashboard & files**: persisted recent files (including external), pinned notebooks, pointer-based drag-and-drop file browser with folder tree, sorting, and grid/list views.
- ✅ **Drag-and-drop attachments** from file manager (images, PDFs, `.rnpf`).
- 🚧 *Follow-up:* Drag-and-drop directly from a web browser (must keep native handler for files; previous `dragDropEnabled: false` attempt broke Linux drops and hit a `soup3` double-free).

</details>

---

## Releases

Alphas are tagged `v0.1.0-alpha.N` and published as draft pre-releases on GitHub
(`release.yml`). Tag when `main` has something worth testing and installers pass
the smoke test — not by calendar (file format changes or data-loss fixes are a
reason to tag immediately). From `alpha.4` onward, every build opens files from
all earlier releases.

**Release smoke test** *(on installed NSIS / AppImage builds, not `mise run dev`)*:
1. Write with the pen, let autosave run, quit, and reopen.
2. Import a PDF and export (PDF/PNG/SVG).
3. `[Linux]` Check pen pressure and eraser end on WebKitGTK.

### v0.1.0-alpha.9 (next) 🚧

- ✅ **Unified Settings & Search** `(S)` — Single-page Settings view with live search (`settingsSearch.ts`).
- ✅ **Plugin system foundation (Steps 2 & 3) + `.rnpp` packages** `(M)` — `PluginApi` `note` snapshot/transact facade and scoped `storage` (`plugins/<id>/data.json`), declarative `fileHandlers` in `manifest.json` wired into `open_notes_dialog` filters and CLI / "Open with", and `.rnpp` (*RedNotes Plus Plugin*) archive install via Settings → Plugins, drag-and-drop, and CLI / "Open with" (still requires consent before enabling).
- ✅ **Reusable page picker & unified Export selection** `(S)` — Extracted `PagePickerGrid.svelte` for both Share `.rnpf` and Export, and unified Export's page-selection controls ("All / Current / None" + range input + always-interactive thumbnails).
- ✅ **Stroke smoothing & outline quality pass** `(M)` — Replaced `perfect-freehand` outlining with corner-aware Gaussian denoising (`denoise.ts`), Catmull-Rom arc-length resampling, and a custom variable-width ribbon outliner with round outer joins and clamped inner miters (`svg.ts`).
- ✅ **Zoom writing box** `(M)` — Magnified strip docked at the bottom with draggable target frame, live stroke rendering, next-line step, and auto-advance (`zoomBox.ts`, `ZoomWritingBox.svelte`).
- 📋 **Linux / WebKitGTK parity pass** `(M)` — Test pen input and dense-page rendering on WebKitGTK (X11 & Wayland). *(Plugin loading over `rnplugin://` verified on Fedora in `alpha.8`.)*

### Release History

<details>
<summary><strong>✅ v0.1.0-alpha.8</strong> — Plugin runtime, GoodNotes importer, CPU ink cache</summary>

- Plugin runtime with isolated hash-bound consent window (`plugins.rs`, `rnplugin://`, `--safe-mode`).
- Unified UI slot registries (`sidebarItems`, `toolbarItems`) for dashboard and editor.
- Importer framework (`api.registerImporter`, "Import…" in sidebar/Quick Open, foreign file drops).
- First external plugin: **GoodNotes (`.goodnotes`) importer** (`plugins/goodnotes/`), attached to releases as a zip.
- CPU-backed ink cache rasterization for faster panning on dense pages.
- Tab bar height polish, notification bell placement without open tabs, and toast action button fix.

</details>

<details>
<summary><strong>✅ v0.1.0-alpha.7</strong> — Notifications, unified commands, Linux MIME, updater notes</summary>

- Fixed linked-window save error (`meta.edited_at` Unix timestamp serialization).
- Notification Center & restyled toast popups (50-item history, unread badge, action buttons like "Reveal in folder").
- Updater release notes rendered in Settings → About.
- Version history enable/disable toggle and retention settings in Settings → Saving.
- Linux desktop integration (`.rnpf` MIME type, `.desktop` metadata, `file://` URI handling).
- Unified `commandRegistry` for keyboard shortcuts and Quick Open.
- Fixed page jots popover backdrop blur.

</details>

<details>
<summary><strong>✅ v0.1.0-alpha.6</strong> — Vector PDF, multi-window sync, Jot Notes revamp, highlighter blend</summary>

- Fixed stretched scaling preview via direct device-pixel `InkCache.blit`.
- Per-layer isolated highlighter multiply/screen blend across editor, thumbnails, presenter, SVG, and vector PDF.
- Drag/hold reordering for colours and pen presets; customizable width presets per tool.
- Jot Notes revamp: checkboxes, optional due dates, and one-way page references.
- Vector PDF export (`vectorPdf.ts` / `pdfWriter.ts`) and opt-in embedded `.rnpf` data in PDF/PNG/SVG exports.
- Multi-window support (`WindowRegistry`, tab tear-off, synced "Duplicate in new window").
- Presenter extras: page-only laser trails, spotlight, and timer.

</details>

<details>
<summary><strong>✅ v0.1.0-alpha.5</strong> — Layers v9, image/PDF crop, rotated text & images, cursor/lasso polish</summary>

- Movable/hideable "Background" and "PDF" layers (`Layer.kind`, format v9) and dedicated "Attachments" layer option.
- Non-destructive image & PDF cropping (`CropDialog.svelte`, format v9).
- Rotated text & images (`rotation`, `flip_x`/`flip_y`) and horizontal/vertical selection mirroring.
- Dual-contrast tool cursor visibility, stroke-edge lasso hit-testing, clear selection on page switch, page rail drawing cooldown.
- Overlay stack (Page setup from Page Overview), higher max stroke widths, pinned popup headers, themed scrollbars, inline layer renaming.

</details>

<details>
<summary><strong>✅ v0.1.0-alpha.4</strong> — Legacy alpha.3 import, auto-updater, categorized settings</summary>

- Legacy `alpha.3` `.rnpf` migration reader (`common/src/io/legacy.rs`).
- Ink cache and version history landed.
- Categorized Settings routes (`Ctrl+,`), version/commit debug info in About, and `tauri-plugin-updater` with opt-in auto-checks.
- Selection rotate handle (15° snap) and external edge handles for small selections.

</details>
