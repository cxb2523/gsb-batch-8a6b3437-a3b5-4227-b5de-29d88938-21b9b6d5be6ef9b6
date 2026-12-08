import type {ReactNode} from 'react';
import {FONT_FAMILIES, FONT_WEIGHTS, type Element, type FontFamily, type FontWeight, type Layout, type TextTag} from '../types';

const WEIGHT_NAMES: Record<number, string> = {400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold'};
const FAMILY_NAMES: Record<string, string> = {'sans-serif': 'Sans serif (Arial)', serif: 'Serif (Times)', monospace: 'Monospace (Courier)'};
import {descendants, palette, similarTo, TYPE_LABELS} from './model';

type Props = {
  layout: Layout; element: Element; onChange: (patch: Partial<Element>) => void;
  onApplyToSimilar: (ids: string[]) => void; onRetype: (type: string) => void;
  /** Dark scheme colours for this element, when the page has a dark mode version. */
  dark?: {background?: string; border?: string; color?: string};
  children?: ReactNode;
};

/** A dark scheme colour: shows the worked-out value; picking one overrides it until reset. */
function DarkColourField({label, value, custom, onChange}: {label: string; value: string; custom: boolean; onChange: (c: string | null) => void}) {
  return <div className="sw-field sw-dark-field">
    <span>{label}</span>
    <div className="sw-swatches">
      <input type="color" aria-label={'Dark ' + label.toLowerCase()} value={value} onChange={e => onChange(e.target.value)}/>
      <code>{value.toUpperCase()}</code>
      {custom ? <button className="sw-link" onClick={() => onChange(null)}>Use automatic</button> : <span className="sw-muted">Automatic</span>}
    </div>
  </div>;
}

function NumberField({label, value, min = 0, max = 10000, step = 1, onChange}: {
  label: string; value: number; min?: number; max?: number; step?: number; onChange: (n: number) => void;
}) {
  return <label className="sw-field">{label}
    <input aria-label={label} type="number" min={min} max={max} step={step} value={Math.round(value * 100) / 100}
      onChange={e => { const n = e.currentTarget.valueAsNumber; if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n))); }}/>
  </label>;
}

function ColorField({label, value, swatches, onChange}: {label: string; value: string; swatches: string[]; onChange: (c: string) => void}) {
  return <div className="sw-field">
    <span>{label}</span>
    <div className="sw-swatches">
      {swatches.map(c => <button key={c} className={'sw-swatch' + (c === value.toLowerCase() ? ' on' : '')} style={{background: c}}
        aria-label={`${label} ${c}`} aria-pressed={c === value.toLowerCase()} onClick={() => onChange(c)}/>)}
      <input type="color" aria-label={label} value={value} onChange={e => onChange(e.target.value)}/>
      <code>{value.toUpperCase()}</code>
    </div>
  </div>;
}

