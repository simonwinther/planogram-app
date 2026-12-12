'use client';

import { useEffect, useRef, useState } from 'react';
import { Planogram, formatMonthRangeShort } from '@/lib/planograms';
import Icon from './Icon';
import styles from './Sidebar.module.css';

type Props = {
  planograms: Planogram[]; selected: string | null;
  onSelect: (id: string) => void; onEdit: (p: Planogram) => void;
  onDuplicate: (p: Planogram) => void; onDelete: (id: string) => void;
  onCreate: () => void; onClose: () => void; onHelp: () => void;
  open: boolean; loading: boolean;
};
export default function Sidebar({ planograms, selected, onSelect, onEdit, onDuplicate, onDelete, onCreate, onClose, onHelp, open, loading }: Props) {
  const [menuId, setMenuId] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement;
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); }
      if (e.key === 'Tab' && ref.current) {
        const buttons = Array.from(ref.current.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')).filter(b => b.getClientRects().length);
        const first = buttons[0], last = buttons[buttons.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => { document.removeEventListener('keydown', handleKey); previous?.focus(); };
  }, [open]);
  useEffect(() => {
    if (!menuId) return;
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('[data-planogram-actions]')) setMenuId(null); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuId(null); };
    document.addEventListener('click', close); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', escape); };
  }, [menuId]);
  const now = new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2, '0')}`;
  return <aside ref={ref} id="planogram-navigation" className={`${styles.sidebar} ${open ? styles.open : ''}`} aria-label="Planogrammer" role={open ? 'dialog' : undefined} aria-modal={open || undefined}>
    <div className={styles.brandRow}>
      <span className={styles.brandMark}><Icon name="machine" size={25}/></span>
      <div className={styles.brand}><strong>Planogrammer<span>.</span></strong><span>OVERBLIK TIL OPFYLDNING</span></div>
      <button className={styles.close} onClick={onClose} aria-label="Luk menu"><Icon name="close"/></button>
    </div>
    <button className={styles.createBtn} onClick={onCreate}><Icon name="plus" size={21}/>Nyt planogram</button>
    <div className={styles.listHeading}><span>Dine perioder</span><span>{planograms.length.toString().padStart(2, '0')}</span></div>
    <nav className={styles.list} aria-label="Vælg periode">
      {loading && <div className={styles.loading} role="status">Henter planogrammer…</div>}
      {!loading && !planograms.length && <p className={styles.noItems}>Dine planogrammer vises her, når du har tilføjet det første billede.</p>}
      {planograms.map(p => {
        const current = p.month_start <= month && month <= p.month_end;
        return <div key={p.id} className={`${styles.item} ${selected === p.id ? styles.active : ''}`}>
          <button className={styles.selectBtn} onClick={() => onSelect(p.id)} aria-current={selected === p.id ? 'page' : undefined}>
            {p.images[0] ? <img src={`/api/images/${p.images[0].filename}`} alt="" className={styles.thumb} loading="lazy"/> : <span className={styles.thumbEmpty}><Icon name="image"/></span>}
            <span className={styles.itemBody}><span className={styles.itemLabel}>{formatMonthRangeShort(p.month_start, p.month_end)}</span><span className={styles.itemMeta}>{p.images.length} {p.images.length === 1 ? 'automat' : 'automater'}{current && <span className={styles.badge}>Aktuel</span>}</span></span>
          </button>
          <div className={styles.actions} data-planogram-actions>
            <button className={styles.moreBtn} aria-label={`Handlinger for ${formatMonthRangeShort(p.month_start,p.month_end)}`} aria-expanded={menuId === p.id} onClick={() => setMenuId(menuId === p.id ? null : p.id)}><Icon name="more" size={19}/></button>
            {menuId === p.id && <div className={styles.actionMenu}>
              <button onClick={() => { setMenuId(null); onEdit(p); }}><Icon name="settings" size={18}/>Rediger planogram</button>
              <button onClick={() => { setMenuId(null); onDuplicate(p); }}><Icon name="copy" size={18}/>Kopier til næste periode</button>
              <button className={styles.danger} onClick={() => { setMenuId(null); onDelete(p.id); }}><Icon name="trash" size={18}/>Slet planogram</button>
            </div>}
          </div>
        </div>;
      })}
    </nav>
    <div className={styles.footer}>
      <div className={styles.footerNote}><Icon name="pen" size={18}/><p>Tegn antal direkte på varen.<br/><span>Så er du klar til at fylde op.</span></p></div>
      <button className={styles.helpBtn} onClick={onHelp}><Icon name="help" size={19}/>Sådan bruger du appen<Icon name="arrowRight" size={16}/></button>
    </div>
  </aside>;
}
