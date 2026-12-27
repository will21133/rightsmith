// Small form controls used across the interface.
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { t } from './i18n.ts';

/** A command of the menu in the desktop app */
export function useCommand(f: (c: string) => void) {
  useEffect(() => {
    const g = (e: Event) => f((e as CustomEvent<string>).detail);
    window.addEventListener('command', g);
    return () => window.removeEventListener('command', g);
  });
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <span className="segmented" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </span>
  );
}

export function Modal({ title, onClose, children, footer, width = 520, bodyClass = '' }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number; bodyClass?: string }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ width }} role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('close')}>
            <X size={16} />
          </button>
        </header>
        <div className={`modal-body ${bodyClass}`}>{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

// ---------- Toasts ----------

export interface ToastItem {
  id: number;
  text: string;
  kind?: 'error' | 'info';
  action?: { label: string; run: () => void };
}
let toastId = 0;
const toastListeners = new Set<(t: ToastItem[]) => void>();
let toasts: ToastItem[] = [];
export function toast(text: string, kind: 'error' | 'info' = 'info', action?: ToastItem['action']) {
  if (toasts.some((x) => x.text === text && !action)) return;
  const item = { id: ++toastId, text, kind, action };
  toasts = [...toasts, item].slice(-4);
  toastListeners.forEach((f) => f(toasts));
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== item.id);
    toastListeners.forEach((f) => f(toasts));
  }, kind === 'error' ? 8000 : 5000);
}
/** Messages about what was just done are out of place on the next page. */
export function clearToasts() {
  toasts = toasts.filter((x) => x.kind === 'error' || x.action);
  toastListeners.forEach((f) => f(toasts));
}
export function Toasts() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    toastListeners.add(setItems);
    return () => void toastListeners.delete(setItems);
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((x) => (
        <div key={x.id} className={`toast ${x.kind ?? ''}`}>
          <span>{x.text}</span>
          {x.action && (
            <button type="button" className="link" onClick={x.action.run}>
              {x.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
