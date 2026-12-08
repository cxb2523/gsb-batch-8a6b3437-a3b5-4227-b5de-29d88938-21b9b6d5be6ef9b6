import {useEffect, useState} from 'react';
import type {Element, Layout} from '../types';
import {layerName, needsReview, similarTo, TYPE_LABELS} from './model';

const CHOICES: [string, string][] = [
  ['button', 'Click to act'], ['input', 'Type into it'], ['text', 'Just words'], ['container', 'Plain box'], ['image', 'Keep as picture'],
];

/** One unsure element at a time: show the original pixels, ask what it is, move on. */
export default function ReviewPanel({layout, source, current, onDecide, onSkip, onAcceptAll}: {
  layout: Layout; source: string; current: Element | undefined;
  onDecide: (ids: string[], type: string) => void; onSkip: () => void; onAcceptAll: () => void;
}) {
  const queue = layout.elements.filter(needsReview);
  const [choice, setChoice] = useState<string | null>(null);
  const [applySimilar, setApplySimilar] = useState(true);
  const options = CHOICES.filter(([t]) => t !== 'image' || current?.src).map(([t]) => t);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]') || e.ctrlKey || e.metaKey || e.altKey) return;
      const index = Number(e.key) - 1;
      if (index >= 0 && index < options.length) { e.preventDefault(); setChoice(options[index]); }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [options.join()]);
  if (!current) return <div className="sw-review sw-tab-body">
    <div className="sw-done">
      <strong>All checked</strong>
      <p className="sw-muted">Nothing left that the detector was unsure about. Switch back to Design to keep editing.</p>
    </div>
  </div>;
  const picked = choice ?? current.type;
  const twins = similarTo(layout, current).filter(needsReview);
  const box = 248, scale = Math.min(box / Math.max(current.width + 32, 1), 140 / Math.max(current.height + 32, 1), 4);
  const left = -(current.x - 16) * scale, top = -(current.y - 16) * scale;
  const done = layout.elements.filter(e => e.confidence === 1).length;
  return <div className="sw-review sw-tab-body">
    <div className="sw-review-progress">
      <span>{queue.length} left to check</span>
      <div className="sw-meter" aria-hidden="true"><span style={{width: `${Math.round(done / Math.max(1, done + queue.length) * 100)}%`}}/></div>
    </div>
    <h3>What is “{layerName(current).slice(0, 40)}”?</h3>
    <p className="sw-muted">Detected as {TYPE_LABELS[current.type] ?? current.type}, {Math.round((current.confidence ?? 0) * 100)}% sure. Here it is in your screenshot:</p>
    <div className="sw-review-crop" role="img" aria-label="The element in the original screenshot"
      style={{backgroundImage: `url(${source})`, backgroundSize: `${layout.viewport.width * scale}px ${layout.viewport.height * scale}px`, backgroundPosition: `${left}px ${top}px`}}>
      <span style={{left: 16 * scale, top: 16 * scale, width: current.width * scale, height: current.height * scale}}/>
    </div>
    <div className="sw-choices" role="radiogroup" aria-label="Element type">
      {CHOICES.filter(([t]) => options.includes(t)).map(([type, hint], i) =>
        <button key={type} role="radio" aria-checked={picked === type} className={picked === type ? 'on' : ''} onClick={() => setChoice(type)}>
          <kbd>{i + 1}</kbd><strong>{TYPE_LABELS[type]}</strong><small>{hint}</small>
        </button>)}
    </div>
    {twins.length > 0 && <label className="sw-check"><input type="checkbox" checked={applySimilar} onChange={e => setApplySimilar(e.target.checked)}/>Also apply to {twins.length} similar {twins.length === 1 ? 'layer' : 'layers'}</label>}
    <div className="sw-row">
      <button onClick={() => { setChoice(null); onSkip(); }}>Skip</button>
      <button className="sw-primary" onClick={() => { onDecide([current.id, ...(applySimilar ? twins.map(t => t.id) : [])], picked); setChoice(null); }}>Confirm and next →</button>
    </div>
    {queue.length > 1 && <button className="sw-link" onClick={onAcceptAll}>Accept all {queue.length} as they are</button>}
  </div>;
}
