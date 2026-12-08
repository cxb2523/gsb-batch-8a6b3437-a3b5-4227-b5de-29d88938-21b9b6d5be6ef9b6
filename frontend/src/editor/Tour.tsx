import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';

export const TOUR_KEY = 'sw-tour-seen';

type Step = {target: string; title: string; body: string};

const STEPS: Step[] = [
  {target: '.sw-artboard', title: 'Edit right on the page',
    body: 'Click any part to select it, drag to move it, and use the corner handle to resize. A small toolbar above the selection changes its type, colours and text size. Right-click a layer to detect it again.'},
  {target: '.sw-modes [role="tab"]:nth-child(2)', title: 'Check the unsure parts',
    body: 'Review shows the layers ScreenWeave was least sure about, one at a time, beside that part of your screenshot. Confirm or correct each one in a click.'},
  {target: '.export-menu', title: 'Take the code with you',
    body: 'Download HTML/CSS, React, Tailwind, Vue, Svelte or Next.js, or open it in StackBlitz. Project backup saves a copy you can keep editing.'},
  {target: '.sw-tour-btn', title: 'Need it again?',
    body: 'This button replays the tour. The Help page has answers to common questions.'},
];

export function tourSeen() {
  try { return localStorage.getItem(TOUR_KEY) === '1'; } catch { return true; }
}
export function rememberTour(seen: boolean) {
  try { if (seen) localStorage.setItem(TOUR_KEY, '1'); else localStorage.removeItem(TOUR_KEY); } catch { /* storage unavailable */ }
}

/** A short first-time tour: four cards pointing at the canvas, Review, Export and the tour button. */
export default function Tour({onClose}: {onClose: () => void}) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const [card, setCard] = useState<{left: number; top: number}>({left: 0, top: 0});
  const ref = useRef<HTMLDivElement>(null);
  const step = STEPS[index], last = index === STEPS.length - 1;

  const finish = useCallback(() => { rememberTour(true); onClose(); }, [onClose]);

  const place = useCallback(() => {
    const target = document.querySelector(step.target)?.getBoundingClientRect() ?? null;
    setBox(target);
    const own = ref.current?.getBoundingClientRect();
    const w = own?.width ?? 320, h = own?.height ?? 180, gap = 14;
    if (!target) { setCard({left: (innerWidth - w) / 2, top: (innerHeight - h) / 2}); return; }
    // Below the target if it fits, else above, else beside a large target (the canvas).
    let top = target.bottom + gap, left = target.left + target.width / 2 - w / 2;
    if (top + h > innerHeight - 8) top = target.top - h - gap;
    if (top < 8) { top = Math.min(innerHeight - h - 8, Math.max(8, target.top + 16)); left = target.left + 16; }
    setCard({left: Math.max(8, Math.min(innerWidth - w - 8, left)), top: Math.max(8, Math.min(innerHeight - h - 8, top))});
  }, [step]);

  useLayoutEffect(() => { place(); }, [place]);
  useEffect(() => {
    addEventListener('resize', place); addEventListener('scroll', place, true);
    return () => { removeEventListener('resize', place); removeEventListener('scroll', place, true); };
  }, [place]);
  useEffect(() => { ref.current?.querySelector<HTMLButtonElement>('.sw-tour-next')?.focus(); }, [index]);

  return <div className="sw-tour" onKeyDown={e => {
    if (e.key === 'Escape') { e.stopPropagation(); finish(); }
    else if (e.key === 'ArrowRight' && !last) setIndex(index + 1);
    else if (e.key === 'ArrowLeft' && index > 0) setIndex(index - 1);
  }}>
    {box && <div className="sw-tour-spot" aria-hidden="true" style={{left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12}}/>}
    <div ref={ref} className="sw-tour-card" role="dialog" aria-modal="false" aria-labelledby="sw-tour-title" aria-describedby="sw-tour-body" style={card}>
      <span className="sw-tour-count">{index + 1} of {STEPS.length}</span>
      <strong id="sw-tour-title">{step.title}</strong>
      <p id="sw-tour-body">{step.body}</p>
      <div className="sw-tour-actions">
        <button className="sw-link" onClick={finish}>Skip tour</button>
        <span>
          {index > 0 && <button onClick={() => setIndex(index - 1)}>Back</button>}
          <button className="sw-primary sw-tour-next" onClick={() => last ? finish() : setIndex(index + 1)}>{last ? 'Done' : 'Next'}</button>
        </span>
      </div>
    </div>
  </div>;
}
