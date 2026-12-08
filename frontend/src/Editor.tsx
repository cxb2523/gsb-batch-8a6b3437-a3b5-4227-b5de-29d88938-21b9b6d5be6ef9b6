import {useCallback, useEffect, useMemo, useRef, useState, type PointerEvent} from 'react';
import {examples} from './examples';
import ImageTextExtraction from './ImageTextExtraction';
import ExportMenu, {EXPORT_NAMES, type ExportKind} from './ExportMenu';
import {openStackBlitzWindow, postToStackBlitz} from './stackblitz';

const DARK_MEDIA = '@media (prefers-color-scheme: dark){';
import QualityCheck from './QualityCheck';
import RegionReconstruction from './RegionReconstruction';
import {mergeRegion, type Region} from './region';
import LayerMenu from './editor/LayerMenu';
import Tour, {tourSeen} from './editor/Tour';
import {downloadBackup} from './projectBackup';
import {prepareImage} from './InsertTools';
import {notify} from './Notifications';
import type {Element, Layout} from './types';
import {apiRequest, navigate, saveProject, type Project, type Result} from './projects';
import LayerTree from './editor/LayerTree';
import {PositionTab, StyleTab} from './editor/Inspector';
import ReviewPanel from './editor/ReviewPanel';
import {needsReview, retype, similarTo, STYLE_KEYS, TYPE_LABELS} from './editor/model';
import './editor/editor.css';

type Mode = 'design' | 'review' | 'code';
type Tab = 'style' | 'position' | 'checks';
type Gesture = {element: Element; x: number; y: number; resize: boolean};

const PREVIEW_CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data:; form-action 'none'">`;
const MAX_ELEMENTS = 500;

function Icon({d, label}: {d: string; label?: string}) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden={label ? undefined : true} role={label ? 'img' : undefined} aria-label={label}><path d={d}/></svg>;
}

