'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Planogram, PlanogramImage, MAX_MACHINES } from '@/lib/planograms';
import Icon from '@/components/Icon';
import styles from './PlanogramModal.module.css';

const MONTHS = [
  'Januar', 'Februar', 'Marts', 'April', 'Maj', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'December',
];
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

type Props = {
  planogram?: Planogram | null;
  onClose: () => void;
  onSave: (formData: FormData) => Promise<void>;
};

type Slot = {
  existing: PlanogramImage | null;
  file: File | null;
  removed: boolean;
};

function parseMonth(value: string | undefined, fallback: Date) {
  const [year, month] = (value || '').split('-').map(Number);
  return year > 0 && month >= 1 && month <= 12
    ? { month: month - 1, year }
    : { month: fallback.getMonth(), year: fallback.getFullYear() };
}

export default function PlanogramModal({ planogram, onClose, onSave }: Props) {
  const isEdit = !!planogram;
  const today = new Date();
  const start = parseMonth(planogram?.month_start, today);
  const end = parseMonth(planogram?.month_end, new Date(today.getFullYear(), today.getMonth() + 1, 1));
  const id = useId();
  const [startMonth, setStartMonth] = useState(start.month);
  const [startYear, setStartYear] = useState(start.year);
  const [endMonth, setEndMonth] = useState(end.month);
  const [endYear, setEndYear] = useState(end.year);
  const [slots, setSlots] = useState<Slot[]>(() =>
    Array.from({ length: MAX_MACHINES }, (_, position) => ({
      existing: planogram?.images.find(image => image.position === position) || null,
      file: null,
      removed: false,
    }))
  );
  const [previewUrls, setPreviewUrls] = useState<(string | null)[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const fileRefs = useRef<(HTMLInputElement | null)[]>([]);
  const modalRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const closeRef = useRef(onClose);
  const submittingRef = useRef(false);

  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    modalRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!submittingRef.current) closeRef.current();
      }
      if (event.key !== 'Tab') return;
      const modal = modalRef.current;
      if (!modal) return;
      const controls = Array.from(modal.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]'
      )).filter(element => element.getClientRects().length > 0 && !element.matches(':disabled'));
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first) {
        event.preventDefault();
        modal.focus();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === modal)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    const urls = slots.map(slot => slot.file ? URL.createObjectURL(slot.file) : null);
    setPreviewUrls(urls);
    return () => urls.forEach(url => { if (url) URL.revokeObjectURL(url); });
  }, [slots]);

  const setSlot = (index: number, update: Partial<Slot>) => {
    setSlots(previous => previous.map((slot, position) => position === index ? { ...slot, ...update } : slot));
  };

  const handleFile = (index: number, file: File | null) => {
    if (!file || submittingRef.current) return;
    if (!file.size || (!IMAGE_TYPES.includes(file.type) && !(!file.type && /\.(jpe?g|png|webp|gif)$/i.test(file.name)))) {
      setError('Vælg et foto i JPG-, PNG-, WebP- eller GIF-format. Filen må ikke være tom.');
      const input = fileRefs.current[index];
      if (input) input.value = '';
      return;
    }
    setError('');
    setSlot(index, { file, removed: false });
  };

  const handleRemove = (index: number) => {
    setSlot(index, { file: null, removed: !!slots[index].existing });
    const input = fileRefs.current[index];
    if (input) input.value = '';
    setError('');
  };

  const imageCount = slots.filter(slot => !!slot.file || (!!slot.existing && !slot.removed)).length;
  const replacesDrawing = slots.some(slot => slot.existing && (slot.removed || slot.file));
  const invalidRange = endYear * 12 + endMonth < startYear * 12 + startMonth;
  const canSubmit = (isEdit || imageCount > 0) && !invalidRange;
  const years = Array.from(new Set([
    ...Array.from({ length: 5 }, (_, index) => today.getFullYear() - 1 + index),
    start.year, end.year,
  ])).sort((a, b) => a - b);

  const close = () => { if (!submittingRef.current) onClose(); };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canSubmit || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError('');

    const formData = new FormData();
    formData.set('month_start', `${startYear}-${String(startMonth + 1).padStart(2, '0')}`);
    formData.set('month_end', `${endYear}-${String(endMonth + 1).padStart(2, '0')}`);
    slots.forEach((slot, index) => {
      if (slot.file) formData.set(`image_${index}`, slot.file);
      else if (slot.removed && slot.existing) formData.set(`remove_${index}`, '1');
    });

    try {
      await onSave(formData);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Planogrammet kunne ikke gemmes. Prøv igen.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.backdrop} onClick={event => { if (event.target === event.currentTarget) close(); }}>
      <div
        className={styles.modal}
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        tabIndex={-1}
      >
        <header className={styles.modalHeader}>
          <div>
            <p className={styles.eyebrow}>KLAR TIL OPFYLDNING</p>
            <h2 id={`${id}-title`} className={styles.modalTitle}>{isEdit ? 'Rediger planogram' : 'Nyt planogram'}</h2>
          </div>
          <button type="button" className={styles.closeBtn} onClick={close} disabled={submitting} aria-label="Luk dialog">
            <Icon name="close" size={22} />
          </button>
        </header>

        <form className={styles.form} onSubmit={handleSubmit} aria-busy={submitting}>
          <div className={styles.body}>
            <p id={`${id}-description`} className={styles.description}>
              {isEdit ? 'Opdatér billederne eller perioden for dine automater.' : 'Tilføj et foto af automaten. Skriv derefter antal direkte på varerne.'}
            </p>

            <fieldset className={styles.section} disabled={submitting}>
              <legend className={styles.sectionTitle}>Fotos af automater</legend>
              <div className={styles.sectionMeta}>
                <span>Ét foto pr. automat</span>
                <span className={styles.count}>{imageCount} af {MAX_MACHINES}</span>
              </div>
              <div className={styles.imageList}>
                {slots.map((slot, index) => {
                  const previewSrc = previewUrls[index]
                    || (slot.existing && !slot.removed ? `/api/images/${slot.existing.filename}` : null);
                  const name = slot.file?.name || (slot.existing && !slot.removed ? slot.existing.original_name : '');
                  return (
                    <div key={index} className={styles.imageSlot}>
                      <input
                        ref={element => { fileRefs.current[index] = element; }}
                        type="file"
                        accept={IMAGE_TYPES.join(',')}
                        className={styles.fileInput}
                        aria-label={`Vælg foto til automat ${index + 1}`}
                        onChange={event => handleFile(index, event.target.files?.[0] || null)}
                      />
                      {previewSrc ? (
                        <div className={styles.filledSlot}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={previewSrc} alt={`Foto af automat ${index + 1}`} className={styles.thumb} />
                          <div className={styles.slotInfo}>
                            <span className={styles.slotTitle}>Automat {index + 1}</span>
                            <span className={styles.fileName} title={name}>{name}</span>
                          </div>
                          <div className={styles.slotActions}>
                            <button
                              type="button"
                              className={styles.slotActionBtn}
                              onClick={() => fileRefs.current[index]?.click()}
                              aria-label={`Udskift foto af automat ${index + 1}`}
                              title="Udskift foto"
                            ><Icon name="refresh" size={19} /></button>
                            <button
                              type="button"
                              className={`${styles.slotActionBtn} ${styles.slotRemoveBtn}`}
                              onClick={() => handleRemove(index)}
                              aria-label={`Fjern foto af automat ${index + 1}`}
                              title="Fjern foto"
                            ><Icon name="trash" size={19} /></button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className={`${styles.uploadBtn} ${index === 0 && imageCount === 0 ? styles.firstUpload : ''}`}
                          onClick={() => fileRefs.current[index]?.click()}
                        >
                          <span className={styles.uploadIcon}><Icon name={index === 0 && imageCount === 0 ? 'camera' : 'image'} size={22} /></span>
                          <span className={styles.uploadText}>
                            <span className={styles.slotTitle}>Automat {index + 1}</span>
                            <span className={styles.uploadHint}>{index === 0 && imageCount === 0 ? 'Tag eller vælg et foto' : 'Tilføj foto · valgfrit'}</span>
                          </span>
                          <Icon name="plus" size={20} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              {isEdit && replacesDrawing && (
                <p className={styles.hint}><Icon name="warning" size={18} />Tegninger på udskiftede eller fjernede fotos bliver slettet, når du gemmer.</p>
              )}
            </fieldset>

            <fieldset className={`${styles.section} ${styles.period}`} disabled={submitting}>
              <legend className={styles.sectionTitle}>Periode</legend>
              <div className={styles.dateColumns}>
                <div className={styles.dateGroup}>
                  <span className={styles.dateLabel}>Fra</span>
                  <div className={styles.monthPicker}>
                    <select aria-label="Startmåned" value={startMonth} onChange={event => setStartMonth(Number(event.target.value))} className={styles.select}>
                      {MONTHS.map((month, index) => <option key={month} value={index}>{month}</option>)}
                    </select>
                    <select aria-label="Startår" value={startYear} onChange={event => setStartYear(Number(event.target.value))} className={styles.selectSmall}>
                      {years.map(year => <option key={year} value={year}>{year}</option>)}
                    </select>
                  </div>
                </div>
                <div className={styles.dateGroup}>
                  <span className={styles.dateLabel}>Til</span>
                  <div className={styles.monthPicker}>
                    <select aria-label="Slutmåned" aria-invalid={invalidRange} aria-describedby={invalidRange ? `${id}-date-error` : undefined} value={endMonth} onChange={event => setEndMonth(Number(event.target.value))} className={styles.select}>
                      {MONTHS.map((month, index) => <option key={month} value={index}>{month}</option>)}
                    </select>
                    <select aria-label="Slutår" aria-invalid={invalidRange} aria-describedby={invalidRange ? `${id}-date-error` : undefined} value={endYear} onChange={event => setEndYear(Number(event.target.value))} className={styles.selectSmall}>
                      {years.map(year => <option key={year} value={year}>{year}</option>)}
                    </select>
                  </div>
                </div>
              </div>
              {invalidRange && <p id={`${id}-date-error`} role="alert" className={styles.fieldError}>Slutperioden skal være samme måned som eller senere end startperioden.</p>}
            </fieldset>
            {error && <p ref={errorRef} className={styles.error} role="alert"><Icon name="warning" size={19} />{error}</p>}
          </div>

          <footer className={styles.footer}>
            <button type="button" className={styles.cancelBtn} onClick={close} disabled={submitting}>Annuller</button>
            <button type="submit" className={styles.submitBtn} disabled={!canSubmit || submitting}>
              {submitting ? <span className={styles.spinner} aria-hidden="true" /> : <Icon name={isEdit ? 'check' : 'arrowRight'} size={20} />}
              {submitting ? 'Gemmer…' : isEdit ? 'Gem ændringer' : 'Opret planogram'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
