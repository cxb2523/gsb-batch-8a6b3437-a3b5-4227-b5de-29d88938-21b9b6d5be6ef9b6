# Graph Report - notes-plus  (2026-12-04)

## Corpus Check
- 282 files · ~195,289 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 3483 nodes · 8701 edges · 151 communities (131 shown, 20 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 292 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Canvas State & Tools
- Plugin API & Registries
- Lasso Selection & Cropping
- Library Browser & Drag-Drop
- Page Overview & Sections
- Block Geometry & Tests
- Rust Plugin Host
- Presenter & SVG/Page Rendering
- Page Formats & Bounds
- Ruler Tool & State
- Vector PDF & Paper Patterns
- Tauri Note Commands
- Core Content Data Model
- Lasso Context Menu
- Multi-Window Lifecycle
- Page Dates & Rail
- Canvas Painting & Scheduler
- Version Pruning & Retention
- Color Picker & Conversions
- Editor Toolbar & Presets
- Notebook Dialogs & Tags
- PDF Import Dialog & Scaling
- Tauri Base Configuration
- App Shell & Settings Store
- Tabs, Autosave & Linked Notes
- Undo History & Layer Diff
- Export Route & Region Editing
- Rust Asset Session Store
- Library Index & Error Types
- RNPF Archive Reader/Writer
- Rust Serialization & Metadata
- Svelte Shell & Consent Views
- Pointer & Touch Input Controller
- Builtin Commands & Note Import
- Legacy Alpha3 Format Converter
- Note Cards & Context Menu
- Layer Management Operations
- CI Check Workflow
- Architecture & Design Docs
- Page Setup Dialog
- Shape Recognition & Snapping
- Popup Manager & History
- Dashboard & Settings UI
- Full-Text Note Search
- Tab Bar & Editor Chrome
- Workspace State & Lasso Filter
- Tauri App Setup & Paths
- Thumbnails & Asset URLs
- Export Region Canvas & List
- Editor Page & Laser Sync
- Jot Down & Modal Overlays
- Library Actions & Menus
- OS Drag-Drop & Tauri Events
- Block Clipboard & Image Paste
- Tauri Data & Library Commands
- Recent Files & Library State
- RNPF Archive Tests & Assets
- RNPF Schema Migrations
- Export Runner & Job Planner
- About Page & Release Notes
- Ink Bitmap Cache
- Dashboard & Library Stores
- Shared Canvas Block Renderer
- GoodNotes Format Specification
- GoodNotes Binary & LZ4 Decoder
- Drop Overlay & Present Protocol
- Release & Bindings Scripts
- Quick Open Command Palette
- GoodNotes Block Converter
- Linked Notes Sync Manager
- GoodNotes Document & RTF Parser
- File System Tree Navigator
- Rust Settings Commands
- Updater Publish Workflow
- PDF Binary Writer
- PDF.js Import Loader
- Stroke Denoising & Freehand SVG
- Dark Paper Ink Adaptation
- Paper Component & Date Label
- Scroll Mode Layout & Clamping
- Folder Picker & Fuzzy Search
- Embedded RNPF Export Utility
- iOS App Icon Assets
- GoodNotes Plugin Entrypoint
- Version History UI & Restore
- Copy Offset Deduplication
- GoodNotes Protobuf Stroke Helpers
- App Runtime Dependencies
- Export Regions Layout Logic
- Closed Shape Fills & Picker
- Rust File Export Commands
- App Dev Dependencies
- Jot Page Picker Modal
- Android Launcher Icon Assets
- Desktop & Windows Store Icons
- Scroll Page Image Cache
- Zoom & Page View Controls
- Geometric Figures Tool
- Rust Presenter Commands
- Rust Version History Commands
- Frontend Fonts & Freehand Deps
- Vite & SvelteKit Build Config
- Page Clipboard & Asset Copying
- Imported Note Page Builder
- Plugin Media Store Importer
- Jot Notes Frontend Store
- CLI Argument & File URI Handler
- Linux Packaging Configuration
- Release Workflow Triggers & Jobs
- Release Build Matrix Config
- Pen Presets Logic & Tests
- Presenter Window State
- Rust PNG Clipboard Command
- Rust Jot Down Commands
- Release Workflow Build Steps
- Frontend NPM Scripts
- Hold-to-Reorder Gesture
- Toolbar Preset Reordering
- Library Draggable Action
- Release Workflow Environment
- Release Action Parameters
- Block Z-Order Arrangement
- Share Copy Stripping Logic
- GoodNotes Plugin Manifest
- Palette Fuzzy Ranking
- TypeScript Configuration
- GoodNotes Package Scripts
- Color Input & Swatch Controls
- Default Tauri Capabilities
- Plugin Consent Capabilities
- Release Draft Job
- UI Style & Testing Guidelines
- App Auto-Updater Client
- Rust Result Error Display
- Release Notes Job
- Settings Route Redirect
- Release Updater Config
- Windows Build Script
- Brand SVG Icons
- Root Layout SSR Config
- Cargo Workspace Crates
- SvelteKit Root HTML Shell
- Linux NVIDIA Workaround Doc
- Project Overview Doc

## God Nodes (most connected - your core abstractions)
1. `CanvasManager` - 89 edges
2. `ContentManager` - 85 edges
3. `RnpfError` - 66 edges
4. `LassoManager` - 58 edges
5. `@tabler/icons-svelte` - 53 edges
6. `vitest` - 49 edges
7. `TabManager` - 46 edges
8. `PopupManager` - 45 edges
9. `contentManager` - 39 edges
10. `settingsStore` - 35 edges

## Surprising Connections (you probably didn't know these)
- `get_notebooks()` --calls--> `build_index()`  [INFERRED]
  app/src-tauri/src/commands/data.rs → common/src/io/index.rs
- `rename_folder()` --calls--> `build_index()`  [INFERRED]
  app/src-tauri/src/commands/library.rs → common/src/io/index.rs
- `entry()` --calls--> `index_file()`  [INFERRED]
  app/src-tauri/src/commands/library_state.rs → common/src/io/index.rs
- `get_recent_files()` --calls--> `build_index()`  [INFERRED]
  app/src-tauri/src/commands/library_state.rs → common/src/io/index.rs
- `AppError` --references--> `RnpfError`  [EXTRACTED]
  app/src-tauri/src/structs/error.rs → common/src/io/archive.rs

## Import Cycles
- 1-file cycle: `common/src/structs/data/meta.rs -> common/src/structs/data/meta.rs`
- 1-file cycle: `app/src-tauri/src/commands/data.rs -> app/src-tauri/src/commands/data.rs`
- 1-file cycle: `app/src-tauri/src/util/paths.rs -> app/src-tauri/src/util/paths.rs`
- 1-file cycle: `app/src-tauri/src/commands/library.rs -> app/src-tauri/src/commands/library.rs`
- 1-file cycle: `app/src-tauri/src/commands/library_state.rs -> app/src-tauri/src/commands/library_state.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> common/src/io/archive.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/structs/error.rs -> common/src/io/index.rs -> app/src-tauri/src/structs/error.rs`
- 2-file cycle: `app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/util/mod.rs -> app/src-tauri/src/util/handle_args.rs`
- 2-file cycle: `common/src/io/archive.rs -> common/src/io/migrate.rs -> common/src/io/archive.rs`
- 2-file cycle: `app/src/lib/state/contentManager.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/state/contentManager.svelte.ts`
- 2-file cycle: `app/src-tauri/src/util/handle_drag_drop.rs -> app/src-tauri/src/util/mod.rs -> app/src-tauri/src/util/handle_drag_drop.rs`
- 2-file cycle: `app/src/lib/state/linkedNotes.svelte.ts -> app/src/lib/state/tabManager.svelte.ts -> app/src/lib/state/linkedNotes.svelte.ts`
- 2-file cycle: `app/src-tauri/src/commands/export.rs -> app/src-tauri/src/commands/mod.rs -> app/src-tauri/src/commands/export.rs`
- 2-file cycle: `app/src-tauri/src/commands/lifecycle.rs -> app/src-tauri/src/commands/mod.rs -> app/src-tauri/src/commands/lifecycle.rs`
- 2-file cycle: `app/src-tauri/src/events/mod.rs -> app/src-tauri/src/util/dialog.rs -> app/src-tauri/src/events/mod.rs`
- 2-file cycle: `app/src/lib/editor/handleSave.svelte.ts -> app/src/lib/state/linkedNotes.svelte.ts -> app/src/lib/editor/handleSave.svelte.ts`
- 3-file cycle: `app/src-tauri/src/structs/error.rs -> app/src-tauri/src/util/display_error.rs -> app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/structs/error.rs`
- 3-file cycle: `app/src-tauri/src/commands/notes.rs -> app/src-tauri/src/util/display_error.rs -> app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/commands/notes.rs`
- 3-file cycle: `app/src-tauri/src/util/display_error.rs -> app/src-tauri/src/util/handle_args.rs -> app/src-tauri/src/util/mod.rs -> app/src-tauri/src/util/display_error.rs`

## Hyperedges (group relationships)
- **Notes+ Android Adaptive Launcher Icon Set (mdpi to xxxhdpi)** — app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_round_icon [INFERRED 0.95]
- **Android Standard Launcher Icon Density Ladder (mdpi to xxxhdpi)** — app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_icon [INFERRED 0.95]
- **Android Adaptive Foreground Icon Density Ladder (mdpi to xxxhdpi)** — app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_foreground_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_foreground_icon [INFERRED 0.95]
- **Android Round Launcher Icon Density Ladder (mdpi to xxxhdpi)** — app_src_tauri_icons_android_mipmap_mdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_hdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xhdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xxhdpi_ic_launcher_round_icon, app_src_tauri_icons_android_mipmap_xxxhdpi_ic_launcher_round_icon [INFERRED 0.95]
- **Notes+ iOS AppIcon Multi-Resolution Asset Set** — app_src_tauri_icons_ios_appicon_20x20_1x_icon, app_src_tauri_icons_ios_appicon_20x20_2x_1_icon, app_src_tauri_icons_ios_appicon_20x20_2x_icon, app_src_tauri_icons_ios_appicon_20x20_3x_icon, app_src_tauri_icons_ios_appicon_29x29_1x_icon, app_src_tauri_icons_ios_appicon_29x29_2x_1_icon, app_src_tauri_icons_ios_appicon_29x29_2x_icon, app_src_tauri_icons_ios_appicon_29x29_3x_icon, app_src_tauri_icons_ios_appicon_40x40_1x_icon, app_src_tauri_icons_ios_appicon_40x40_2x_1_icon, app_src_tauri_icons_ios_appicon_40x40_2x_icon, app_src_tauri_icons_ios_appicon_40x40_3x_icon, app_src_tauri_icons_ios_appicon_512_2x_icon, app_src_tauri_icons_ios_appicon_60x60_2x_icon, app_src_tauri_icons_ios_appicon_60x60_3x_icon, app_src_tauri_icons_ios_appicon_76x76_1x_icon, app_src_tauri_icons_ios_appicon_76x76_2x_icon, app_src_tauri_icons_ios_appicon_83_5x83_5_2x_icon [INFERRED 0.95]
- **Tauri Desktop Multi-Resolution Icon Set** — app_src_tauri_icons_icon, app_src_tauri_icons_32x32, app_src_tauri_icons_64x64, app_src_tauri_icons_128x128, app_src_tauri_icons_128x128_2x [INFERRED 0.95]
- **Windows Store and AppX Tile Logo Set** — app_src_tauri_icons_icon, app_src_tauri_icons_storelogo, app_src_tauri_icons_square30x30logo, app_src_tauri_icons_square44x44logo, app_src_tauri_icons_square71x71logo, app_src_tauri_icons_square89x89logo, app_src_tauri_icons_square107x107logo, app_src_tauri_icons_square142x142logo, app_src_tauri_icons_square150x150logo, app_src_tauri_icons_square284x284logo, app_src_tauri_icons_square310x310logo [INFERRED 0.95]
- **Project Documentation and AI Assistant Instruction Hierarchy** — claude_claude_md, agents_rednotes_plus, style_ui_style_guide, roadmap_project_roadmap [EXTRACTED 1.00]
- **Core Note Storage, State, and Rendering Architecture** — agents_data_model, agents_rnpf_format, agents_asset_store, agents_frontend_state, agents_rendering_pipeline [EXTRACTED 1.00]
- **Runtime Plugin and Extension Architecture** — agents_plugin_system, agents_commands_slots_palette, roadmap_plugin_roadmap [EXTRACTED 1.00]
- **GoodNotes Binary Encoding Stack** — plugins_goodnotes_format_protobuf_conventions, plugins_goodnotes_format_length_delimited_streams, plugins_goodnotes_format_bv41_lz4_framing, plugins_goodnotes_format_tpl_binary_images [EXTRACTED 1.00]
- **GoodNotes Page Element Kinds** — plugins_goodnotes_format_stroke_element, plugins_goodnotes_format_image_element, plugins_goodnotes_format_shape_textbox_element, plugins_goodnotes_format_connector_element, plugins_goodnotes_format_sticky_note_element, plugins_goodnotes_format_legacy_rtf_textbox [EXTRACTED 1.00]

## Communities (151 total, 20 thin omitted)

### Community 0 - "Canvas State & Tools"
Cohesion: 0.05
Nodes (37): TextBlock, canvasManager, lassoManager, TextDraft, TextEditor, textEditor, d, el (+29 more)

### Community 1 - "Plugin API & Registries"
Cohesion: 0.06
Nodes (35): CommandDef, CommandIcon, CommandRegistry, CommandScope, KeyContext, RegisteredCommand, isTypingTarget(), KeyLike (+27 more)

### Community 2 - "Lasso Selection & Cropping"
Cohesion: 0.05
Nodes (19): apply(), clamp(), CORNERS, DragMode, EDGES, full, moveDrag(), rect (+11 more)

### Community 3 - "Library Browser & Drag-Drop"
Cohesion: 0.05
Nodes (44): afterDrop(), clearSelection(), crumbs, customOrder, dateFormat, files, folders, fs (+36 more)

### Community 4 - "Page Overview & Sections"
Cohesion: 0.06
Nodes (48): clip, clipLabel, close(), drag, dragged, Drop, drop, endDrag() (+40 more)

### Community 5 - "Block Geometry & Tests"
Cohesion: 0.07
Nodes (36): assertNever(), blockColor(), blockInPolygon(), inside(), boundsCache, boundsOfPoints(), clearTextBounds(), computeBounds() (+28 more)

### Community 6 - "Rust Plugin Host"
Cohesion: 0.09
Nodes (40): answer(), answer_plugin_consent(), API_VERSION, CONSENT_FILE, consent_is_bound_to_the_code(), consent_path(), CONSENT_WINDOW, default_main() (+32 more)

### Community 7 - "Presenter & SVG/Page Rendering"
Cohesion: 0.11
Nodes (42): uncroppedRect(), hasPatternLayer(), hasPdfLayer(), isPatternLayer(), isPdfLayer(), layerKind(), pageDateLabel(), endlessBounds() (+34 more)

### Community 8 - "Page Formats & Bounds"
Cohesion: 0.08
Nodes (30): blockBounds(), fitExtent(), isContentLayer(), mergePages(), moveBlocksToPage(), usable(), MoveResult, nudgeOnto() (+22 more)

### Community 9 - "Ruler Tool & State"
Cohesion: 0.08
Nodes (32): Similarity, along(), EDGE_MARGIN, EdgeLine, grid, GRIDS, gridStep(), hitRuler() (+24 more)

### Community 10 - "Vector PDF & Paper Patterns"
Cohesion: 0.09
Nodes (39): {
    color,
    scale,
    pattern,
  }, guides, id, tile, buildVectorPdfPage(), drawBlockPdf(), drawPattern(), drawPdfBg() (+31 more)

### Community 11 - "Tauri Note Commands"
Cohesion: 0.11
Nodes (37): add_asset(), close_asset_session(), copy_assets(), is_library_note(), new_note(), open_and_emit(), open_and_emit_to(), open_embedded_note() (+29 more)

### Community 12 - "Core Content Data Model"
Cohesion: 0.06
Nodes (34): A4_HEIGHT, A4_WIDTH, BackgroundPattern, Cornell, Dots, Isometric, Lines, Margin (+26 more)

### Community 13 - "Lasso Context Menu"
Cohesion: 0.04
Nodes (34): ARRANGE, arrangeOpen, below, box, color, colorOpen, commonWidth, custom (+26 more)

### Community 14 - "Multi-Window Lifecycle"
Cohesion: 0.09
Nodes (24): focus_file_window(), leave_linked_note(), open_in_new_window(), open_linked_window(), quit(), ready(), register_open_file(), unregister_open_file() (+16 more)

### Community 15 - "Page Dates & Rail"
Cohesion: 0.07
Nodes (39): commitTime(), days, hours, id, minutes, month, monthFormat, open (+31 more)

### Community 16 - "Canvas Painting & Scheduler"
Cohesion: 0.07
Nodes (4): requestRedraw(), CanvasManager, eraseEntry(), circleIntersectsBounds()

### Community 17 - "Version Pruning & Retention"
Cohesion: 0.09
Nodes (37): an_old_note_then_edited_keeps_one_version_not_two(), BUDGET_FACTOR, DAY_MS, every_ten_minutes(), EXTENSION, find(), honours_custom_retention_and_unlimited(), HOUR_MS (+29 more)

### Community 18 - "Color Picker & Conversions"
Cohesion: 0.07
Nodes (33): commit(), h, hexInput, hueColor, onHexBlur(), onHexInput(), onSvDown(), onSvMove() (+25 more)

### Community 19 - "Editor Toolbar & Presets"
Cohesion: 0.05
Nodes (31): colors, current, def, dock, editingIndex, figureOpen, fillOpen, gripKey() (+23 more)

### Community 20 - "Notebook Dialogs & Tags"
Cohesion: 0.07
Nodes (32): allPages, busy, canConfirm, close(), confirmLabel, d, folder, input (+24 more)

### Community 21 - "PDF Import Dialog & Scaling"
Cohesion: 0.06
Nodes (33): formatPageRanges(), parsePageRanges(), PdfDestination, applyRange(), at, chosen, count, mode (+25 more)

### Community 22 - "Tauri Base Configuration"
Cohesion: 0.05
Nodes (39): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+31 more)