export default function Editor({project}: {project: Project}) {
  const guide = examples.find(e => e.id === project.exampleId);
  const [showGuide, setShowGuide] = useState(true);

  // Document and history
  const [draft, setDraft] = useState(project.layout);
  const [past, setPast] = useState<Layout[]>([]), [future, setFuture] = useState<Layout[]>([]);
  const [selected, setSelected] = useState('');
  const chosen = draft.elements.find(e => e.id === selected);

  // Preview and saving
  const [result, setResult] = useState<Result | null>(null);
  const [pending, setPending] = useState(true), [error, setError] = useState(''), [retry, setRetry] = useState(0);
  const [saved, setSaved] = useState(true), [saveError, setSaveError] = useState('');
  const [exporting, setExporting] = useState(false);

  // Workspace
  const [mode, setMode] = useState<Mode>('design');
  const [previewDark, setPreviewDark] = useState(false);
  // First-time tour: opens once the first preview is on screen, unless it was finished or skipped before.
  const [tourOpen, setTourOpen] = useState(false);
  const tourChecked = useRef(false);
  const [tab, setTab] = useState<Tab>('style');
  const [codeTab, setCodeTab] = useState<'html' | 'css'>('html');
  const [layersOpen, setLayersOpen] = useState(() => window.innerWidth > 900);
  const [inspectorOpen, setInspectorOpen] = useState(() => window.innerWidth > 900);
  const [regionOpen, setRegionOpen] = useState(false);
  // Right-click menu, and a region to detect again that it hands to the region tool.
  const [menu, setMenu] = useState<{id: string; x: number; y: number} | null>(null);
  const [redetect, setRedetect] = useState<{region: Region; key: number} | null>(null);
  const [zoom, setZoom] = useState<number | null>(null), [size, setSize] = useState({width: 800, height: 600});
  const [compare, setCompare] = useState(false), [compareMode, setCompareMode] = useState<'slider' | 'overlay'>('slider'), [opacity, setOpacity] = useState(50);
  const [heatmap, setHeatmap] = useState<string | null>(null), [showHeatmap, setShowHeatmap] = useState(true);
  const [motion, setMotion] = useState<Element | null>(null);
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  const [artboard, setArtboard] = useState<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLDivElement>(null), fileInput = useRef<HTMLInputElement>(null);
  const version = useRef(0), saveChain = useRef(Promise.resolve()), gesture = useRef<Gesture | null>(null);

  const scale = zoom ?? Math.min(1, Math.max(100, size.width - 96) / draft.viewport.width, Math.max(100, size.height - 120) / draft.viewport.height);
  const reviewQueue = useMemo(() => draft.elements.filter(needsReview), [draft]);
  const reviewCurrent = mode !== 'review' ? undefined
    : (chosen && needsReview(chosen) ? chosen : reviewQueue.find(e => !skipped.has(e.id)) ?? reviewQueue[0]);

  useEffect(() => {
    const media = window.matchMedia('(max-width:900px)');
    const collapse = () => { if (media.matches) { setLayersOpen(false); setInspectorOpen(false); } };
    media.addEventListener('change', collapse);
    return () => media.removeEventListener('change', collapse);
  }, []);
  useEffect(() => {
    if (!canvas.current) return;
    const observer = new ResizeObserver(([e]) => setSize({width: e.contentRect.width, height: e.contentRect.height}));
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, [mode]);
  useEffect(() => { if (reviewCurrent && reviewCurrent.id !== selected) setSelected(reviewCurrent.id); }, [reviewCurrent?.id]); // keep the canvas on the item being reviewed
  useEffect(() => setHeatmap(null), [draft]); // a quality check only describes the draft it was run on

  // Live preview: HTML and CSS only. Zip exports are built when the user downloads.
  useEffect(() => {
    const controller = new AbortController(), v = version.current;
    setPending(true); setError('');
    const timer = setTimeout(async () => {
      try {
        const next = await apiRequest('/render?exports=false', JSON.stringify(draft), 'application/json', controller.signal);
        if (!controller.signal.aborted && v === version.current) { setResult(next); setPending(false); }
      } catch (e) {
        if (!controller.signal.aborted && v === version.current) { setError(e instanceof Error ? e.message : 'Preview failed.'); setPending(false); }
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [draft, retry]);

  // Autosave, batched so dragging or typing does not write to IndexedDB on every change.
  // Pending changes are written at least every 2 s, and immediately when the page is hidden,
  // closed or left, so a quick reload never loses the last edits.
  const unsaved = useRef<Layout | null>(null), lastSave = useRef(0), alive = useRef(true);
  const persist = useCallback(() => {
    const layout = unsaved.current;
    if (!layout) return;
    unsaved.current = null;
    lastSave.current = Date.now();
    saveChain.current = saveChain.current.catch(() => {}).then(async () => { await saveProject({...project, layout, updatedAt: Date.now()}); });
    saveChain.current
      .then(() => { if (alive.current && !unsaved.current) { setSaved(true); setSaveError(''); } })
      .catch(() => { if (alive.current) setSaveError('Autosave failed. Keep this page open and export your work.'); });
  }, [project]);
  useEffect(() => {
    unsaved.current = draft;
    setSaved(false);
    if (Date.now() - lastSave.current > 2000) { persist(); return; }
    const timer = setTimeout(persist, 400);
    return () => clearTimeout(timer);
  }, [draft, persist]);
  useEffect(() => {
    alive.current = true;
    const flush = () => persist();
    const hidden = () => { if (document.visibilityState === 'hidden') persist(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => { window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', hidden); persist(); alive.current = false; };
  }, [persist]);

  const commit = useCallback((next: Layout) => {
    version.current++;
    setPending(true);
    setPast(p => [...p.slice(-49), draft]);
    setFuture([]);
    setDraft(next);
  }, [draft]);

  function change(patch: Partial<Element>, id = selected) {
    const target = draft.elements.find(e => e.id === id);
    if (!target) return;
    const keys = Object.keys(patch) as (keyof Element)[];
    if (keys.every(k => target[k] === patch[k])) return; // nothing actually changed
    commit({...draft, elements: draft.elements.map(e => e.id === id ? {...e, ...patch} : e)});
  }
  function undo() {
    if (!past.length) return;
    version.current++; setPending(true);
    setFuture(f => [draft, ...f]); setDraft(past[past.length - 1]); setPast(p => p.slice(0, -1));
  }
  function redo() {
    if (!future.length) return;
    version.current++; setPending(true);
    setPast(p => [...p, draft]); setDraft(future[0]); setFuture(f => f.slice(1));
  }
  function remove() {
    if (!chosen) return;
    commit({...draft, elements: draft.elements.filter(e => e.id !== chosen.id).map(e => e.parent_id === chosen.id ? {...e, parent_id: null} : e)});
    setSelected('');
  }
  function duplicate() {
    if (!chosen || draft.elements.length >= MAX_ELEMENTS) return;
    const copy = {...chosen, id: 'copy-' + crypto.randomUUID(), x: Math.min(10000, chosen.x + 16), y: Math.min(10000, chosen.y + 16)};
    commit({...draft, elements: [...draft.elements, copy]});
    setSelected(copy.id);
  }
  function openMenu(id: string, x: number, y: number) {
    setSelected(id); setMenu({id, x, y});
  }
  /** Re-run detection on the screenshot under one layer, with a small margin, and preview the result. */
  function detectAgain(id: string) {
    const e = draft.elements.find(item => item.id === id);
    if (!e) return;
    const pad = 6, W = draft.viewport.width, H = draft.viewport.height;
    let x = Math.max(0, Math.floor(e.x - pad)), y = Math.max(0, Math.floor(e.y - pad));
    let right = Math.min(W, Math.ceil(e.x + e.width + pad)), bottom = Math.min(H, Math.ceil(e.y + e.height + pad));
    // The detector needs at least 16 × 16 pixels.
    if (right - x < 16) { x = Math.max(0, Math.min(x, W - 16)); right = Math.min(W, x + 16); }
    if (bottom - y < 16) { y = Math.max(0, Math.min(y, H - 16)); bottom = Math.min(H, y + 16); }
    setMode('design'); setRedetect({region: {x, y, width: right - x, height: bottom - y}, key: Date.now()}); setRegionOpen(true);
  }
  function add(type: string, image: Partial<Element> = {}) {
    if (draft.elements.length >= MAX_ELEMENTS) { notify('This project already has 500 layers.'); return; }
    const preferredWidth = image.width ?? (type === 'container' ? 320 : type === 'text' ? 200 : 240);
    const preferredHeight = image.height ?? (type === 'container' ? 220 : type === 'text' ? 32 : 48);
    const ratio = Math.min(1, draft.viewport.width / preferredWidth, draft.viewport.height / preferredHeight);
    const width = Math.max(1, Math.round(preferredWidth * ratio)), height = Math.max(1, Math.round(preferredHeight * ratio));
    const element: Element = {
      id: 'added-' + crypto.randomUUID(), type, width, height,
      x: Math.max(0, Math.round((draft.viewport.width - width) / 2)), y: Math.max(0, Math.round((draft.viewport.height - height) / 2)),
      text: type === 'text' ? 'Your text' : type === 'button' ? 'Continue' : '', ...(type === 'input' ? {placeholder: 'Type here'} : {}),
      font_size: type === 'text' ? 24 : 16, color: type === 'button' ? '#f0f7db' : '#172e30',
      background: type === 'button' ? '#172e30' : '#ffffff', border: '#cbd5e1', border_width: type === 'button' ? 0 : 1,
      radius: type === 'text' ? 0 : 10, geometry: 'rounded-rectangle', ...(image.src ? {src: image.src} : {}),
    };
    commit({...draft, elements: type === 'container' ? [element, ...draft.elements] : [...draft.elements, element]});
    setSelected(element.id); setMode('design'); setTab('style');
  }
  async function addImage(file?: File) {
    if (!file) return;
    try { add('image', await prepareImage(file)); }
    catch (e) { notify(e instanceof Error ? e.message : 'Could not add image.'); }
  }
  function applyToSimilar(ids: string[]) {
    if (!chosen) return;
    const style = Object.fromEntries(STYLE_KEYS.filter(k => chosen[k] !== undefined).map(k => [k, chosen[k]]));
    commit({...draft, elements: draft.elements.map(e => ids.includes(e.id) ? {...e, ...style} : e)});
    notify(`Style copied to ${ids.length} ${ids.length === 1 ? 'layer' : 'layers'}. Undo restores them.`);
  }
  function setType(ids: string[], type: string) {
    commit({...draft, elements: draft.elements.map(e => ids.includes(e.id) ? retype(e, type) : e)});
  }
  function order(direction: 'front' | 'back' | 'forward' | 'backward') {
    if (!chosen) return;
    const list = draft.elements.filter(e => e.id !== chosen.id), index = draft.elements.findIndex(e => e.id === chosen.id);
    const at = direction === 'front' ? list.length : direction === 'back' ? 0
      : Math.max(0, Math.min(list.length, index + (direction === 'forward' ? 1 : -1)));
    list.splice(at, 0, chosen);
    commit({...draft, elements: list});
  }
  function reset() {
    const original = project.original.elements.find(e => e.id === selected);
    if (original) change(original);
  }
  function backup() {
    try { downloadBackup({...project, layout: draft}); notify('Editable project backup download requested.'); }
    catch (e) { setSaveError(e instanceof Error ? e.message : 'Could not create backup.'); }
  }
  async function download(kind: ExportKind) {
    if (exporting) return;
    setExporting(true);
    try {
      const full = await apiRequest('/render?only=' + kind, JSON.stringify(draft), 'application/json');
      const data = full.exports[kind];
      if (!data) throw new Error('This export is not available.');
      const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], {type: 'application/zip'}));
      const a = document.createElement('a');
      a.href = url; a.download = 'screenweave-' + kind + '.zip'; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify(EXPORT_NAMES[kind] + ' download requested.');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Export failed. Try again shortly.');
    } finally { setExporting(false); }
  }

  async function openOnline(kind: ExportKind) {
    if (exporting) return;
    const win = openStackBlitzWindow();
    if (!win) { notify('Your browser blocked the new tab. Allow pop-ups for this site, then try again.'); return; }
    setExporting(true);
    try {
      const full = await apiRequest('/render?files=true&only=' + kind, JSON.stringify(draft), 'application/json');
      if (!full.files) throw new Error('This project could not be prepared.');
      postToStackBlitz(kind, project.name, full.files);
      notify(EXPORT_NAMES[kind] + ' opened in StackBlitz.');
    } catch (e) {
      win.close();
      notify(e instanceof Error ? e.message : 'Could not open StackBlitz. Try again shortly.');
    } finally { setExporting(false); }
  }

  // Review mode
  function decide(ids: string[], type: string) {
    setType(ids, type);
    const next = reviewQueue.find(e => !ids.includes(e.id) && !skipped.has(e.id)) ?? reviewQueue.find(e => !ids.includes(e.id));
    setSelected(next?.id ?? '');
  }
  function skip() {
    if (!reviewCurrent) return;
    const nextSkipped = new Set(skipped).add(reviewCurrent.id);
    const next = reviewQueue.find(e => !nextSkipped.has(e.id));
    setSkipped(next ? nextSkipped : new Set());
    setSelected(next?.id ?? reviewQueue.find(e => e.id !== reviewCurrent.id)?.id ?? reviewCurrent.id);
  }
  function acceptAll() {
    commit({...draft, elements: draft.elements.map(e => needsReview(e) ? {...e, confidence: 1} : e)});
    setSelected('');
    notify('All layers accepted. Undo brings the review queue back.');
  }

  // Keyboard shortcuts
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (target.closest('input,textarea,select,[contenteditable=true],dialog')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); }
      else if (e.key === 'Escape') { if (regionOpen) setRegionOpen(false); else setSelected(''); }
      else if (chosen && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); remove(); }
      else if (chosen && mode !== 'code' && !mod && !e.altKey && e.key.startsWith('Arrow') && target.closest('.sw-canvas,.element-hit,body')) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0, dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        change({x: Math.max(0, Math.min(10000, chosen.x + dx)), y: Math.max(0, Math.min(10000, chosen.y + dy))});
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // Dragging and resizing on the canvas
  function start(e: PointerEvent<HTMLButtonElement>, element: Element, resize = false) {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    e.currentTarget.focus({preventScroll: true});
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelected(element.id);
    gesture.current = {element, x: e.clientX, y: e.clientY, resize};
    setMotion(null);
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const g = gesture.current;
    if (!g) return;
    const dx = Math.round((e.clientX - g.x) / scale), dy = Math.round((e.clientY - g.y) / scale);
    const fit = (n: number, min = 0) => Math.max(min, Math.min(10000, n));
    setMotion({
      ...g.element,
      x: g.resize ? g.element.x : fit(g.element.x + dx), y: g.resize ? g.element.y : fit(g.element.y + dy),
      width: g.resize ? fit(g.element.width + dx, 1) : g.element.width, height: g.resize ? fit(g.element.height + dy, 1) : g.element.height,
    });
  }
  function finish() {
    const g = gesture.current;
    if (motion && g && (motion.x !== g.element.x || motion.y !== g.element.y || motion.width !== g.element.width || motion.height !== g.element.height))
      commit({...draft, elements: draft.elements.map(e => e.id === motion.id ? motion : e)});
    gesture.current = null; setMotion(null);
  }
  function cancel() { gesture.current = null; setMotion(null); }

  useEffect(() => {
    if (!result || tourChecked.current) return;
    tourChecked.current = true;
    if (!tourSeen()) setTourOpen(true);
  }, [result]);

  // Dark preview: the export's dark rules apply when the visitor's system prefers dark; here they apply on request.
  const showDark = previewDark && !!draft.dark_mode;
  const previewCss = result ? (showDark ? result.css.replace(DARK_MEDIA, '@media all{') : result.css) : '';
  const srcDoc = result?.html.replace('<link rel="stylesheet" href="styles.css">', `${PREVIEW_CSP}<style>${previewCss}</style>`);
  const handle = motion?.id === selected ? motion : chosen;
  const similarCount = chosen ? similarTo(draft, chosen).length : 0;
  const saveLabel = saveError ? 'Not saved' : saved ? 'Saved on this device' : 'Saving…';

  return <div className="sw-editor">
    <header className="sw-top">
      <div className="sw-top-left">
        <button className="sw-back" onClick={() => navigate('/projects')} aria-label="← Projects">
          <span className="sw-logo" aria-hidden="true">S</span>
        </button>
        <div className="sw-title">
          <span>Projects /</span>
          <strong>{project.name}</strong>
        </div>
        <span className={'sw-save' + (saveError ? ' bad' : '')}>{saveLabel}</span>
      </div>
      <div className="sw-modes" role="tablist" aria-label="Editor mode">
        {(['design', 'review', 'code'] as const).map(m => <button key={m} role="tab" aria-selected={mode === m} onClick={() => { setMode(m); if (m === 'review') setSkipped(new Set()); }}>
          {m === 'design' ? 'Design' : m === 'review' ? 'Review' : 'Code'}
          {m === 'review' && reviewQueue.length > 0 && <span className="sw-badge">{reviewQueue.length}</span>}
        </button>)}
      </div>
      <div className="sw-top-right">
        <button className="sw-icon-btn sw-tour-btn" title="Show the editor tour" aria-label="Show the editor tour" onClick={() => { setMenu(null); setTourOpen(true); }}>?</button>
        <button className="sw-icon-btn" title="Undo (Ctrl Z)" aria-label="Undo" disabled={!past.length} onClick={undo}>↶</button>
        <button className="sw-icon-btn" title="Redo (Ctrl Shift Z)" aria-label="Redo" disabled={!future.length} onClick={redo}>↷</button>
        <ExportMenu disabled={exporting} tailwind onDownload={kind => void download(kind)} onBackup={backup} onOpenOnline={kind => void openOnline(kind)}/>
      </div>
    </header>

    {tourOpen && <Tour onClose={() => setTourOpen(false)}/>}
    {guide && showGuide && <div className="sw-banner example-guidance"><span><strong>Try this first</strong> {guide.task}</span><button aria-label="Dismiss example guidance" onClick={() => setShowGuide(false)}>×</button></div>}
    {(error || saveError) && <div className="sw-banner bad" role="alert">{error || saveError}{error && <button onClick={() => setRetry(r => r + 1)}>Retry preview</button>}</div>}

    <div className="sw-body">
      <nav className="sw-rail" aria-label="Tools">
        <button className={'sw-tool' + (!regionOpen ? ' on' : '')} aria-label="Select and move" title="Select and move" onClick={() => setRegionOpen(false)}><Icon d="M5 3l14 8-6 2-2 6z"/></button>
        <button className="sw-tool" aria-label="Add box" title="Add box" onClick={() => add('container')}><Icon d="M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/></button>
        <button className="sw-tool" aria-label="Add text" title="Add text" onClick={() => add('text')}><Icon d="M4 6h16M12 6v13M8 19h8"/></button>
        <button className="sw-tool" aria-label="Add button" title="Add button" onClick={() => add('button')}><Icon d="M4 8h16v8H4zM9 12h6"/></button>
        <button className="sw-tool" aria-label="Add input" title="Add input" onClick={() => add('input')}><Icon d="M3 8h18v8H3zM7 11v2"/></button>
        <button className="sw-tool" aria-label="Add image" title="Add image" onClick={() => fileInput.current?.click()}><Icon d="M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6"/></button>
        <input ref={fileInput} hidden type="file" accept="image/png,image/jpeg" aria-label="Image to insert" onChange={e => { void addImage(e.target.files?.[0]); e.target.value = ''; }}/>
        <span className="sw-rail-gap"/>
        <button className={'sw-tool' + (regionOpen ? ' on' : '')} aria-pressed={regionOpen} aria-label="Reconstruct region" title="Re-detect one area" onClick={() => { setRedetect(null); setRegionOpen(!regionOpen); setMode('design'); }}><Icon d="M4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4M9 12h6"/></button>
        <button className={'sw-tool sw-rail-end' + (layersOpen ? ' on' : '')} aria-pressed={layersOpen} aria-label="Show layers" title="Layers" onClick={() => setLayersOpen(!layersOpen)}><Icon d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5"/></button>
        <button className={'sw-tool' + (inspectorOpen ? ' on' : '')} aria-pressed={inspectorOpen} aria-label="Show properties" title="Properties" onClick={() => setInspectorOpen(!inspectorOpen)}><Icon d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4"/></button>
      </nav>

      {layersOpen && <LayerTree layout={draft} selected={selected} onSelect={id => { setSelected(id); if (!inspectorOpen && window.innerWidth > 900) setInspectorOpen(true); }} onMenu={openMenu} source={project.source}/>}
      {menu && chosen && chosen.id === menu.id && <LayerMenu x={menu.x} y={menu.y} title={'Layer: ' + (chosen.text || chosen.placeholder || TYPE_LABELS[chosen.type] || chosen.type).slice(0, 40)} onClose={() => setMenu(null)} items={[
        {label: 'Detect again', hint: 'Preview first', run: () => detectAgain(chosen.id)},
        {label: 'Duplicate', hint: 'Ctrl D', disabled: draft.elements.length >= MAX_ELEMENTS, run: duplicate},
        {label: 'Bring to front', run: () => order('front')},
        {label: 'Send to back', run: () => order('back')},
        {label: 'Delete', hint: 'Del', danger: true, run: remove},
      ]}/>}

      <main className="sw-stage" id="workspace">
        {mode === 'code' ? <section className="sw-code" aria-label="Generated code">
          <div className="sw-code-tabs" role="tablist">
            {(['html', 'css'] as const).map(t => <button key={t} role="tab" aria-selected={codeTab === t} onClick={() => setCodeTab(t)}>{t === 'html' ? 'index.html' : 'styles.css'}</button>)}
            <button className="sw-copy" disabled={!result} onClick={() => { if (result) void navigator.clipboard.writeText(codeTab === 'html' ? result.html : result.css).then(() => notify('Copied to clipboard.')); }}>Copy</button>
          </div>
          <pre><code>{result ? (codeTab === 'html' ? result.html : result.css) : 'Generating code…'}</code></pre>
        </section> : <div className="sw-canvas" ref={canvas}>
          {regionOpen && <div className="sw-region-float">
            <RegionReconstruction key={redetect?.key ?? 'tool'} initialRegion={redetect?.region} autoStart={!!redetect}
              source={project.source} layout={draft} scale={scale} artboard={artboard} open onClose={() => { setRegionOpen(false); setRedetect(null); }}
              onApply={(region, patch) => { commit(mergeRegion(draft, region, patch)); setSelected(''); notify('Region updated. Undo restores the previous elements.'); }}/>
          </div>}
          <div className="sw-holder" style={{minWidth: draft.viewport.width * scale + 96, minHeight: draft.viewport.height * scale + 120}}>
            <div ref={setArtboard} className={'sw-artboard artboard' + (compare ? ' hide-outlines' : '')} style={{width: draft.viewport.width * scale, height: draft.viewport.height * scale}}>
              <iframe title="Reconstructed website" sandbox="" srcDoc={srcDoc} style={{width: draft.viewport.width, height: draft.viewport.height, transform: `scale(${scale})`}}/>
              {compare && <img className="comparison-overlay" src={project.source} alt="Original screenshot overlay"
                style={compareMode === 'overlay' ? {opacity: opacity / 100} : {clipPath: `inset(0 ${100 - opacity}% 0 0)`}}/>}
              {compare && compareMode === 'slider' && <div className="comparison-divider" style={{left: opacity + '%'}} aria-hidden="true"><span>↔</span></div>}
              {heatmap && showHeatmap && <img className="quality-overlay" src={heatmap} alt="Visual differences highlighted in red"/>}
              {draft.elements.map(element => {
                const e = motion?.id === element.id ? motion : element;
                return <button key={e.id}
                  className={'element-hit' + (selected === e.id ? ' selected' : '') + (mode === 'review' && needsReview(e) ? ' unsure' : '')}
                  aria-label={`Select ${e.type} ${e.text || e.placeholder || e.id}`}
                  onClick={() => setSelected(e.id)} aria-haspopup="menu"
                  onContextMenu={event => { event.preventDefault(); openMenu(e.id, event.clientX, event.clientY); }}
                  onKeyDown={event => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); const box = event.currentTarget.getBoundingClientRect(); openMenu(e.id, box.left, box.bottom); } }}
                  onPointerDown={event => start(event, element)} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel}
                  style={{left: e.x * scale, top: e.y * scale, width: e.width * scale, height: e.height * scale}}/>;
              })}
              {handle && mode === 'design' && <button className="resize-handle" aria-label="Resize selected element"
                style={{left: (handle.x + handle.width) * scale - 5, top: (handle.y + handle.height) * scale - 5}}
                onPointerDown={e => start(e, chosen!, true)} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel}/>}
              {chosen && handle && mode === 'design' && !motion && !compare && !regionOpen && <div className="sw-float" role="toolbar" aria-label="Quick edits"
                style={{left: Math.max(0, Math.min(handle.x * scale, draft.viewport.width * scale - 340)), top: handle.y * scale > 52 ? handle.y * scale - 48 : (handle.y + handle.height) * scale + 10}}>
                <select aria-label="Quick element type" value={chosen.type} onChange={e => setType([chosen.id], e.target.value)}>
                  {['text', 'button', 'input', 'container', ...(chosen.src ? ['image'] : [])].map(t => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
                </select>
                {chosen.type !== 'image' && chosen.type !== 'text' && <label className="sw-float-color" title="Fill"><span style={{background: chosen.background ?? '#ffffff'}}/><input type="color" aria-label="Quick fill colour" value={chosen.background ?? '#ffffff'} onChange={e => change({background: e.target.value})}/></label>}
                {chosen.type !== 'image' && chosen.type !== 'container' && <label className="sw-float-color" title="Text colour"><span className="text" style={{borderBottomColor: chosen.color ?? '#172e30'}}>A</span><input type="color" aria-label="Quick text colour" value={chosen.color ?? '#172e30'} onChange={e => change({color: e.target.value})}/></label>}
                {chosen.type !== 'text' && chosen.type !== 'image' && <label className="sw-float-num" title="Corner radius">R<input type="number" aria-label="Quick corner radius" min={0} max={5000} value={chosen.radius ?? 0} onChange={e => { const n = e.currentTarget.valueAsNumber; if (Number.isFinite(n)) change({radius: Math.max(0, n), geometry: 'rounded-rectangle'}); }}/></label>}
                {(chosen.type === 'text' || chosen.type === 'button' || chosen.type === 'input') && <label className="sw-float-num" title="Font size">Aa<input type="number" aria-label="Quick font size" min={1} max={500} value={chosen.font_size ?? 16} onChange={e => { const n = e.currentTarget.valueAsNumber; if (Number.isFinite(n)) change({font_size: Math.max(1, Math.min(500, n))}); }}/></label>}
                {similarCount > 0 && <button onClick={() => applyToSimilar(similarTo(draft, chosen).map(s => s.id))}>Same in all {similarCount + 1}</button>}
                <button aria-label="Quick duplicate" title="Duplicate (Ctrl D)" onClick={duplicate}>⧉</button>
                <button aria-label="Quick delete" title="Delete" className="danger" onClick={remove}>✕</button>
              </div>}
            </div>
          </div>
        </div>}

        <footer className="sw-bar">
          <button className={compare ? 'on' : ''} aria-pressed={compare} onClick={() => setCompare(!compare)}>Compare original</button>
          {compare && <>
            <select aria-label="Comparison mode" value={compareMode} onChange={e => setCompareMode(e.target.value as 'slider' | 'overlay')}>
              <option value="slider">Before / after</option><option value="overlay">Overlay</option>
            </select>
            <label className="sw-slider"><span>{compareMode === 'slider' ? 'Original' : 'Draft'}</span>
              <input type="range" min="0" max="100" value={opacity} aria-label={compareMode === 'slider' ? 'Comparison divider' : 'Original opacity'} onChange={e => setOpacity(Number(e.target.value))}/>
              <span>{compareMode === 'slider' ? 'Draft' : 'Original'}</span>
            </label>
          </>}
          {draft.dark_mode && <div className="sw-segment sw-scheme" role="group" aria-label="Preview colour scheme">
            <button aria-pressed={!showDark} onClick={() => setPreviewDark(false)}>Light</button>
            <button aria-pressed={showDark} onClick={() => setPreviewDark(true)}>Dark</button>
          </div>}
          {heatmap && <label className="sw-check"><input type="checkbox" checked={showHeatmap} onChange={e => setShowHeatmap(e.target.checked)}/>Highlight differences</label>}
          <span className="sw-status" role="status"><span className={'sw-dot' + (pending || exporting ? ' busy' : error ? ' bad' : '')}/>{exporting ? 'Preparing export…' : pending ? 'Updating preview…' : error ? 'Preview unavailable' : 'Preview up to date'}</span>
          <span className="sw-dim">{draft.viewport.width} × {draft.viewport.height}</span>
          <div className="sw-zoom">
            <button aria-label="Zoom out" onClick={() => setZoom(Math.max(.1, scale - .1))}>−</button>
            <span>{Math.round(scale * 100)}%</span>
            <button aria-label="Zoom in" onClick={() => setZoom(Math.min(2, scale + .1))}>+</button>
            <button title="Fit screenshot to canvas" onClick={() => setZoom(null)}>Fit</button>
          </div>
        </footer>
      </main>

      {inspectorOpen && <aside className="sw-inspector" aria-label={mode === 'review' ? 'Review' : 'Properties'}>
        {mode === 'review'
          ? <ReviewPanel layout={draft} source={project.source} current={reviewCurrent} onDecide={decide} onSkip={skip} onAcceptAll={acceptAll}/>
          : <>
            <div className="sw-tabs" role="tablist" aria-label="Properties">
              {(['style', 'position', 'checks'] as const).map(t => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t === 'style' ? 'Style' : t === 'position' ? 'Position' : 'Checks'}</button>)}
            </div>
            {tab === 'checks' ? <div className="sw-tab-body">
              <QualityCheck source={project.source} result={result} layout={draft} disabled={pending || !!error} onHeatmap={value => { setHeatmap(value); setShowHeatmap(true); }}/>
              <div className="sw-card">
                <strong>Needs a check</strong>
                {reviewQueue.length ? <><p className="sw-muted">{reviewQueue.length} {reviewQueue.length === 1 ? 'layer was' : 'layers were'} detected with low confidence.</p><button onClick={() => setMode('review')}>Start review</button></> : <p className="sw-muted">Nothing flagged.</p>}
              </div>
            </div> : !chosen ? <div className="sw-tab-body">
              <div className="sw-empty">
                <strong>Nothing selected</strong>
                <p className="sw-muted">Click a part of the page or a layer to edit it. Use the tools on the left to add new layers.</p>
              </div>
              <div className="sw-card sw-page-settings">
                <strong>Page</strong>
                <label className="sw-check"><input type="checkbox" aria-label="Add a dark mode version" checked={!!draft.dark_mode}
                  onChange={e => { commit({...draft, dark_mode: e.target.checked || undefined}); setPreviewDark(e.target.checked); }}/>Add a dark mode version</label>
                <p className="sw-muted">Exports switch to dark colours when the visitor's device is set to dark. ScreenWeave works the colours out from yours, keeping text readable; change any of them on a selected layer.</p>
                {draft.dark_mode && result?.dark?.already_dark && <p className="sw-note">This design is already dark, so its dark version keeps the same colours. Change them on each layer if you want a different look.</p>}
                {draft.dark_mode && result?.dark && <div className="sw-field sw-dark-field"><span>Dark page colour</span>
                  <div className="sw-swatches">
                    <input type="color" aria-label="Dark page colour" value={result.dark.page} onChange={e => commit({...draft, dark_background: e.target.value})}/>
                    <code>{result.dark.page.toUpperCase()}</code>
                    {draft.dark_background ? <button className="sw-link" onClick={() => commit({...draft, dark_background: null})}>Use automatic</button> : <span className="sw-muted">Automatic</span>}
                  </div>
                </div>}
              </div>
            </div> : <>
              <div className="sw-actions">
                <span className="sw-kind">{TYPE_LABELS[chosen.type] ?? chosen.type}</span>
                <button onClick={duplicate} disabled={draft.elements.length >= MAX_ELEMENTS}>Duplicate</button>
                <button onClick={reset} disabled={!project.original.elements.some(e => e.id === selected)}>Reset</button>
                <button className="danger" onClick={remove}>Delete</button>
              </div>
              {tab === 'style'
                ? <StyleTab layout={draft} element={chosen} dark={result?.dark?.elements[chosen.id]} onChange={patch => change(patch)} onApplyToSimilar={applyToSimilar} onRetype={type => setType([chosen.id], type)}>
                  {chosen.type === 'image' && chosen.src && <ImageTextExtraction key={chosen.id + chosen.src.length} image={chosen} onApply={patch => {
                    if (draft.elements.length + patch.elements.length - 1 > MAX_ELEMENTS) { notify('Too many elements. Remove some layers first.'); return; }
                    const sx = chosen.width / patch.viewport.width, sy = chosen.height / patch.viewport.height;
                    const texts = patch.elements.filter(e => e.type === 'text').map(e => ({...e, id: 'text-' + crypto.randomUUID(), x: chosen.x + e.x * sx, y: chosen.y + e.y * sy, width: e.width * sx, height: e.height * sy, font_size: (e.font_size ?? 16) * Math.min(sx, sy), parent_id: chosen.id}));
                    commit({...draft, elements: [...draft.elements.map(e => e.id === chosen.id ? {...e, src: patch.elements[0].src} : e), ...texts]});
                    notify('Text extracted. Undo restores the original image.');
                  }}/>}
                </StyleTab>
                : <PositionTab layout={draft} element={chosen} onChange={patch => change(patch)} onOrder={order}/>}
            </>}
          </>}
      </aside>}
    </div>
  </div>;
}
