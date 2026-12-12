'use client';
import { useEffect, useRef, type ReactNode } from 'react';
import Icon from './Icon';
import styles from './Dialog.module.css';
export default function Dialog({ title, children, onClose, busy = false }: { title: string; children: ReactNode; onClose: () => void; busy?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    ref.current?.focus();
    return () => previous?.focus();
  }, []);
  return <div className={styles.backdrop} onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <div className={styles.dialog} ref={ref} role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabIndex={-1} onKeyDown={e => {
      if (e.key === 'Escape' && !busy) { e.stopPropagation(); closeRef.current(); }
      if (e.key === 'Tab') {
        const buttons = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, [tabindex="0"]') || []);
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || document.activeElement === ref.current)) { e.preventDefault(); first?.focus(); }
      }
    }}>
      <div className={styles.header}><h2 id="dialog-title">{title}</h2><button onClick={onClose} disabled={busy} aria-label="Luk dialog"><Icon name="close"/></button></div>
      {children}
    </div>
  </div>;
}
