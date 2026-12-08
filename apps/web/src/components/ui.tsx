import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

type Toast = { id: number; text: string; tone: 'ok' | 'error' };
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
const TOAST_MS = 4200;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), TOAST_MS);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            <span className="toast-icon" aria-hidden="true"><Icon name={t.tone === 'ok' ? 'check' : 'alert'} size={16} /></span>
            <span>{t.text}</span>
            <i className="toast-timer" style={{ animationDuration: `${TOAST_MS}ms` }} />
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Diálogo modal nativo (<dialog>): foco preso, Esc fecha, fundo inerte. */
export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="dialog" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-labelledby="dialog-title">
      <div className="dialog-body">
        <header>
          <h2 id="dialog-title">{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <Icon name="close" />
          </button>
        </header>
        {open && children}
      </div>
    </dialog>
  );
}

const PATHS = {
  table: 'M3 5h18v14H3zM3 10h18M9 10v9',
  board: 'M3 3h8v10H3zM13 3h8v6h-8zM13 11h8v10h-8zM3 15h8v6H3z',
  upload: 'M12 16V4m0 0l-5 5m5-5l5 5M4 20h16',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  out: 'M15 4h4v16h-4M10 8l-4 4 4 4M6 12h11',
  down: 'M12 4v12m0 0l-5-5m5 5l5-5M4 20h16',
  up: 'M12 19V7m0 0l-5 5m5-5l5 5',
  arrowDown: 'M12 5v12m0 0l-5-5m5 5l5-5',
  menu: 'M4 7h16M4 12h16M4 17h16',
  home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-5h4v5',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  alert: 'M12 8v5M12 16.5v.5M10.3 4.2L2.6 18a2 2 0 001.7 3h15.4a2 2 0 001.7-3L13.7 4.2a2 2 0 00-3.4 0z',
  rows: 'M4 6h16M4 12h16M4 18h10',
  spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  file: 'M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6',
  arrow: 'M5 12h14m0 0l-5-5m5 5l-5 5',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  help: 'M9.2 9a3 3 0 015.6 1c0 2-3 2.5-3 4.5M12 17.5v.5M12 22a10 10 0 110-20 10 10 0 010 20z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function Spinner({ label = 'Carregando' }: { label?: string }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

/** Placeholder com brilho enquanto a página carrega: mostra a forma do que vem a seguir. */
export function PageSkeleton() {
  return (
    <div className="page" role="status" aria-label="Carregando">
      <div className="skel skel-title" />
      <div className="skel skel-line" />
      <div className="skel-grid">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="skel skel-card" style={{ animationDelay: `${i * 80}ms` }} />)}
      </div>
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className="error-note" role="alert"><Icon name="alert" size={16} /> {error instanceof Error ? error.message : String(error)}</p>;
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Conta de 0 (ou do valor anterior) até `target` com desaceleração. */
export function useCountUp(target: number, ms = 900) {
  const [value, setValue] = useState(() => (reducedMotion() ? target : 0));
  const from = useRef(value);
  useEffect(() => {
    if (reducedMotion() || !Number.isFinite(target)) {
      setValue(target);
      return;
    }
    const start = performance.now();
    const origin = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      const v = origin + (target - origin) * eased;
      from.current = v;
      setValue(v);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

/** Número que "rola" até o valor final. `format` recebe o valor intermediário. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const v = useCountUp(value);
  const integer = Number.isInteger(value);
  return <>{format(integer ? Math.round(v) : v)}</>;
}
