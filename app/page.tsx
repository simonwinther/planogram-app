'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import Sidebar from '@/components/Sidebar';
import PlanogramModal from '@/components/PlanogramModal';
import DrawingView from '@/components/DrawingView';
import Toast, { ToastData } from '@/components/Toast';
import Icon from '@/components/Icon';
import Dialog from '@/components/Dialog';
import { Planogram, formatMonthRangeShort } from '@/lib/planograms';
import styles from './page.module.css';

const SELECTED_KEY = 'planogram-selected';
export default function Home() {
  const [planograms, setPlanograms] = useState<Planogram[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Planogram | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [deleting, setDeleting] = useState<Planogram | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<ToastData | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const duplicateInFlight = useRef(false);

  const notify = useCallback((message: string, kind: ToastData['kind'] = 'success') => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, kind });
    toastTimer.current = setTimeout(() => setToast(null), kind === 'error' ? 5500 : 3000);
  }, []);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  const fetchPlanograms = useCallback(async () => {
    const res = await fetch('/api/planograms', { cache: 'no-store' });
    if (!res.ok) throw new Error('Kunne ikke hente planogrammerne. Prøv igen.');
    const data: Planogram[] = await res.json();
    setPlanograms(data);
    setLoadError(false);
    setSelected(previous => {
      if (previous && data.some(p => p.id === previous)) return previous;
      let remembered: string | null = null;
      try { remembered = localStorage.getItem(SELECTED_KEY); } catch {}
      if (remembered && data.some(p => p.id === remembered)) return remembered;
      const date = new Date();
      const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      return data.find(p => p.month_start <= month && month <= p.month_end)?.id || data[0]?.id || null;
    });
  }, []);
  const load = useCallback(async () => {
    setLoading(true); setLoadError(false);
    try { await fetchPlanograms(); } catch { setLoadError(true); } finally { setLoading(false); }
  }, [fetchPlanograms]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (selected) { try { localStorage.setItem(SELECTED_KEY, selected); } catch {} } }, [selected]);

  const dialogOpen = showCreate || !!editing || showHelp || !!deleting;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (dialogOpen || sidebarOpen || document.querySelector('[aria-modal="true"]')) return;
      const target = e.target as HTMLElement | null;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if ((key !== 'j' && key !== 'k') || !planograms.length) return;
      e.preventDefault();
      const idx = planograms.findIndex(p => p.id === selected);
      const next = idx < 0 ? 0 : Math.max(0, Math.min(planograms.length - 1, idx + (key === 'j' ? 1 : -1)));
      setSelected(planograms[next].id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [planograms, selected, dialogOpen, sidebarOpen]);

  const handleCreate = async (formData: FormData) => {
    const res = await fetch('/api/planograms', { method: 'POST', body: formData });
    if (!res.ok) throw new Error('Kunne ikke oprette planogrammet. Prøv igen.');
    const { id } = await res.json();
    setShowCreate(false);
    try { await fetchPlanograms(); setSelected(id); notify('Planogram oprettet'); }
    catch { notify('Planogrammet er oprettet. Genindlæs for at se det.', 'error'); }
  };
  const handleUpdate = async (formData: FormData) => {
    if (!editing) return;
    const res = await fetch(`/api/planograms/${editing.id}`, { method: 'PATCH', body: formData });
    if (!res.ok) throw new Error('Kunne ikke gemme ændringerne. Prøv igen.');
    setEditing(null);
    try { await fetchPlanograms(); notify('Ændringer gemt'); }
    catch { notify('Ændringerne er gemt. Genindlæs for at se dem.', 'error'); }
  };
  const handleDelete = async () => {
    if (!deleting || busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/planograms', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: deleting.id }) });
      if (!res.ok) throw new Error();
      setPlanograms(prev => prev.filter(p => p.id !== deleting.id));
      if (selected === deleting.id) setSelected(planograms.find(p => p.id !== deleting.id)?.id || null);
      setDeleting(null); notify('Planogram slettet');
    } catch { notify('Kunne ikke slette planogrammet. Prøv igen.', 'error'); }
    finally { setBusy(false); }
  };
  const handleDuplicate = async (p: Planogram) => {
    if (duplicateInFlight.current) return;
    duplicateInFlight.current = true;
    setSidebarOpen(false);
    notify('Kopierer planogram…', 'info');
    try {
      const res = await fetch(`/api/planograms/${p.id}/duplicate`, { method: 'POST' });
      if (!res.ok) throw new Error();
      const { id } = await res.json();
      try { await fetchPlanograms(); setSelected(id); notify('Kopieret til næste periode'); }
      catch { notify('Kopien er oprettet. Genindlæs for at se den.', 'error'); }
    } catch { notify('Kunne ikke kopiere planogrammet. Prøv igen.', 'error'); }
    finally { duplicateInFlight.current = false; }
  };
  const handleEdit = (p: Planogram) => { setEditing(p); setSidebarOpen(false); };
  const create = () => { setShowCreate(true); setSidebarOpen(false); };
  const active = planograms.find(p => p.id === selected);

  return <div className={styles.layout}>
    <header className={styles.mobileHeader}>
      <button className={styles.menuBtn} onClick={() => setSidebarOpen(true)} aria-label="Vælg planogram" aria-controls="planogram-navigation" aria-expanded={sidebarOpen}><Icon name="menu" size={21}/></button>
      <span className={styles.headerTitle}>Planogrammer<span>.</span></span>
      <button className={styles.addBtn} onClick={create} aria-label="Nyt planogram"><Icon name="plus" size={23}/></button>
    </header>
    {sidebarOpen && <div className={styles.overlay} onClick={() => setSidebarOpen(false)} aria-hidden="true"/>}
    <Sidebar planograms={planograms} selected={selected} onSelect={id => { setSelected(id); setSidebarOpen(false); }} onEdit={handleEdit} onDuplicate={handleDuplicate} onDelete={id => { setDeleting(planograms.find(p => p.id === id) || null); setSidebarOpen(false); }} onCreate={create} onClose={() => setSidebarOpen(false)} onHelp={() => { setShowHelp(true); setSidebarOpen(false); }} open={sidebarOpen} loading={loading}/>
    <main className={styles.main}>
      {active ? <DrawingView planogram={active} onEdit={() => handleEdit(active)} onNotify={notify}/> : loading ? <div className={styles.loading} role="status"><span className={styles.spinner}/>Henter dine planogrammer…</div> : loadError ? <div className={styles.empty}><span className={styles.emptyIcon}><Icon name="warning" size={36}/></span><h1>Vi kunne ikke hente dine billeder</h1><p>Tjek forbindelsen, og prøv igen.</p><button className={styles.primaryBtn} onClick={() => void load()}><Icon name="refresh"/>Prøv igen</button></div> : <div className={styles.empty}>
        <div className={styles.machineIllustration} aria-hidden="true">
          <div className={styles.machineTop}><span/><span/></div>
          <div className={styles.machineBody}><div className={styles.machineGrid}>{Array.from({ length: 9 }, (_, i) => <span key={i} className={i === 4 ? styles.markedSlot : ''}>{i === 4 ? '6' : <i/>}</span>)}</div><div className={styles.machineKeys}><span/><i/><i/><i/></div></div>
          <div className={styles.machineTray}/>
          <span className={styles.illustrationPen}><Icon name="pen" size={27}/></span>
        </div>
        <span className={styles.eyebrow}>KLAR TIL NÆSTE OPFYLDNING</span>
        <h1>Dit overblik starter<br/>med et billede.</h1>
        <p>Tilføj et billede af automaten, og tegn det antal,<br className={styles.desktopBreak}/> du skal hente, direkte på hver vare.</p>
        <button className={styles.primaryBtn} onClick={create}><Icon name="plus"/>Opret dit første planogram<Icon name="arrowRight" size={18}/></button>
        <span className={styles.emptyHint}>Op til 4 automater i hvert planogram</span>
      </div>}
    </main>
    {showCreate && <PlanogramModal onClose={() => setShowCreate(false)} onSave={handleCreate}/>}
    {editing && <PlanogramModal planogram={editing} onClose={() => setEditing(null)} onSave={handleUpdate}/>}
    {deleting && <Dialog title="Slet planogram?" onClose={() => setDeleting(null)} busy={busy}><p className={styles.dialogText}><strong>{formatMonthRangeShort(deleting.month_start, deleting.month_end)}</strong></p><p className={styles.dialogText}>Billeder og tegninger slettes permanent. Det kan ikke fortrydes.</p><div className={styles.dialogActions}><button disabled={busy} onClick={() => setDeleting(null)}>Behold planogram</button><button className={styles.dangerBtn} disabled={busy} onClick={() => void handleDelete()}>{busy ? 'Sletter…' : 'Slet planogram'}</button></div></Dialog>}
    {showHelp && <Dialog title="Fra billede til opfyldning" onClose={() => setShowHelp(false)}><div className={styles.helpSteps}>
      <div><span><Icon name="camera"/></span><p><strong>1. Tilføj dine automater</strong>Opret et planogram med et billede af hver automat.</p></div>
      <div><span><Icon name="pen"/></span><p><strong>2. Skriv det, du skal hente</strong>Tegn fx 6 på Cola, hvis du mangler 6 Colas. Brug Tal, hvis du vil taste antallet.</p></div>
      <div><span><Icon name="hand"/></span><p><strong>3. Kom tættere på</strong>Brug to fingre til at zoome og flytte billedet. Viskelæder fjerner de tal, du er færdig med.</p></div>
    </div><p className={styles.helpNote}><Icon name="check" size={17}/>Dine ændringer gemmes automatisk.</p><button className={styles.primaryBtn} onClick={() => setShowHelp(false)}>Klar til at fylde op<Icon name="arrowRight" size={18}/></button></Dialog>}
    <Toast toast={toast}/>
  </div>;
}