### Community 23 - "App Shell & Settings Store"
Cohesion: 0.09
Nodes (17): { children }, openNote(), useAutosave(), updater, UpdateStatus, jotStore, settingsStore, tabManager (+9 more)

### Community 24 - "Tabs, Autosave & Linked Notes"
Cohesion: 0.09
Nodes (27): quit(), handleSave(), preview(), previewKey(), previews, saveTab(), byId, lists (+19 more)

### Community 25 - "Undo History & Layer Diff"
Cohesion: 0.10
Nodes (13): EditorState, HistoryChange, HistoryEntry, HistoryManager, idsChanged(), itemsChanged(), LayerPatch, applyLayerDiff() (+5 more)

### Community 26 - "Export Route & Region Editing"
Cohesion: 0.06
Nodes (33): addRegion(), busy, copyable, copying, count, embed, format, jobs (+25 more)

### Community 27 - "Rust Asset Session Store"
Cohesion: 0.11
Nodes (13): AssetStore, keeps_dropped_attachments_for_undo(), Location, Cache, File, note_with_images(), SCHEME, Session (+5 more)

### Community 28 - "Library Index & Error Types"
Cohesion: 0.08
Nodes (29): AppError, Args, Index, Rnpf, Tauri, Result, build_index(), classifies_problems() (+21 more)

