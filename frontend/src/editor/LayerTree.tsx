import {useMemo, useState} from 'react';
import type {Layout} from '../types';
import {layerName, layerTree, needsReview, TYPE_LABELS} from './model';

const ICONS: Record<string, string> = {text: 'T', button: '▣', input: '▭', container: '▢', image: '▧'};

export default function LayerTree({layout, selected, onSelect, onMenu, source}: {
  layout: Layout; selected: string; onSelect: (id: string) => void; source: string;
  /** Opens the layer's right-click menu at a screen position. */
  onMenu?: (id: string, x: number, y: number) => void;
}) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [showOriginal, setShowOriginal] = useState(true);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return layerTree(layout, collapsed);
    return layout.elements
      .filter(e => [layerName(e), e.type, TYPE_LABELS[e.type] ?? '', e.id].some(v => v.toLowerCase().includes(q)))
      .map(element => ({element, depth: 0, childCount: 0}));
  }, [layout, collapsed, query]);

  function toggle(id: string) {
    setCollapsed(c => { const next = new Set(c); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }

  return <aside className="sw-layers" aria-label="Layers">
    <div className="sw-panel-head">
      <strong>Layers</strong><span>{layout.elements.length}</span>
    </div>
    <label className="sw-search">
      <span>Find a layer</span>
      <input type="search" placeholder="Search text or type" value={query} onChange={e => setQuery(e.target.value)}/>
    </label>
    <div className="sw-layer-list" role="list">
      {rows.length === 0 && <p className="sw-muted">No layers match.</p>}
      {rows.map(({element: e, depth, childCount}) => <div key={e.id} role="listitem" className="sw-layer-row" style={{paddingLeft: 6 + depth * 14}}>
        {childCount > 0
          ? <button className="sw-twisty" aria-label={(collapsed.has(e.id) ? 'Expand ' : 'Collapse ') + layerName(e)} aria-expanded={!collapsed.has(e.id)} onClick={() => toggle(e.id)}>{collapsed.has(e.id) ? '▸' : '▾'}</button>
          : <span className="sw-twisty-space"/>}
        <button className={'sw-layer' + (selected === e.id ? ' active' : '')} aria-current={selected === e.id} onClick={() => onSelect(e.id)}
          aria-haspopup="menu" onContextMenu={ev => { if (!onMenu) return; ev.preventDefault(); onMenu(e.id, ev.clientX, ev.clientY); }}
          onKeyDown={ev => { if (onMenu && (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10'))) { ev.preventDefault(); const box = ev.currentTarget.getBoundingClientRect(); onMenu(e.id, box.left + 24, box.bottom); } }}>
          <span className="sw-layer-icon" aria-hidden="true">{ICONS[e.type] ?? '▢'}</span>
          <span className="sw-layer-name">{layerName(e)}</span>
          {needsReview(e) && <span className="sw-review-dot" title="Needs a check" aria-label="Needs a check"/>}
          <small>{TYPE_LABELS[e.type] ?? e.type}</small>
        </button>
      </div>)}
    </div>
    <div className="sw-original">
      <button className="sw-link" aria-expanded={showOriginal} onClick={() => setShowOriginal(!showOriginal)}>{showOriginal ? 'Hide' : 'Show'} original screenshot</button>
      {showOriginal && <img src={source} alt="Original screenshot"/>}
    </div>
  </aside>;
}
