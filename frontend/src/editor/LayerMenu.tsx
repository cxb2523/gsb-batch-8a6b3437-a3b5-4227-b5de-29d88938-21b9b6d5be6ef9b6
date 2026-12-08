import {useEffect, useLayoutEffect, useRef, useState} from 'react';

export type MenuItem = {label: string; hint?: string; danger?: boolean; disabled?: boolean; run: () => void};

/** Right-click menu for a layer. Arrow keys move, Enter runs, Escape or a click outside closes. */
export default function LayerMenu({x, y, title, items, onClose}: {x: number; y: number; title: string; items: MenuItem[]; onClose: () => void}) {
  const root = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({left: x, top: y});
  // Give focus back to whatever opened the menu (a layer row or canvas box) when it closes.
  const opener = useRef<HTMLElement | null>(document.activeElement as HTMLElement | null);
  useEffect(() => () => {
    const back = opener.current;
    if (back?.isConnected && (!document.activeElement || document.activeElement === document.body || root.current?.contains(document.activeElement))) back.focus();
  }, []);
  useLayoutEffect(() => {
    // Keep the menu on screen near the pointer.
    const box = root.current?.getBoundingClientRect();
    if (box) setAt({left: Math.max(8, Math.min(x, innerWidth - box.width - 8)), top: Math.max(8, Math.min(y, innerHeight - box.height - 8))});
    root.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, [x, y]);
  useEffect(() => {
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) onClose(); };
    const away = () => onClose();
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('blur', away); window.addEventListener('resize', away);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('blur', away); window.removeEventListener('resize', away); };
  }, [onClose]);
  function keys(e: React.KeyboardEvent) {
    const buttons = [...(root.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); onClose(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      buttons[(index + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); buttons[e.key === 'Home' ? 0 : buttons.length - 1]?.focus(); }
  }
  return <div ref={root} className="sw-menu" role="menu" aria-label={title} style={at} onKeyDown={keys} onContextMenu={e => e.preventDefault()}>
    <span className="sw-menu-title">{title}</span>
    {items.map(item => <button key={item.label} role="menuitem" className={item.danger ? 'danger' : ''} disabled={item.disabled}
      onClick={() => { onClose(); item.run(); }}>
      <span>{item.label}</span>{item.hint && <kbd>{item.hint}</kbd>}
    </button>)}
  </div>;
}
