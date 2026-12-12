'use client';

import styles from './Toast.module.css';

export type ToastData = {
  message: string;
  kind?: 'info' | 'success' | 'error';
};

type Props = {
  toast: ToastData | null;
};

export default function Toast({ toast }: Props) {
  if (!toast) return null;

  return (
    <div className={styles.toast} role="status" data-kind={toast.kind || 'info'}>
      {toast.kind === 'success' && (
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M2.5 7.5L5.5 10.5L11.5 3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      )}
      {toast.kind === 'error' && (
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M7 3.5v4M7 10h.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
        </svg>
      )}
      <span>{toast.message}</span>
    </div>
  );
}