### Community 29 - "RNPF Archive Reader/Writer"
Cohesion: 0.13
Nodes (17): read_bounded(), Rnpf, RnpfError, ArchiveError, FileError, InvalidAsset, InvalidFile, InvalidPath (+9 more)

### Community 30 - "Rust Serialization & Metadata"
Cohesion: 0.08
Nodes (15): update_support(), UpdateSupport, DevBuild, PackageManager, Portable, Supported, Unsupported, PenPreset (+7 more)

### Community 31 - "Svelte Shell & Consent Views"
Cohesion: 0.07
Nodes (21): {
    value = $bindable(),
    onClose,
    onDelete,
    canDelete = true,
  }, {
    label,
    description,
    component = $bindable(),
    value = $bindable(),
    id,
    placeholder,
    onFocus,
    onBlur,
    onKeyDown,
    children,
    tabIndex,
  }, copiedId, Filter, filter, ICON_BOX, items, permanentCount (+13 more)

### Community 32 - "Pointer & Touch Input Controller"
Cohesion: 0.12
Nodes (31): canvasController(), callHandler(), cancelInk(), endInk(), gestureNow(), inkDone(), inkMove(), isUIEvent() (+23 more)

### Community 33 - "Builtin Commands & Note Import"
Cohesion: 0.16
Nodes (23): registerBuiltinCommands(), TOOL_KEYS, dropPoint(), handleDroppedFiles(), pickFiles(), importFiles(), pickAndImport(), PdfImport (+15 more)