export function StyleTab({layout, element: e, onChange, onApplyToSimilar, onRetype, dark, children}: Props) {
  const swatches = palette(layout);
  const similar = similarTo(layout, e);
  const hasText = e.type === 'text' || e.type === 'button';
  const hasBox = e.type === 'container' || e.type === 'button' || e.type === 'input';
  const confidence = e.confidence;
  return <div className="sw-tab-body">
    <label className="sw-field">Element type
      <select aria-label="Element type" value={e.type} onChange={ev => onRetype(ev.target.value)}>
        {['text', 'button', 'input', 'container', ...(e.src ? ['image'] : [])].map(t => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
      </select>
    </label>

    {e.type === 'text' && <label className="sw-field">Role in the code
      <select aria-label="Text role" value={e.tag ?? ''} onChange={ev => onChange({tag: (ev.target.value || null) as TextTag | null})}>
        <option value="">Automatic</option>
        <option value="h1">Heading 1</option><option value="h2">Heading 2</option><option value="h3">Heading 3</option>
        <option value="p">Paragraph</option><option value="a">Link</option><option value="div">Plain text</option>
      </select>
    </label>}
    {hasText && <label className="sw-field">{e.type === 'button' ? 'Label' : 'Text'}
      <textarea rows={e.type === 'text' ? 3 : 1} aria-label="Element text" maxLength={10000} value={e.text ?? ''} onChange={ev => onChange({text: ev.target.value})}/>
    </label>}
    {e.type === 'input' && <label className="sw-field">Placeholder
      <input aria-label="Placeholder" maxLength={500} value={e.placeholder ?? ''} onChange={ev => onChange({placeholder: ev.target.value})}/>
    </label>}

    {hasBox && <>
      <ColorField label="Fill" value={e.background ?? '#ffffff'} swatches={swatches} onChange={c => onChange({background: c})}/>
      <div className="sw-grid">
        <NumberField label="Corner radius" value={e.radius ?? 0} max={5000} onChange={n => onChange({radius: n, geometry: 'rounded-rectangle'})}/>
        <NumberField label="Border width" value={e.border_width ?? 1} max={50} onChange={n => onChange({border_width: n})}/>
      </div>
      <ColorField label="Border" value={e.border ?? '#cbd5e1'} swatches={swatches} onChange={c => onChange({border: c})}/>
    </>}

    {(hasText || e.type === 'input') && <>
      <ColorField label="Text colour" value={e.color ?? (e.type === 'button' ? '#ffffff' : '#172554')} swatches={swatches} onChange={c => onChange({color: c})}/>
      <div className="sw-grid">
        <NumberField label="Font size" min={1} max={500} value={e.font_size ?? (e.type === 'text' ? Math.round(e.height * .95) : e.type === 'input' ? 16 : 20)} onChange={n => onChange({font_size: n})}/>
        <label className="sw-field">Weight
          <select aria-label="Font weight" value={e.font_weight ?? 400} onChange={ev => onChange({font_weight: Number(ev.target.value) as FontWeight})}>
            {FONT_WEIGHTS.map(w => <option key={w} value={w}>{WEIGHT_NAMES[w]}</option>)}
          </select>
        </label>
        <label className="sw-field">Font
          <select aria-label="Font family" value={e.font_family ?? 'sans-serif'} onChange={ev => onChange({font_family: ev.target.value as FontFamily})}>
            {FONT_FAMILIES.map(f => <option key={f} value={f}>{FAMILY_NAMES[f] ?? f}</option>)}
          </select>
        </label>
        {hasText && <NumberField label="Line height" min={.5} max={3} step={.1} value={e.line_height ?? (e.type === 'button' ? 1.2 : 1)} onChange={n => onChange({line_height: n})}/>}
      </div>
      {hasText && <div className="sw-row">
        <div className="sw-segment" role="group" aria-label="Text alignment">
          {(['left', 'center', 'right'] as const).map(a => <button key={a} aria-pressed={(e.text_align ?? (e.type === 'button' ? 'center' : 'left')) === a} onClick={() => onChange({text_align: a})}>{a[0].toUpperCase() + a.slice(1)}</button>)}
        </div>
        <label className="sw-check"><input type="checkbox" aria-label="Wrap text" checked={e.wrap ?? false} onChange={ev => onChange({wrap: ev.target.checked})}/>Wrap</label>
      </div>}
    </>}

    {layout.dark_mode && e.type !== 'image' && dark && <div className="sw-card sw-dark">
      <strong>Dark mode colours</strong>
      {hasBox && dark.background && <DarkColourField label="Fill" value={dark.background} custom={!!e.dark_background} onChange={c => onChange({dark_background: c})}/>}
      {hasBox && dark.border && <DarkColourField label="Border" value={dark.border} custom={!!e.dark_border} onChange={c => onChange({dark_border: c})}/>}
      {dark.color && <DarkColourField label="Text colour" value={dark.color} custom={!!e.dark_color} onChange={c => onChange({dark_color: c})}/>}
    </div>}

    {e.type === 'image' && <p className="sw-muted">This graphic is an embedded image. Move or resize it on the canvas, or pull its text out below.</p>}
    {children}

    {similar.length > 0 && <div className="sw-callout">
      <strong>{similar.length} similar {similar.length === 1 ? (TYPE_LABELS[e.type] ?? e.type).toLowerCase() : 'layers'}</strong>
      <span>Same type and size as this one. Copy this style to all of them in one step.</span>
      <button className="sw-primary small" onClick={() => onApplyToSimilar(similar.map(s => s.id))}>Apply style to {similar.length}</button>
    </div>}

    {confidence !== undefined && <div className="sw-confidence">
      <div><span>Detected as {TYPE_LABELS[e.type] ?? e.type}</span><span>{Math.round(confidence * 100)}% sure</span></div>
      <div className="sw-meter" aria-hidden="true"><span style={{width: `${Math.round(confidence * 100)}%`}} className={confidence < .7 ? 'low' : ''}/></div>
    </div>}
  </div>;
}

export function PositionTab({layout, element: e, onChange, onOrder}: {
  layout: Layout; element: Element; onChange: (patch: Partial<Element>) => void; onOrder: (direction: 'front' | 'back' | 'forward' | 'backward') => void;
}) {
  const inside = descendants(layout, e.id);
  const containers = layout.elements.filter(c => c.type === 'container' && c.id !== e.id && !inside.has(c.id));
  const align = (axis: 'x' | 'y', at: number) => {
    const extent = axis === 'x' ? layout.viewport.width : layout.viewport.height;
    const length = axis === 'x' ? e.width : e.height;
    onChange({[axis]: Math.max(0, Math.round((extent - length) * at))});
  };
  return <div className="sw-tab-body">
    <div className="sw-grid">
      <NumberField label="X position" value={e.x} onChange={n => onChange({x: n})}/>
      <NumberField label="Y position" value={e.y} onChange={n => onChange({y: n})}/>
      <NumberField label="Width" min={1} value={e.width} onChange={n => onChange({width: n})}/>
      <NumberField label="Height" min={1} value={e.height} onChange={n => onChange({height: n})}/>
    </div>
    <div className="sw-field"><span>Align to page</span>
      <div className="sw-segment wide" role="group" aria-label="Align to page">
        <button onClick={() => align('x', 0)} aria-label="Align left">Left</button>
        <button onClick={() => align('x', .5)} aria-label="Align center horizontally">↔</button>
        <button onClick={() => align('x', 1)} aria-label="Align right">Right</button>
        <button onClick={() => align('y', 0)} aria-label="Align top">Top</button>
        <button onClick={() => align('y', .5)} aria-label="Align center vertically">↕</button>
        <button onClick={() => align('y', 1)} aria-label="Align bottom">Bottom</button>
      </div>
    </div>
    <div className="sw-field"><span>Layer order</span>
      <div className="sw-segment wide" role="group" aria-label="Layer order">
        <button onClick={() => onOrder('back')}>To back</button>
        <button onClick={() => onOrder('backward')}>Back</button>
        <button onClick={() => onOrder('forward')}>Forward</button>
        <button onClick={() => onOrder('front')}>To front</button>
      </div>
    </div>
    <label className="sw-field">Inside
      <select aria-label="Parent layer" value={e.parent_id ?? ''} onChange={ev => onChange({parent_id: ev.target.value || null})}>
        <option value="">Page (no parent)</option>
        {containers.map(c => <option key={c.id} value={c.id}>{c.text || `Box at ${Math.round(c.x)}, ${Math.round(c.y)}`}</option>)}
      </select>
    </label>
    <p className="sw-muted">Arrow keys move 1 px, Shift + arrow 10 px. Moving a box does not move what is inside it.</p>
  </div>;
}