### Community 34 - "Legacy Alpha3 Format Converter"
Cohesion: 0.10
Nodes (25): backup_path(), convert(), gives_empty_notes_a_page_and_layer(), leaves_other_files_alone(), LegacyBlock, Stroke, LegacyLayer, LegacyNote (+17 more)

### Community 35 - "Note Cards & Context Menu"
Cohesion: 0.08
Nodes (20): h, left, menu, panel, top, w, dateFormat, dragged (+12 more)

### Community 37 - "CI Check Workflow"
Cohesion: 0.06
Nodes (32): name, runs-on, steps, strategy, concurrency, cancel-in-progress, group, name (+24 more)

### Community 38 - "Architecture & Design Docs"
Cohesion: 0.07
Nodes (29): AssetStore and Attachment Sessions, Auto-Updater, Command Registry, UI Slots, and Quick Open, NoteData Data Model, Embedded Notebooks in Exports, Frontend State Singletons and Immutability Rule, Jot Notes, Layers, Rotation, and Non-Destructive Crop (+21 more)

### Community 39 - "Page Setup Dialog"
Cohesion: 0.06
Nodes (23): activeIndex, alike, chooseFormat(), chooseOrientation(), detected, exactScale, icon(), openIndex (+15 more)

### Community 40 - "Shape Recognition & Snapping"
Cohesion: 0.12
Nodes (21): boxCenter(), diagonal(), dist(), dragTransform(), EDGE_STEPS, edgePoints(), ellipseError(), findCorners() (+13 more)

### Community 41 - "Popup Manager & History"
Cohesion: 0.10
Nodes (9): appendNotification(), defaultPopupKind(), MAX_NOTIFICATIONS, Popup, PopupAction, PopupInput, PopupKind, PopupManager (+1 more)

### Community 42 - "Dashboard & Settings UI"
Cohesion: 0.13
Nodes (14): ACCENT, currentPopup, ICON_BOX, popup, {
    id,
    checked = $bindable(),
    label,
    description,
    disabled = false,
    onChange,
  }, PRESSURE_THINNING, pressurePreview(), updateSettings() (+6 more)

### Community 43 - "Full-Text Note Search"
Cohesion: 0.13
Nodes (19): Entry, SearchCache, finds_titles_then_pages_with_snippets(), fold(), folds_case_and_accents(), needs_every_word_and_counts_the_title_for_its_pages(), note(), NoteText (+11 more)

### Community 44 - "Tab Bar & Editor Chrome"
Cohesion: 0.09
Nodes (20): compact, contentLayerCount, insertPdf(), layerMenu(), renaming, startRename(), assignTab(), hasActiveTab (+12 more)

### Community 45 - "Workspace State & Lasso Filter"
Cohesion: 0.10
Nodes (20): Figure, parseShapeFill(), ALL, BLOCK_TYPES, parseTypes(), toggleType(), inkGeneration(), onPaint() (+12 more)

### Community 46 - "Tauri App Setup & Paths"
Cohesion: 0.12
Nodes (18): create_main_window(), run(), init_safe_mode(), APP_HANDLE, get(), init(), cache_dir(), data_dir() (+10 more)

### Community 47 - "Thumbnails & Asset URLs"
Cohesion: 0.09
Nodes (16): cache, near, observe(), { page, maxSize = 240, assets }, ratio, src, schemeBase(), sessionAssets() (+8 more)

### Community 48 - "Export Region Canvas & List"
Cohesion: 0.07
Nodes (18): boxH, boxW, draft, extent, frozen, k, moveDrag(), ox (+10 more)

### Community 49 - "Editor Page & Laser Sync"
Cohesion: 0.09
Nodes (13): LaserManager, laserManager, presenter, LaserStroke, usePresenterSync(), TabManager, clip, cursorVisible (+5 more)

### Community 50 - "Jot Down & Modal Overlays"
Cohesion: 0.09
Nodes (15): activeTab, currentRef, dueAt, input, linkPage, note, showDate, visible (+7 more)

### Community 51 - "Library Actions & Menus"
Cohesion: 0.19
Nodes (26): confirm(), LINKED_NEW_NOTE, notePreview(), clearRecent(), duplicateNotebook(), isPinned(), moveNotebook(), moveNotebooks() (+18 more)

### Community 52 - "OS Drag-Drop & Tauri Events"
Cohesion: 0.12
Nodes (14): DragDropFileEvent, DroppedFile, DroppedFiles, PresentEnded, export_bindings(), attachment_mime(), counts(), dropped_mime() (+6 more)

### Community 53 - "Block Clipboard & Image Paste"
Cohesion: 0.15
Nodes (18): cloneBlock(), LassoMode, newId(), translateBlock(), DEFAULT_FILL, decode(), insertImageFile(), normalize() (+10 more)

### Community 54 - "Tauri Data & Library Commands"
Cohesion: 0.18
Nodes (19): checked_note_path(), get_defaults(), get_notebooks(), Notebooks, notebooks_dir(), only_notes_inside_the_folder_are_accepted(), search_notes(), trash_note_file() (+11 more)

### Community 55 - "Recent Files & Library State"
Cohesion: 0.19
Nodes (24): clear_recent_files(), compares_paths_like_the_file_system(), DATA_LOCK, entry(), FOLDER_ORDER_KEY, get_folder_orders(), get_pinned_files(), get_recent_files() (+16 more)

### Community 56 - "RNPF Archive Tests & Assets"
Cohesion: 0.09
Nodes (15): ASSET_INDEX, AssetSources, AssetSources<'a>, .NONE, copies_assets_from_the_source_archive(), decode_data_url(), decodes_data_urls(), MAX_DATA_ENTRY_BYTES (+7 more)

### Community 57 - "RNPF Schema Migrations"
Cohesion: 0.16
Nodes (23): crop_rects_round_trip(), current_version_is_untouched(), filled_strokes_round_trip(), migrate_content(), migrate_state(), migrates_v2_strokes(), OLDEST_SUPPORTED_VERSION, parse_version() (+15 more)

### Community 58 - "Export Runner & Job Planner"
Cohesion: 0.13
Nodes (25): assetDataUrl(), usedAssets(), baseName(), canCopy(), canvasBytes(), copyExport(), copySelectionImage(), done() (+17 more)

### Community 59 - "About Page & Release Notes"
Cohesion: 0.12
Nodes (18): copied, copy(), details, {
    error,
    reset,
    where = "this view",
  }, message, InlinePart, NoteBlock, parseInline() (+10 more)

### Community 60 - "Ink Bitmap Cache"
Cohesion: 0.19
Nodes (12): Assets, InkColor, contains(), InkCache, InkLook, intersect(), Placement, sameBounds() (+4 more)

### Community 61 - "Dashboard & Library Stores"
Cohesion: 0.10
Nodes (18): folderOrdersStore, pinnedStore, problemsStore, recentStore, editingDateId, formatDueDate(), hasCompletedJots, jotNoteInputs (+10 more)

### Community 62 - "Shared Canvas Block Renderer"
Cohesion: 0.13
Nodes (19): blockVisibleIn(), strokeFill(), drawBlock(), drawBlocks(), getImage(), images, touch(), invalidateInk() (+11 more)

### Community 63 - "GoodNotes Format Specification"
Cohesion: 0.16
Nodes (21): Apple LZ4 Block Framing (bv41), Connector / Line Element (Kind 22), GoodNotes Page Coordinate System (132 units/inch), GoodNotes Archive Format (.goodnotes), Image Element (Kind 1), index.events.pb (Document Operation Log), Archive Index Streams (index.notes.pb, index.attachments.pb, index.search.pb), Legacy RTF Text Box Element (Kind 8) (+13 more)

### Community 64 - "GoodNotes Binary & LZ4 Decoder"
Cohesion: 0.16
Nodes (18): bv41(), delimited(), f64(), fail(), lz4Block(), length(), magic(), Node (+10 more)

### Community 65 - "Drop Overlay & Present Protocol"
Cohesion: 0.11
Nodes (12): attachments, count, inEditor, label, notebooks, others, plural(), AUDIENCE (+4 more)

### Community 66 - "Release & Bindings Scripts"
Cohesion: 0.09
Nodes (14): args, root, run, current, edits, esc, files, json (+6 more)

### Community 67 - "Quick Open Command Palette"
Cohesion: 0.11
Nodes (19): commandRegistry, Palette, palette, commands(), hits, Icon, inEditor, inNotes() (+11 more)

### Community 68 - "GoodNotes Block Converter"
Cohesion: 0.15
Nodes (21): ImportedBlock, ImportedNote, Ink, blocks(), centreLine(), hex(), median(), pressureFor() (+13 more)

### Community 69 - "Linked Notes Sync Manager"
Cohesion: 0.16
Nodes (5): LinkedNotesManager, myLabel(), savedMessage(), send(), Tab

### Community 70 - "GoodNotes Document & RTF Parser"
Cohesion: 0.12
Nodes (19): bytes(), uf(), A4, arr(), floats(), GnConnector, GnImage, GnPage (+11 more)

### Community 71 - "File System Tree Navigator"
Cohesion: 0.14
Nodes (8): count(), scan(), FileSystemNavigator, walk(), FolderEntry, getAllFolders(), isFile(), isFolder()

### Community 72 - "Rust Settings Commands"
Cohesion: 0.14
Nodes (19): get_settings(), load_settings(), save_settings(), set_settings(), SettingsUpdate, BarrelButton, Eraser, Highlighter (+11 more)

### Community 73 - "Updater Publish Workflow"
Cohesion: 0.09
Nodes (21): GH_REPO, GH_TOKEN, RELEASE_BODY, TAG, jobs, publish, name, on (+13 more)

### Community 74 - "PDF Binary Writer"
Cohesion: 0.19
Nodes (13): buildPdf(), buildVectorPdf(), latin1Bytes(), num(), PdfBuilder, PdfEmbeddedFile, PdfExtGState, PdfForm (+5 more)

### Community 75 - "PDF.js Import Loader"
Cohesion: 0.16
Nodes (9): importPdfPages(), openPdf(), PdfSource, render(), renderPdfPage(), detectScan(), PT_TO_UNITS, sizeFactor() (+1 more)

### Community 76 - "Stroke Denoising & Freehand SVG"
Cohesion: 0.20
Nodes (12): denoise(), gridStep(), staircase, asStrokePoints(), centerLine(), getSvgPathFromStroke(), inputToPath(), smoothedToPath() (+4 more)

### Community 77 - "Dark Paper Ink Adaptation"
Cohesion: 0.24
Nodes (17): adapt(), adaptInk(), cache, contrast(), displayPaper(), flip(), fromLinear(), fromOklab() (+9 more)

### Community 78 - "Paper Component & Date Label"
Cohesion: 0.10
Nodes (19): PAGE_DATE, area, background, dateLabel, hasSvg, page, { part = "base" }, pdfRect (+11 more)

### Community 79 - "Scroll Mode Layout & Clamping"
Cohesion: 0.16
Nodes (12): columnBounds(), columnLayout(), offsetFrom(), PAGE_GAP, pageAtPoint(), pageAtY(), Size, Slot (+4 more)

### Community 80 - "Folder Picker & Fuzzy Search"
Cohesion: 0.13
Nodes (14): active, folders, {
    id,
    value = $bindable(),
    onchange,
  }, keydown(), normalize(), open, Option, options (+6 more)

### Community 81 - "Embedded RNPF Export Utility"
Cohesion: 0.20
Nodes (17): base64ToBytes(), bytesToBase64(), CHUNK_TYPE, crc32(), CRC_TABLE, embedInPng(), embedInSvg(), extractEmbeddedRnpf() (+9 more)

### Community 82 - "iOS App Icon Assets"
Cohesion: 0.12
Nodes (19): iOS AppIcon 20x20@1x (20x20px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@2x-1 (40x40px Notifications Variant, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@2x (40x40px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 20x20@3x (60x60px Notifications, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@1x (29x29px Settings, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@2x-1 (58x58px Settings Variant, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@2x (58x58px Settings, Diagonal Gradient Pencil & Plus), iOS AppIcon 29x29@3x (87x87px Settings, Diagonal Gradient Pencil & Plus) (+11 more)

### Community 83 - "GoodNotes Plugin Entrypoint"
Cohesion: 0.20
Nodes (12): str(), convert(), blob(), media(), index(), readNotebook(), activate(), importGoodNotes() (+4 more)

### Community 84 - "Version History UI & Restore"
Cohesion: 0.17
Nodes (11): busy, close(), confirming, d, run(), versions, listVersions(), openVersionCopy() (+3 more)

### Community 85 - "Copy Offset Deduplication"
Cohesion: 0.15
Nodes (11): coarseKey(), computeShapeKey(), isCopyOffset(), keys, origin(), shapeKey(), image, text (+3 more)

### Community 86 - "GoodNotes Protobuf Stroke Helpers"
Cohesion: 0.32
Nodes (16): f32(), num(), pb(), sub(), connector(), endpoint(), element(), parsePage() (+8 more)

### Community 87 - "App Runtime Dependencies"
Cohesion: 0.12
Nodes (17): dependencies, pdfjs-dist@^6, @tauri-apps/api@^2.12.5, @tauri-apps/plugin-dialog@^2.8.4, @tauri-apps/plugin-fs@^2.7.1, @tauri-apps/plugin-notification@~2.8.1, @tauri-apps/plugin-opener@^2.7.3, @tauri-apps/plugin-process@^2 (+9 more)

### Community 88 - "Export Regions Layout Logic"
Cohesion: 0.25
Nodes (13): coverContent(), FIXED_FORMATS, FixedFormat, fixedFormat(), FREE, isFree(), move(), nextRegion() (+5 more)

### Community 89 - "Closed Shape Fills & Picker"
Cohesion: 0.18
Nodes (10): MODES, {
    value,
    palette,
    ink,
    onchange,
    oncommit,
  }, fillFields(), FillMode, fillPathData(), isClosedShape(), isClosedStroke(), ShapeFill (+2 more)

### Community 90 - "Rust File Export Commands"
Cohesion: 0.19
Nodes (11): export_file(), export_files(), ExportedFile, finds_a_free_name(), free_path(), is_windows_reserved(), sanitize(), sanitizes_windows_names() (+3 more)

### Community 91 - "App Dev Dependencies"
Cohesion: 0.12
Nodes (16): devDependencies, @fontsource-variable/funnel-sans@^5.3.0, svelte@^5.57.3, svelte-check@^4.7.8, @tabler/icons-svelte@^3.52.0, tailwindcss@^4.3.5, @tauri-apps/cli@^2.12.5, @types/bun@^1.4.4 (+8 more)

### Community 92 - "Jot Page Picker Modal"
Cohesion: 0.13
Nodes (13): choose(), Chosen, chosen, close(), {
    current,
    onPick,
  }, JOT_PAGE_PICKER, loading, Notebook (+5 more)

### Community 93 - "Android Launcher Icon Assets"
Cohesion: 0.31
Nodes (16): Android hdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android hdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus), Android hdpi Round Launcher Icon (Circular-Cropped Pencil & Plus), Android mdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android mdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus), Android mdpi Round Launcher Icon (Circular-Cropped Pencil & Plus), Android xhdpi Adaptive Foreground Icon (Notes+ Warm-Gradient Pencil & Plus), Android xhdpi Launcher Icon (Notes+ Warm-Gradient Pencil & Plus) (+8 more)

### Community 94 - "Desktop & Windows Store Icons"
Cohesion: 0.13
Nodes (15): Notes+ Desktop App Icon 128x128 PNG, Notes+ Desktop App Icon 128x128@2x HiDPI PNG, Notes+ Desktop App Icon 32x32 PNG, Notes+ Desktop App Icon 64x64 PNG, Notes+ Master Desktop App Icon PNG (Tauri Master Raster), Notes+ Windows Store Square107x107Logo PNG, Notes+ Windows Store Square142x142Logo PNG, Notes+ Windows Store Square150x150Logo PNG (+7 more)

### Community 95 - "Scroll Page Image Cache"
Cohesion: 0.25
Nodes (12): cache, cachedImage(), imageKey(), imageScale(), pageDeps(), PageImage, renderImage(), sameDeps() (+4 more)

### Community 96 - "Zoom & Page View Controls"
Cohesion: 0.15
Nodes (10): atEnd, current, draft, editing, holdStart(), jotsOpen, pageCount, pageJots (+2 more)

### Community 97 - "Geometric Figures Tool"
Cohesion: 0.24
Nodes (9): arrowHead(), axis(), FIGURE_LABELS, figureIcon(), FIGURES, figureShapes(), ORIGIN_3D, shapeSvgPath() (+1 more)

### Community 98 - "Rust Presenter Commands"
Cohesion: 0.27
Nodes (7): AUDIENCE, PRESENTER, presenter_closed(), Presenting, set_presenter(), start_presenting(), stop_presenting()

### Community 99 - "Rust Version History Commands"
Cohesion: 0.38
Nodes (10): dir_for(), keep_version(), list_versions(), note_id(), NoteVersion, open_version_copy(), prune_versions(), restore_version() (+2 more)

### Community 100 - "Frontend Fonts & Freehand Deps"
Cohesion: 0.17
Nodes (11): description, @fontsource-variable/funnel-display@^5.3.0, perfect-freehand@^1.2.3, imports, #lib/*, license, name, type (+3 more)

### Community 101 - "Vite & SvelteKit Build Config"
Cohesion: 0.17
Nodes (9): @sveltejs/adapter-static@^4.0.0, @sveltejs/vite-plugin-svelte@^7.3.1, @tailwindcss/vite@^4.3.5, vite@^8.3.8, commit(), @sveltejs/adapter-static, @sveltejs/vite-plugin-svelte, @tailwindcss/vite (+1 more)

### Community 102 - "Page Clipboard & Asset Copying"
Cohesion: 0.33
Nodes (6): blockAsset(), freshCopy(), pageAssets(), page, PageClipboard, plural()

### Community 103 - "Imported Note Page Builder"
Cohesion: 0.32
Nodes (9): color(), finite(), template, toBlock(), toPage(), makeContentLayer(), makePatternLayer(), makePdfLayer() (+1 more)

### Community 104 - "Plugin Media Store Importer"
Cohesion: 0.33
Nodes (5): errorText(), importNotebook(), MediaStore, sniff(), ImportedMedia

### Community 106 - "CLI Argument & File URI Handler"
Cohesion: 0.27
Nodes (8): ArgsError, InvalidPath, decode_file_uri(), decodes_file_uris_with_spaces(), file_uris_with_a_host(), handle_args(), hex_val(), resolve_arg_path()

### Community 107 - "Linux Packaging Configuration"
Cohesion: 0.17
Nodes (11): bundle, linux, conflicts, desktopTemplate, replaces, deb, rpm, productName (+3 more)

### Community 108 - "Release Workflow Triggers & Jobs"
Cohesion: 0.17
Nodes (11): jobs, plugins, name, on, push, permissions, contents, name (+3 more)

### Community 109 - "Release Build Matrix Config"
Cohesion: 0.17
Nodes (12): env, name, needs, runs-on, strategy, NO_STRIP, name, os (+4 more)

### Community 110 - "Pen Presets Logic & Tests"
Cohesion: 0.31
Nodes (8): isCurrentPreset(), MAX_PRESETS, presetDot(), red, withoutPreset(), withPreset(), canSavePreset, savePreset()

### Community 112 - "Rust PNG Clipboard Command"
Cohesion: 0.27
Nodes (5): CLIPBOARD, copy_image(), copy_png(), copy_text(), with_clipboard()

### Community 113 - "Rust Jot Down Commands"
Cohesion: 0.40
Nodes (7): JotNote, JotPageRef, list_jot_notes(), load_jot_notes(), parse_jot_value(), save_jot_notes(), set_jot_notes()

### Community 114 - "Release Workflow Build Steps"
Cohesion: 0.25
Nodes (11): steps, steps, steps, steps, id, if, name, run (+3 more)

### Community 115 - "Frontend NPM Scripts"
Cohesion: 0.20
Nodes (10): scripts, bindings, build, check, check:watch, dev, prebuild, preview (+2 more)

### Community 116 - "Hold-to-Reorder Gesture"
Cohesion: 0.27
Nodes (3): HoldReorder, HoldReorderOptions, Press

### Community 117 - "Toolbar Preset Reordering"
Cohesion: 0.20
Nodes (10): moveItem(), applyPreset(), closeEditor(), deleteColor(), persistColors(), presetLabel(), presetMenu(), presetReorder (+2 more)

### Community 118 - "Library Draggable Action"
Cohesion: 0.31
Nodes (7): draggable(), begin(), end(), onCancel(), onDown(), onMove(), onUp()

### Community 119 - "Release Workflow Environment"
Cohesion: 0.20
Nodes (10): BODY, GH_TOKEN, GITHUB_TOKEN, PRERELEASE, RELEASE_ID, REPO, TAG, TAURI_SIGNING_PRIVATE_KEY (+2 more)

### Community 120 - "Release Action Parameters"
Cohesion: 0.22
Nodes (9): with, args, includeUpdaterJson, projectPath, releaseId, tag-name, tagName, tauriScript (+1 more)

### Community 121 - "Block Z-Order Arrangement"
Cohesion: 0.32
Nodes (3): Arrange, arrange(), blocks

### Community 122 - "Share Copy Stripping Logic"
Cohesion: 0.29
Nodes (5): shareCopy(), ShareOptions, fresh, none, note

### Community 123 - "GoodNotes Plugin Manifest"
Cohesion: 0.25
Nodes (7): apiVersion, author, description, id, main, name, version

### Community 124 - "Palette Fuzzy Ranking"
Cohesion: 0.57
Nodes (5): fold(), fuzzyScore(), isBoundary(), rank(), wordScore()

### Community 125 - "TypeScript Configuration"
Cohesion: 0.29
Nodes (6): compilerOptions, sourceMap, strict, extends, include, $app/tsconfig

### Community 126 - "GoodNotes Package Scripts"
Cohesion: 0.29
Nodes (6): name, private, scripts, build, test, type

### Community 127 - "Color Input & Swatch Controls"
Cohesion: 0.33
Nodes (3): draft, {
    id,
    value = $bindable(),
    onChange,
    label,
    description,
    placeholder,
  }, {
    value = $bindable(),
    onchange,
  }

### Community 130 - "Default Tauri Capabilities"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 131 - "Plugin Consent Capabilities"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 132 - "Release Draft Job"
Cohesion: 0.33
Nodes (6): name, needs, outputs, runs-on, draft, id

### Community 133 - "UI Style & Testing Guidelines"
Cohesion: 0.50
Nodes (3): Notifications and Popup History, Component Class Sets and Touch Targets, Semantic Colour Tokens (Catppuccin Mocha)

### Community 136 - "Release Notes Job"
Cohesion: 0.40
Nodes (5): notes, name, outputs, runs-on, body

### Community 138 - "Release Updater Config"
Cohesion: 0.50
Nodes (3): bundle, createUpdaterArtifacts, $schema

## Knowledge Gaps
- **114 isolated node(s):** `Args`, `Index`, `Rnpf`, `Tauri`, `$app/tsconfig` (+109 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1294 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **20 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `create_main_window()` connect `Tauri App Setup & Paths` to `Drop Overlay & Present Protocol`?**
  _High betweenness centrality (0.303) - this node is a cross-community bridge._
- **What connects `Args`, `Index`, `Rnpf` to the rest of the system?**
  _114 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Canvas State & Tools` be split into smaller, more focused modules?**
  _Cohesion score 0.04597701149425287 - nodes in this community are weakly interconnected._
- **Why does `webview_data_dir()` connect `Tauri App Setup & Paths` to `Rust Presenter Commands`, `Rust Plugin Host`, `Multi-Window Lifecycle`?**
  _High betweenness centrality (0.044) - this node is a cross-community bridge._
- **Should `Plugin API & Registries` be split into smaller, more focused modules?**
  _Cohesion score 0.055811571940604196 - nodes in this community are weakly interconnected._
- **Why does `run()` connect `Tauri App Setup & Paths` to `CLI Argument & File URI Handler`, `OS Drag-Drop & Tauri Events`, `Rust Plugin Host`?**
  _High betweenness centrality (0.040) - this node is a cross-community bridge._
- **Should `Lasso Selection & Cropping` be split into smaller, more focused modules?**
  _Cohesion score 0.05129561078794289 - nodes in this community are weakly interconnected._