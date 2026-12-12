'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { Planogram, formatMonthRange, formatMonthRangeShort } from '@/lib/planograms';
import Icon from '@/components/Icon';
import styles from './DrawingView.module.css';

type Point = { x: number; y: number };

type StrokeAnn = {
  type?: 'stroke';
  points: Point[];
  color: string;
  width: number;
};

type TextAnn = {
  type: 'text';
  x: number;
  y: number;
  text: string;
  color: string;
  size: number; // fraction of canvas height
};

type Annotation = StrokeAnn | TextAnn;

const isText = (a: Annotation): a is TextAnn => a.type === 'text';

type Offset = { x: number; y: number };

type PinchGesture = {
  distance: number;
  midpoint: Point;
  scale: number;
  offset: Offset;
};

type TapGesture = {
  active: boolean;
  moved: boolean;
  start: Point;
};

type SweepGesture = {
  points: Point[];
  marked: Set<number>;
};

const SWEEP_TRAIL_LENGTH = 40;
const HISTORY_LIMIT = 100;

type Mode = 'draw' | 'text' | 'select';

const COLOR_NAMES = ['Rød', 'Orange', 'Gul', 'Grøn', 'Blå', 'Lilla', 'Pink', 'Hvid', 'Sort'];
const COLORS = [
  '#ef4444', // red
  '#ffb224', // amber
  '#eab308', // yellow
  '#22c55e', // green
  '#3b82f6', // blue
  '#a855f7', // purple
  '#ec4899', // pink
  '#ffffff', // white
  '#000000', // black
];

const BRUSH_SIZES = [2, 4, 8];
const TEXT_SIZE_BY_BRUSH: Record<number, number> = { 2: 0.05, 4: 0.075, 8: 0.11 };
const BACKUP_PREFIX = 'planogram-backup:';
const SAVE_DEBOUNCE_MS = 350;
const SAVE_RETRY_MS = 3000;
// Tolerance for client/server clock skew when deciding if a local backup
// is newer than the server copy. Restoring an already-saved backup is
// harmless (same content re-saved); dropping an unsaved one is not.
const BACKUP_SKEW_MS = 5000;

type PendingSave = { imageId: string; annotations: Annotation[]; ts: number };

function writeBackup(imageId: string, annotations: Annotation[], ts: number) {
  try {
    localStorage.setItem(BACKUP_PREFIX + imageId, JSON.stringify({ annotations, ts }));
  } catch { /* storage full/unavailable — server save still runs */ }
}

function clearBackup(imageId: string) {
  try { localStorage.removeItem(BACKUP_PREFIX + imageId); } catch {}
}

function readBackup(imageId: string): { annotations: Annotation[]; ts: number } | null {
  try {
    const raw = localStorage.getItem(BACKUP_PREFIX + imageId);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function pruneOldBackups() {
  try {
    const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key?.startsWith(BACKUP_PREFIX)) continue;
      const entry = JSON.parse(localStorage.getItem(key) || '{}');
      if (!entry.ts || entry.ts < cutoff) localStorage.removeItem(key);
    }
  } catch {}
}

function parseServerTime(value: string | null): number {
  if (!value) return 0;
  const ts = Date.parse(value.replace(' ', 'T') + 'Z'); // sqlite datetime('now') is UTC
  return Number.isNaN(ts) ? 0 : ts;
}
const CANVAS_MONO = "700 %px ui-monospace, 'SF Mono', Menlo, monospace";
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const SELECT_MOVE_TOLERANCE = 10;
const SELECT_HIT_TOLERANCE = 14;
const STROKE_LINK_TOLERANCE = 8;

type Props = {
  planogram: Planogram;
  onEdit?: () => void;
  onNotify?: (message: string, kind?: 'info' | 'success' | 'error') => void;
};

export default function DrawingView({ planogram, onEdit, onNotify }: Props) {
  const [activeImage, setActiveImage] = useState(0);
  const [rememberedPlanogram, setRememberedPlanogram] = useState<string | null>(null);
  const [drawingImageId, setDrawingImageId] = useState<string | null>(null);
  const [photoImageId, setPhotoImageId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<'photo' | 'drawing' | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [color, setColor] = useState(COLORS[0]);
  const [brushSize, setBrushSize] = useState(BRUSH_SIZES[1]);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  // Action history: snapshots of the annotation list before/after each action
  const [history, setHistory] = useState<Annotation[][]>([]);
  const [future, setFuture] = useState<Annotation[][]>([]);
  const [isDrawing, setIsDrawing] = useState(false);
  const [toolbarExpanded, setToolbarExpanded] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [mode, setMode] = useState<Mode>('draw');
  const [focusMode, setFocusMode] = useState(false);
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [pendingText, setPendingText] = useState<Point | null>(null);
  const [textValue, setTextValue] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const lastDPressRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const textInputRef = useRef<HTMLInputElement>(null);
  const currentStrokeRef = useRef<StrokeAnn | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout>>();
  const savedFlashRef = useRef<ReturnType<typeof setTimeout>>();
  const retryTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const pendingSaveRef = useRef<PendingSave | null>(null);
  const saveInFlightRef = useRef(false);
  const pinchRef = useRef<PinchGesture | null>(null);
  const tapGestureRef = useRef<TapGesture | null>(null);
  const sweepRef = useRef<SweepGesture | null>(null);
  const suppressContextMenuRef = useRef(false);
  const zoomRef = useRef(MIN_ZOOM);
  const offsetRef = useRef<Offset>({ x: 0, y: 0 });
  const resizeCanvasRef = useRef<() => void>(() => {});

  useEffect(() => {
    try {
      const remembered = localStorage.getItem(`planogram-machine:${planogram.id}`);
      const index = planogram.images.findIndex(item => item.id === remembered);
      setActiveImage(Math.max(0, index));
    } catch { setActiveImage(0); }
    setRememberedPlanogram(planogram.id);
    // Read once per planogram, so editing its photos does not reset the active machine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planogram.id]);

  // Keep the active tab valid when images are added/removed via edit
  useEffect(() => {
    if (activeImage >= planogram.images.length) {
      setActiveImage(Math.max(0, planogram.images.length - 1));
    }
  }, [planogram.images.length, activeImage]);

  const image = planogram.images[activeImage];
  const isReady = Boolean(image && drawingImageId === image.id && photoImageId === image.id && !loadError);

  useEffect(() => {
    if (!image || rememberedPlanogram !== planogram.id) return;
    try { localStorage.setItem(`planogram-machine:${planogram.id}`, image.id); } catch {}
  }, [image, planogram.id, rememberedPlanogram]);

  useEffect(() => {
    if (!toolbarExpanded) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setToolbarExpanded(false);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [toolbarExpanded]);

  useEffect(() => {
    if (!focusMode) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !pendingText && !toolbarExpanded && !document.querySelector('[aria-modal="true"]')) setFocusMode(false);
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [focusMode, pendingText, toolbarExpanded]);

  const clampZoom = (value: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));

  const setZoomState = useCallback((value: number) => {
    zoomRef.current = value;
    setZoom(value);
  }, []);

  const setOffsetState = useCallback((value: Offset) => {
    offsetRef.current = value;
    setOffset(value);
  }, []);

  const getTouchDistance = (touches: React.TouchList) => {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;

    return Math.hypot(dx, dy);
  };

  const getTouchMidpoint = (touches: React.TouchList): Point => ({
    x: (touches[0].clientX + touches[1].clientX) / 2,
    y: (touches[0].clientY + touches[1].clientY) / 2,
  });

  const getDistanceBetweenPoints = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

  const getCanvasPoint = (point: Point, canvas: HTMLCanvasElement): Point => ({
    x: point.x * canvas.clientWidth,
    y: point.y * canvas.clientHeight,
  });

  const getDistanceToSegment = (point: Point, start: Point, end: Point) => {
    const dx = end.x - start.x;
    const dy = end.y - start.y;

    if (dx === 0 && dy === 0) return getDistanceBetweenPoints(point, start);

    const t = Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy)));

    return getDistanceBetweenPoints(point, {
      x: start.x + dx * t,
      y: start.y + dy * t,
    });
  };

  const segmentsIntersect = (aStart: Point, aEnd: Point, bStart: Point, bEnd: Point) => {
    const orientation = (p: Point, q: Point, r: Point) => {
      const value = (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);
      if (Math.abs(value) < 0.001) return 0;
      return value > 0 ? 1 : 2;
    };

    const onSegment = (p: Point, q: Point, r: Point) => (
      q.x <= Math.max(p.x, r.x)
      && q.x >= Math.min(p.x, r.x)
      && q.y <= Math.max(p.y, r.y)
      && q.y >= Math.min(p.y, r.y)
    );

    const o1 = orientation(aStart, aEnd, bStart);
    const o2 = orientation(aStart, aEnd, bEnd);
    const o3 = orientation(bStart, bEnd, aStart);
    const o4 = orientation(bStart, bEnd, aEnd);

    if (o1 !== o2 && o3 !== o4) return true;
    if (o1 === 0 && onSegment(aStart, bStart, aEnd)) return true;
    if (o2 === 0 && onSegment(aStart, bEnd, aEnd)) return true;
    if (o3 === 0 && onSegment(bStart, aStart, bEnd)) return true;
    if (o4 === 0 && onSegment(bStart, aEnd, bEnd)) return true;

    return false;
  };

  const getSegmentDistance = (aStart: Point, aEnd: Point, bStart: Point, bEnd: Point) => {
    if (segmentsIntersect(aStart, aEnd, bStart, bEnd)) return 0;

    return Math.min(
      getDistanceToSegment(aStart, bStart, bEnd),
      getDistanceToSegment(aEnd, bStart, bEnd),
      getDistanceToSegment(bStart, aStart, aEnd),
      getDistanceToSegment(bEnd, aStart, aEnd),
    );
  };

  const isPointNearStroke = useCallback((stroke: StrokeAnn, point: Point) => {
    const canvas = canvasRef.current;
    if (!canvas || stroke.points.length === 0) return false;

    const pointPx = getCanvasPoint(point, canvas);
    const threshold = Math.max(SELECT_HIT_TOLERANCE, stroke.width / 2 + SELECT_HIT_TOLERANCE / 2);

    if (stroke.points.length === 1) {
      return getDistanceBetweenPoints(pointPx, getCanvasPoint(stroke.points[0], canvas)) <= threshold;
    }

    for (let i = 1; i < stroke.points.length; i++) {
      const start = getCanvasPoint(stroke.points[i - 1], canvas);
      const end = getCanvasPoint(stroke.points[i], canvas);
      if (getDistanceToSegment(pointPx, start, end) <= threshold) return true;
    }

    return false;
  }, []);

  const isPointOnText = useCallback((ann: TextAnn, point: Point) => {
    const canvas = canvasRef.current;
    if (!canvas) return false;

    const px = ann.size * canvas.clientHeight;
    const halfW = Math.max(px * 0.62 * ann.text.length, px) / 2 + 8;
    const halfH = px / 2 + 8;
    const p = getCanvasPoint(point, canvas);
    const cx = ann.x * canvas.clientWidth;
    const cy = ann.y * canvas.clientHeight;

    return Math.abs(p.x - cx) <= halfW && Math.abs(p.y - cy) <= halfH;
  }, []);

  const strokesTouch = useCallback((a: StrokeAnn, b: StrokeAnn) => {
    const canvas = canvasRef.current;
    if (!canvas || a.points.length === 0 || b.points.length === 0) return false;

    const threshold = Math.max(STROKE_LINK_TOLERANCE, (a.width + b.width) / 2);

    if (a.points.length === 1 && b.points.length === 1) {
      return getDistanceBetweenPoints(
        getCanvasPoint(a.points[0], canvas),
        getCanvasPoint(b.points[0], canvas),
      ) <= threshold;
    }

    for (let i = 1; i < a.points.length; i++) {
      const aStart = getCanvasPoint(a.points[i - 1], canvas);
      const aEnd = getCanvasPoint(a.points[i], canvas);

      for (let j = 1; j < b.points.length; j++) {
        const bStart = getCanvasPoint(b.points[j - 1], canvas);
        const bEnd = getCanvasPoint(b.points[j], canvas);
        if (getSegmentDistance(aStart, aEnd, bStart, bEnd) <= threshold) return true;
      }
    }

    return false;
  }, []);

  const clampOffset = useCallback((nextOffset: Offset, nextZoom = zoomRef.current): Offset => {
    const canvas = canvasRef.current;
    const container = containerRef.current;

    if (!canvas || !container) return nextOffset;

    const maxX = Math.max(0, (canvas.clientWidth * nextZoom - container.clientWidth) / 2);
    const maxY = Math.max(0, (canvas.clientHeight * nextZoom - container.clientHeight) / 2);

    return {
      x: Math.min(maxX, Math.max(-maxX, nextOffset.x)),
      y: Math.min(maxY, Math.max(-maxY, nextOffset.y)),
    };
  }, []);

  const resetView = useCallback(() => {
    pinchRef.current = null;
    setZoomState(MIN_ZOOM);
    setOffsetState({ x: 0, y: 0 });
  }, [setOffsetState, setZoomState]);

  // --- Save engine ---
  // Every change is written to localStorage immediately (survives the app
  // being killed), then pushed to the server: debounced, one request in
  // flight at a time, retried on failure, flushed via sendBeacon when the
  // app is backgrounded, and reconciled against the backup on next load.

  const flushPending = useCallback(async () => {
    if (saveInFlightRef.current) return;
    const pending = pendingSaveRef.current;
    if (!pending) return;

    saveInFlightRef.current = true;
    let succeeded = false;
    try {
      const res = await fetch('/api/planograms/drawings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_id: pending.imageId, strokes: pending.annotations }),
      });
      if (!res.ok && res.status !== 410) throw new Error(`save failed: ${res.status}`);
      succeeded = true;

      if (pendingSaveRef.current === pending) {
        pendingSaveRef.current = null;
        clearBackup(pending.imageId);
        setSaveState('saved');
        if (savedFlashRef.current) clearTimeout(savedFlashRef.current);
        savedFlashRef.current = setTimeout(
          () => setSaveState(s => (s === 'saved' ? 'idle' : s)),
          1800
        );
      } else if (pendingSaveRef.current?.imageId !== pending.imageId) {
        // A newer save is queued for a different image; this one is settled.
        clearBackup(pending.imageId);
      }
    } catch {
      setSaveState('error');
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
      retryTimerRef.current = setTimeout(() => { void flushPending(); }, SAVE_RETRY_MS);
    } finally {
      saveInFlightRef.current = false;
      if (succeeded && pendingSaveRef.current) void flushPending();
    }
  }, []);

  const scheduleSave = useCallback((imageId: string, toSave: Annotation[]) => {
    const ts = Date.now();
    writeBackup(imageId, toSave, ts);
    pendingSaveRef.current = { imageId, annotations: toSave, ts };
    if (savedFlashRef.current) clearTimeout(savedFlashRef.current);
    setSaveState('saving');
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => { void flushPending(); }, SAVE_DEBOUNCE_MS);
  }, [flushPending]);

  // Flush without waiting when the app is backgrounded or the page closes
  const beaconFlush = useCallback(() => {
    const pending = pendingSaveRef.current;
    if (!pending) return;
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);

    const payload = JSON.stringify({ image_id: pending.imageId, strokes: pending.annotations });
    let sent = false;
    if (typeof navigator.sendBeacon === 'function') {
      try {
        sent = navigator.sendBeacon(
          '/api/planograms/drawings',
          new Blob([payload], { type: 'application/json' })
        );
      } catch {}
    }
    if (!sent) {
      try {
        void fetch('/api/planograms/drawings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
        });
      } catch {}
    }
    // The backup stays until a confirmed save; reconciled on next load.
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') beaconFlush();
    };
    window.addEventListener('pagehide', beaconFlush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', beaconFlush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [beaconFlush]);

  useEffect(() => {
    pruneOldBackups();
  }, []);

  // Flush pending work immediately when leaving this image
  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      void flushPending();
    };
  }, [image?.id, flushPending]);

  // Load drawing data (guarded against stale responses on fast tab switches)
  useEffect(() => {
    if (!image) return;
    let cancelled = false;
    const controller = new AbortController();
    setDrawingImageId(null);
    setLoadError(null);
    setAnnotations([]);
    setHistory([]);
    setFuture([]);
    setIsDrawing(false);
    currentStrokeRef.current = null;
    sweepRef.current = null;
    tapGestureRef.current = null;

    fetch(`/api/planograms/drawings?image_id=${encodeURIComponent(image.id)}`, {
      cache: 'no-store', signal: controller.signal,
    })
      .then(r => {
        if (!r.ok) throw new Error('Could not load annotations');
        return r.json();
      })
      .then(data => {
        if (cancelled) return;
        if (data.strokes != null && !Array.isArray(data.strokes)) throw new Error('Invalid annotations');
        let anns: Annotation[] = data.strokes || [];

        // Recover work that never reached the server (app was killed mid-save)
        const backup = readBackup(image.id);
        if (backup) {
          const serverTs = parseServerTime(data.updated_at);
          const differs = JSON.stringify(backup.annotations) !== JSON.stringify(anns);
          if (differs && backup.ts > serverTs - BACKUP_SKEW_MS) {
            anns = backup.annotations;
            scheduleSave(image.id, anns);
            onNotify?.('Gendannede ændringer der ikke var gemt', 'info');
          } else {
            clearBackup(image.id);
          }
        }

        setAnnotations(anns);
        setDrawingImageId(image.id);
        if (!pendingSaveRef.current) setSaveState('idle');
        setHistory([]);
        setFuture([]);
      })
      .catch(() => {
        if (!cancelled) setLoadError('drawing');
      });

    setPendingText(null);
    setTextValue('');
    setConfirmClear(false);
    resetView();

    return () => { cancelled = true; controller.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image?.id, reloadKey, resetView, scheduleSave]);

  // Draw everything on canvas
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !canvas.clientWidth || !canvas.clientHeight) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Keep stored brush widths in CSS pixels while rendering crisply on retina screens.
    ctx.setTransform(canvas.width / canvas.clientWidth, 0, 0, canvas.height / canvas.clientHeight, 0, 0);
    ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
    ctx.drawImage(img, 0, 0, canvas.clientWidth, canvas.clientHeight);

    const all = currentStrokeRef.current
      ? [...annotations, currentStrokeRef.current]
      : annotations;
    const marked = sweepRef.current?.marked;

    for (let idx = 0; idx < all.length; idx++) {
      const ann = all[idx];
      // Ghost annotations marked for deletion by the sweep gesture
      ctx.globalAlpha = marked?.has(idx) ? 0.4 : 1;
      if (isText(ann)) {
        const px = ann.size * canvas.clientHeight;
        ctx.font = CANVAS_MONO.replace('%', String(px));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(2, px * 0.16);
        ctx.strokeStyle = 'rgba(8, 9, 11, 0.85)';
        ctx.strokeText(ann.text, ann.x * canvas.clientWidth, ann.y * canvas.clientHeight);
        ctx.fillStyle = ann.color;
        ctx.fillText(ann.text, ann.x * canvas.clientWidth, ann.y * canvas.clientHeight);
        continue;
      }

      if (ann.points.length < 2) continue;
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = ann.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();

      const pts = ann.points.map(p => getCanvasPoint(p, canvas));
      ctx.moveTo(pts[0].x, pts[0].y);
      if (pts.length === 2) {
        ctx.lineTo(pts[1].x, pts[1].y);
      } else {
        // Smooth through midpoints for pen-like ink
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = (pts[i].x + pts[i + 1].x) / 2;
          const midY = (pts[i].y + pts[i + 1].y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }
        ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Delete-sweep trail: fades out toward the tail
    const sweep = sweepRef.current;
    if (sweep && sweep.points.length > 0) {
      const pts = sweep.points.map(p => getCanvasPoint(p, canvas));
      const baseWidth = Math.max(10, canvas.clientWidth * 0.014);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      // white underlay keeps the trail visible on any photo
      for (let i = 1; i < pts.length; i++) {
        const t = i / (pts.length - 1);
        ctx.strokeStyle = `rgba(255, 255, 255, ${(t * t * 0.4).toFixed(3)})`;
        ctx.lineWidth = baseWidth * (0.45 + 0.55 * t) * 1.6;
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
      for (let i = 1; i < pts.length; i++) {
        const t = i / (pts.length - 1);
        ctx.strokeStyle = `rgba(242, 85, 90, ${(t * t * 0.55).toFixed(3)})`;
        ctx.lineWidth = baseWidth * (0.45 + 0.55 * t);
        ctx.beginPath();
        ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
      const head = pts[pts.length - 1];
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2;
      ctx.fillStyle = 'rgba(242, 85, 90, 0.9)';
      ctx.beginPath();
      ctx.arc(head.x, head.y, Math.max(5, baseWidth * 0.4), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }, [annotations]);

  const resizeCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    const img = imgRef.current;
    if (!canvas || !container || !img) return;

    const padding = window.getComputedStyle(container);
    const containerW = Math.max(1, container.clientWidth - parseFloat(padding.paddingLeft) - parseFloat(padding.paddingRight));
    const containerH = Math.max(1, container.clientHeight - parseFloat(padding.paddingTop) - parseFloat(padding.paddingBottom));
    const imgRatio = img.naturalWidth / img.naturalHeight;

    let w, h;
    if (containerW / containerH > imgRatio) {
      h = containerH;
      w = h * imgRatio;
    } else {
      w = containerW;
      h = w / imgRatio;
    }

    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(w * pixelRatio);
    canvas.height = Math.round(h * pixelRatio);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    setOffsetState(clampOffset(offsetRef.current, zoomRef.current));
    redraw();
  }, [clampOffset, redraw, setOffsetState]);

  resizeCanvasRef.current = resizeCanvas;

  useEffect(() => {
    if (!image) return;
    let cancelled = false;
    imgRef.current = null;
    setPhotoImageId(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      resizeCanvasRef.current();
      setPhotoImageId(image.id);
    };
    img.onerror = () => { if (!cancelled) setLoadError('photo'); };
    img.src = `/api/images/${image.filename}`;
    return () => { cancelled = true; img.onload = null; img.onerror = null; };
  }, [image?.id, image?.filename, reloadKey]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const resize = () => resizeCanvasRef.current();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    window.addEventListener('resize', resize);
    return () => { observer.disconnect(); window.removeEventListener('resize', resize); };
  }, [image?.id]);

  useEffect(() => {
    redraw();
  }, [annotations, redraw]);

  useEffect(() => {
    if (pendingText) textInputRef.current?.focus();
  }, [pendingText]);

  // Get point from event (mouse or touch)
  const getPoint = (e: React.MouseEvent | React.TouchEvent): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();

    let clientX, clientY;
    if ('touches' in e) {
      if (e.touches.length === 0) return null;
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }

    return {
      x: (clientX - rect.left) / rect.width,
      y: (clientY - rect.top) / rect.height,
    };
  };

  const commitAnnotations = useCallback((next: Annotation[]) => {
    if (!isReady) return;
    setHistory(prev => {
      const h = [...prev, annotations];
      return h.length > HISTORY_LIMIT ? h.slice(h.length - HISTORY_LIMIT) : h;
    });
    setFuture([]);
    setAnnotations(next);
    if (image) scheduleSave(image.id, next);
  }, [annotations, image, isReady, scheduleSave]);

  // --- Text tool ---

  const commitPendingText = useCallback(() => {
    const value = textValue.trim();
    if (pendingText && value) {
      commitAnnotations([...annotations, {
        type: 'text',
        x: pendingText.x,
        y: pendingText.y,
        text: value,
        color,
        size: TEXT_SIZE_BY_BRUSH[brushSize] || 0.075,
      }]);
    }
    setPendingText(null);
    setTextValue('');
  }, [annotations, brushSize, color, commitAnnotations, pendingText, textValue]);

  const openTextInput = (point: Point) => {
    // An open, still-empty box just moves to the new tap point — so a bad
    // placement is fixed by tapping again, even inside the box itself.
    if (pendingText && !textValue.trim()) {
      setPendingText(point);
      return;
    }
    commitPendingText();
    setTextValue('');
    setPendingText(point);
  };

  const switchMode = (next: Mode) => {
    if (pendingText) commitPendingText();
    setMode(next);
  };

  // --- Drawing ---

  const handleStart = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    const point = getPoint(e);
    if (!point) return;

    setIsDrawing(true);
    currentStrokeRef.current = {
      points: [point],
      color,
      width: brushSize,
    };
  };

  const cancelCurrentStroke = () => {
    setIsDrawing(false);
    currentStrokeRef.current = null;
    redraw();
  };

  // --- Delete sweep ---
  // Hold and drag in delete mode: everything the cursor passes over is
  // marked (ghosted) and removed on release. Right-click or Escape cancels.

  const hitAnnotationAt = useCallback((point: Point): number | undefined => {
    for (let index = annotations.length - 1; index >= 0; index--) {
      const ann = annotations[index];
      if (isText(ann) ? isPointOnText(ann, point) : isPointNearStroke(ann, point)) {
        return index;
      }
    }
    return undefined;
  }, [annotations, isPointNearStroke, isPointOnText]);

  // A hit stroke takes its whole connected cluster (a drawn digit is
  // several strokes but one item); text labels are standalone.
  const collectCluster = useCallback((startIndex: number): Set<number> => {
    const cluster = new Set<number>();
    const stack = [startIndex];

    while (stack.length > 0) {
      const current = stack.pop()!;
      if (cluster.has(current)) continue;
      cluster.add(current);

      const a = annotations[current];
      if (isText(a)) continue;

      for (let i = 0; i < annotations.length; i++) {
        const b = annotations[i];
        if (!cluster.has(i) && !isText(b) && strokesTouch(a, b)) stack.push(i);
      }
    }
    return cluster;
  }, [annotations, strokesTouch]);

  const startSweep = useCallback((point: Point) => {
    const marked = new Set<number>();
    const hit = hitAnnotationAt(point);
    if (hit !== undefined) collectCluster(hit).forEach(i => marked.add(i));
    sweepRef.current = { points: [point], marked };
    redraw();
  }, [collectCluster, hitAnnotationAt, redraw]);

  const extendSweep = useCallback((point: Point) => {
    const sweep = sweepRef.current;
    if (!sweep) return;

    sweep.points.push(point);
    if (sweep.points.length > SWEEP_TRAIL_LENGTH) {
      sweep.points.splice(0, sweep.points.length - SWEEP_TRAIL_LENGTH);
    }

    const hit = hitAnnotationAt(point);
    if (hit !== undefined && !sweep.marked.has(hit)) {
      collectCluster(hit).forEach(i => sweep.marked.add(i));
    }
    redraw();
  }, [collectCluster, hitAnnotationAt, redraw]);

  const finishSweep = useCallback(() => {
    const sweep = sweepRef.current;
    sweepRef.current = null;
    if (!sweep) return;

    if (sweep.marked.size > 0) {
      commitAnnotations(annotations.filter((_, index) => !sweep.marked.has(index)));
    } else {
      redraw();
    }
  }, [annotations, commitAnnotations, redraw]);

  const cancelSweep = useCallback(() => {
    if (!sweepRef.current) return;
    sweepRef.current = null;
    redraw();
  }, [redraw]);

  // Cancel hooks live on window in the capture phase so the right button
  // is caught even mid-drag, before anything else can swallow it.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      if (e.key === 'Escape') cancelSweep();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 2 && sweepRef.current) {
        e.preventDefault();
        suppressContextMenuRef.current = true;
        cancelSweep();
      }
    };
    const onContextMenu = (e: MouseEvent) => {
      if (sweepRef.current || suppressContextMenuRef.current) {
        e.preventDefault();
        suppressContextMenuRef.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('contextmenu', onContextMenu, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('contextmenu', onContextMenu, true);
    };
  }, [cancelSweep]);

  const handleMove = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    if (!isDrawing || !currentStrokeRef.current) return;
    const point = getPoint(e);
    if (!point) return;

    currentStrokeRef.current.points.push(point);
    redraw();
  };

  const handleEnd = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    if (!isDrawing || !currentStrokeRef.current) return;
    setIsDrawing(false);

    const newStroke = currentStrokeRef.current;
    currentStrokeRef.current = null;

    if (newStroke.points.length >= 2) {
      commitAnnotations([...annotations, newStroke]);
    }
  };

  // --- Touch orchestration (pinch / tap / draw) ---

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (!isReady) return;
    if (e.touches.length === 2) {
      e.preventDefault();
      if (isDrawing) cancelCurrentStroke();
      tapGestureRef.current = null;
      cancelSweep();
      pinchRef.current = {
        distance: getTouchDistance(e.touches),
        midpoint: getTouchMidpoint(e.touches),
        scale: zoomRef.current,
        offset: offsetRef.current,
      };
      return;
    }

    if (pinchRef.current || e.touches.length !== 1) return;

    if (mode === 'select') {
      e.preventDefault();
      const point = getPoint(e);
      if (point) startSweep(point);
      return;
    }

    if (mode === 'text') {
      const point = getPoint(e);
      if (!point) return;

      tapGestureRef.current = {
        active: true,
        moved: false,
        start: point,
      };
      return;
    }

    handleStart(e);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length === 2) {
      const pinch = pinchRef.current;
      if (!pinch) return;

      e.preventDefault();

      const nextZoom = clampZoom(pinch.scale * (getTouchDistance(e.touches) / pinch.distance));
      const midpoint = getTouchMidpoint(e.touches);
      const nextOffset = clampOffset({
        x: pinch.offset.x + (midpoint.x - pinch.midpoint.x),
        y: pinch.offset.y + (midpoint.y - pinch.midpoint.y),
      }, nextZoom);

      setZoomState(nextZoom);
      setOffsetState(nextOffset);
      return;
    }

    if (pinchRef.current) return;

    if (mode === 'select') {
      e.preventDefault();
      const point = getPoint(e);
      if (point) extendSweep(point);
      return;
    }

    if (mode === 'text') {
      const point = getPoint(e);
      const gesture = tapGestureRef.current;

      if (!point || !gesture?.active) return;

      if (getDistanceBetweenPoints(gesture.start, point) * Math.max(window.innerWidth, window.innerHeight) > SELECT_MOVE_TOLERANCE) {
        tapGestureRef.current = { ...gesture, moved: true };
      }
      return;
    }

    handleMove(e);
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (pinchRef.current) {
      if (e.touches.length < 2) pinchRef.current = null;
      return;
    }

    if (mode === 'select') {
      finishSweep();
      return;
    }

    if (mode === 'text') {
      const gesture = tapGestureRef.current;
      const point = gesture?.start;
      tapGestureRef.current = null;

      if (gesture?.active && !gesture.moved && point) {
        openTextInput(point);
      }
      return;
    }

    handleEnd(e);
  };

  const handleTouchCancel = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (mode === 'select') {
      cancelSweep();
      return;
    }
    handleTouchEnd(e);
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isReady) return;
    if (mode === 'select') {
      if (e.button === 0) finishSweep();
      return;
    }
    if (mode === 'text') {
      const point = getPoint(e);
      if (point) openTextInput(point);
      return;
    }

    handleEnd(e);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isReady) return;
    if (mode === 'select') {
      if (e.button === 2) {
        cancelSweep();
        return;
      }
      if (e.button !== 0) return;
      const point = getPoint(e);
      if (point) startSweep(point);
      return;
    }
    if (mode !== 'draw') return;
    handleStart(e);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (mode === 'select') {
      if (!sweepRef.current) return;
      const point = getPoint(e);
      if (point) extendSweep(point);
      return;
    }
    if (mode !== 'draw') return;
    handleMove(e);
  };

  const handleMouseLeave = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (mode === 'select') {
      // Dragging off the photo aborts the sweep — nothing is deleted
      cancelSweep();
      return;
    }
    if (mode !== 'draw') return;
    handleEnd(e);
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (mode !== 'select') return;
    e.preventDefault();
    cancelSweep();
  };

  // --- History ---

  const undo = useCallback(() => {
    if (!isReady || history.length === 0) return;
    cancelSweep();
    const previous = history[history.length - 1];
    setHistory(h => h.slice(0, -1));
    setFuture(f => [...f, annotations]);
    setAnnotations(previous);
    if (image) scheduleSave(image.id, previous);
  }, [annotations, cancelSweep, history, image, isReady, scheduleSave]);

  const redo = useCallback(() => {
    if (!isReady || future.length === 0) return;
    cancelSweep();
    const next = future[future.length - 1];
    setFuture(f => f.slice(0, -1));
    setHistory(h => [...h, annotations]);
    setAnnotations(next);
    if (image) scheduleSave(image.id, next);
  }, [annotations, cancelSweep, future, image, isReady, scheduleSave]);

  const requestClear = useCallback(() => {
    if (!isReady || annotations.length === 0) return;
    setConfirmClear(true);
  }, [annotations.length, isReady]);

  const confirmClearYes = useCallback(() => {
    setConfirmClear(false);
    commitAnnotations([]);
  }, [commitAnnotations]);

  // Y confirms, N or Escape cancels — while open, all other binds pause
  useEffect(() => {
    if (!confirmClear) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (key === 'y') {
        e.preventDefault();
        confirmClearYes();
      } else if (key === 'n' || e.key === 'Escape') {
        e.preventDefault();
        setConfirmClear(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmClear, confirmClearYes]);

  // Keyboard navigation: 1–4 (also numpad) jumps to that Automat, H/L steps
  // left/right. While the number box is open it has focus, so keystrokes go
  // into it and never reach this handler — typing always wins.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmClear || document.querySelector('[aria-modal="true"]')) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const images = planogram.images;
      if (images.length === 0) return;

      // dd (vim) — clear the current image, after confirmation
      if (e.key.toLowerCase() === 'd') {
        const now = Date.now();
        if (now - lastDPressRef.current < 600) {
          lastDPressRef.current = 0;
          requestClear();
        } else {
          lastDPressRef.current = now;
        }
        return;
      }

      if (e.key >= '1' && e.key <= '4') {
        const index = images.findIndex(img => img.position === Number(e.key) - 1);
        if (index !== -1) {
          e.preventDefault();
          if (pendingText) commitPendingText();
          setActiveImage(index);
        }
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'h' || key === 'l') {
        e.preventDefault();
        if (pendingText) commitPendingText();
        setActiveImage(prev => {
          const next = key === 'h' ? prev - 1 : prev + 1;
          return Math.min(images.length - 1, Math.max(0, next));
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [planogram.images, pendingText, commitPendingText, confirmClear, requestClear]);

  // Undo: U or Ctrl/Cmd+Z — Redo: Ctrl+R (NeoVim), Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmClear || document.querySelector('[aria-modal="true"]')) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      const key = e.key.toLowerCase();
      const mod = e.metaKey || e.ctrlKey;

      if (!mod && !e.altKey && key === 'u') {
        e.preventDefault();
        undo();
        return;
      }
      if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && key === 'r') {
        e.preventDefault(); // also stops the browser reload on Ctrl+R
        redo();
        return;
      }
      if (!mod) return;

      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, confirmClear]);

  // --- Share / export ---

  const shareImage = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !image || !isReady) return;

    const blob: Blob | null = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) {
      onNotify?.('Kunne ikke eksportere billedet.', 'error');
      return;
    }

    const filename = `automat-${image.position + 1}-${planogram.month_start}.png`;
    const file = new File([blob], filename, { type: 'image/png' });

    if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `Automat ${image.position + 1} · ${formatMonthRange(planogram.month_start, planogram.month_end)}`,
        });
        onNotify?.('Billede delt');
      } catch {
        // user cancelled the share sheet — not an error
      }
      return;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    onNotify?.('Billede downloadet');
  };

  // Pending text input position in container coordinates
  const textInputStyle = (() => {
    if (!pendingText) return undefined;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return undefined;

    const canvasRect = canvas.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const fontPx = (TEXT_SIZE_BY_BRUSH[brushSize] || 0.075) * canvasRect.height;

    return {
      left: canvasRect.left - containerRect.left + pendingText.x * canvasRect.width,
      top: canvasRect.top - containerRect.top + pendingText.y * canvasRect.height,
      fontSize: Math.max(13, Math.min(fontPx * 0.65, 26)),
      color,
    } as React.CSSProperties;
  })();

  if (!image) {
    return (
      <div className={styles.noImage}>
        <div className={styles.emptyIcon}><Icon name="image" size={30} /></div>
        <h2>Gør klar til opfyldning</h2>
        <p>Tilføj et foto af automaten, så du kan skrive antal direkte på varerne.</p>
        {onEdit && (
          <button className={styles.primaryButton} onClick={onEdit}>
            <Icon name="plus" size={18} /> Tilføj billeder
          </button>
        )}
      </div>
    );
  }

  const saveLabel = !isReady
    ? loadError ? 'Ikke indlæst' : 'Henter…'
    : saveState === 'saving' ? 'Gemmer…'
      : saveState === 'error' ? 'Ikke gemt · prøver igen' : 'Alt er gemt';
  const modeHint = mode === 'text'
    ? 'Tryk på en vare, og indtast antal'
    : mode === 'select'
      ? 'Stryg over de tal, du vil fjerne'
      : 'Skriv antal direkte på varerne';

  return (
    <div className={styles.container} data-focus={focusMode}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h1>Opfyldning</h1>
          <p>{formatMonthRangeShort(planogram.month_start, planogram.month_end)}</p>
        </div>
        <div className={styles.headerActions}>
          <button className={styles.focusButton} onClick={() => setFocusMode(true)} disabled={!isReady} aria-label="Fokusvisning" title="Fokusvisning">
            <Icon name="expand" size={19} />
          </button>
          {onEdit && (
            <button className={styles.editButton} onClick={onEdit} aria-label="Rediger planogram" title="Rediger planogram">
              <Icon name="settings" size={19} /><span>Rediger</span>
            </button>
          )}
          <button className={styles.shareButton} onClick={shareImage} disabled={!isReady} aria-label="Del billede" title="Del billede med dine tal">
            <Icon name="share" size={19} /><span>Del billede</span>
          </button>
        </div>
      </header>

      <div className={styles.machineBar}>
        <div className={styles.tabs} role="tablist" aria-label="Vælg automat">
          {planogram.images.map((img, i) => (
            <button
              key={img.id}
              role="tab"
              aria-selected={activeImage === i}
              aria-controls="machine-drawing"
              className={`${styles.machineTab} ${activeImage === i ? styles.machineTabActive : ''}`}
              onClick={() => { if (pendingText) commitPendingText(); setActiveImage(i); }}
              aria-label={`Automat ${img.position + 1}`}
            >
              {/* A thumbnail makes machines recognisable at a glance. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.thumbnail} src={`/api/images/${img.filename}`} alt="" draggable={false} />
              <span className={styles.machineName}><span className={styles.machineWord}>Automat </span>{img.position + 1}</span>
              <span className={styles.selectedDot} />
            </button>
          ))}
        </div>
        <span className={styles.saveIndicator} data-state={loadError ? 'error' : saveState} role="status" aria-live="polite">
          {isReady && saveState !== 'saving' && saveState !== 'error'
            ? <Icon name="check" size={14} />
            : <span className={`${styles.statusDot} ${(!isReady && !loadError) || saveState === 'saving' ? styles.statusPulse : ''}`} />}
          {saveLabel}
        </span>
      </div>

      {focusMode && (
        <div className={styles.focusBar}>
          <strong>Automat {image.position + 1}</strong>
          <span className={styles.saveIndicator} data-state={saveState} role="status">{saveLabel}</span>
          <button onClick={() => setFocusMode(false)} aria-label="Afslut fokusvisning" title="Afslut fokusvisning (Esc)"><Icon name="close" size={20} /></button>
        </div>
      )}
      <div className={styles.canvasWrapper} ref={containerRef} id="machine-drawing" role="tabpanel" aria-label={`Automat ${image.position + 1}`} aria-busy={!isReady && !loadError}>
        <div
          className={styles.canvasStage}
          style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`, visibility: isReady ? 'visible' : 'hidden' }}
        >
          <canvas
            ref={canvasRef}
            aria-label={`Foto af automat ${image.position + 1}. ${modeHint}.`}
            className={`${styles.canvas} ${mode === 'select' ? styles.canvasSelect : ''} ${mode === 'text' ? styles.canvasText : ''}`}
            style={{ transform: `scale(${zoom})`, pointerEvents: isReady ? 'auto' : 'none' }}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseLeave}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchCancel}
            onContextMenu={handleContextMenu}
          />
        </div>

        {!isReady && (
          <div className={styles.canvasMessage} role={loadError ? 'alert' : 'status'}>
            {loadError ? <Icon name="image" size={30} /> : <span className={styles.spinner} />}
            <strong>{loadError ? 'Kunne ikke hente automaten' : 'Henter automat…'}</strong>
            {loadError && <>
              <p>Tjek forbindelsen, og prøv igen. Dine gemte tal bevares.</p>
              <button className={styles.primaryButton} onClick={() => setReloadKey(key => key + 1)}>Prøv igen</button>
            </>}
          </div>
        )}

        {isReady && (
          <div className={`${styles.viewControls} ${zoom <= MIN_ZOOM ? styles.viewControlsFit : ''}`} aria-label="Zoom">
            <button onClick={() => {
              const next = clampZoom(zoom - 0.5);
              setZoomState(next);
              setOffsetState(clampOffset(offset, next));
            }} disabled={zoom <= MIN_ZOOM} aria-label="Zoom ud" title="Zoom ud"><Icon name="zoomOut" size={18} /></button>
            <button className={styles.zoomLabel} onClick={resetView} aria-label="Vis hele billedet" title="Vis hele billedet">{Math.round(zoom * 100)}%</button>
            <button onClick={() => setZoomState(clampZoom(zoom + 0.5))} disabled={zoom >= MAX_ZOOM} aria-label="Zoom ind" title="Zoom ind"><Icon name="zoomIn" size={18} /></button>
          </div>
        )}

        {pendingText && textInputStyle && isReady && (
          <input
            ref={textInputRef}
            className={styles.textInput}
            style={textInputStyle}
            value={textValue}
            placeholder="6"
            aria-label="Antal varer"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            enterKeyHint="done"
            onChange={e => setTextValue(e.target.value.replace(/[^0-9]/g, ''))}
            onKeyDown={e => {
              if (e.key === 'Enter') commitPendingText();
              if (e.key === 'Escape') { setPendingText(null); setTextValue(''); }
            }}
            onBlur={commitPendingText}
          />
        )}
      </div>

      <div className={styles.contextBar}>
        <span><Icon name={mode === 'select' ? 'eraser' : mode === 'text' ? 'number' : 'pen'} size={14} />{modeHint}</span>
        <span className={styles.gestureHint}>Zoom med to fingre</span>
      </div>

      {toolbarExpanded && <button className={styles.paletteDismiss} onClick={() => setToolbarExpanded(false)} aria-label="Luk tegneindstillinger" tabIndex={-1} />}
      <div className={styles.toolbar}>
        {toolbarExpanded && (
          <div className={styles.settingsPanel} role="dialog" aria-label="Tegneindstillinger">
            <div className={styles.settingsHeading}>
              <strong>Farve og størrelse</strong>
              <button className={styles.toolButton} onClick={() => setToolbarExpanded(false)} aria-label="Luk indstillinger"><Icon name="close" size={18} /></button>
            </div>
            <div className={styles.colorRow} aria-label="Stregfarve">
              {COLORS.map((c, index) => (
                <button
                  key={c}
                  className={`${styles.colorButton} ${color === c ? styles.colorActive : ''}`}
                  onClick={() => setColor(c)}
                  aria-label={COLOR_NAMES[index]}
                  aria-pressed={color === c}
                  title={COLOR_NAMES[index]}
                >
                  <span className={styles.colorSwatch} style={{ background: c }}>
                    {color === c && <Icon name="check" size={17} strokeWidth={2.5} />}
                  </span>
                </button>
              ))}
            </div>
            <div className={styles.sizeRow}>
              {BRUSH_SIZES.map((size, index) => (
                <button key={size} className={`${styles.sizeButton} ${brushSize === size ? styles.sizeActive : ''}`} onClick={() => setBrushSize(size)} aria-pressed={brushSize === size}>
                  {mode === 'text'
                    ? <span className={styles.textSizeGlyph} style={{ fontSize: 14 + index * 4 }}>6</span>
                    : <span className={styles.brushDot} style={{ width: size + 3, height: size + 3 }} />}
                  {['Fin', 'Mellem', 'Kraftig'][index]}
                </button>
              ))}
            </div>
            <button className={styles.clearButton} onClick={() => { setToolbarExpanded(false); requestClear(); }} disabled={!isReady || annotations.length === 0}>
              <Icon name="trash" size={17} /> Ryd alle tal på billedet
            </button>
          </div>
        )}
        <div className={styles.toolbarMain} role="toolbar" aria-label="Tegneværktøjer">
          <div className={styles.modeSwitch}>
            <button className={`${styles.modeButton} ${mode === 'draw' ? styles.modeActive : ''}`} onClick={() => switchMode('draw')} aria-pressed={mode === 'draw'}>
              <Icon name="pen" size={21} /><span>Tegn</span>
            </button>
            <button className={`${styles.modeButton} ${mode === 'text' ? styles.modeActive : ''}`} onClick={() => switchMode('text')} aria-pressed={mode === 'text'}>
              <Icon name="number" size={21} /><span>Tal</span>
            </button>
            <button className={`${styles.modeButton} ${mode === 'select' ? styles.modeActive : ''}`} onClick={() => switchMode('select')} aria-pressed={mode === 'select'}>
              <Icon name="eraser" size={21} /><span>Viskelæder</span>
            </button>
          </div>
          <div className={styles.toolbarDivider} />
          <div className={styles.historyControls}>
            <button className={styles.toolButton} onClick={undo} disabled={!isReady || history.length === 0} aria-label="Fortryd" title="Fortryd (Ctrl+Z)"><Icon name="undo" size={21} /></button>
            <button className={styles.toolButton} onClick={redo} disabled={!isReady || future.length === 0} aria-label="Gentag" title="Gentag (Ctrl+Shift+Z)"><Icon name="redo" size={21} /></button>
          </div>
          <div className={styles.toolbarDivider} />
          <button className={`${styles.colorToggle} ${toolbarExpanded ? styles.colorToggleActive : ''}`} onClick={() => setToolbarExpanded(!toolbarExpanded)} aria-label="Farve og stregtykkelse" aria-expanded={toolbarExpanded} title="Farve og stregtykkelse">
            <span className={styles.colorDot} style={{ background: color }} />
            <span className={styles.colorLabel}>Streg</span>
            <span className={`${styles.colorChevron} ${toolbarExpanded ? styles.chevronUp : ''}`}><Icon name="chevronDown" size={14} /></span>
          </button>
          <span className={styles.autoSaveNote}><Icon name="check" size={14} /> Gemmes automatisk</span>
        </div>
      </div>

      {confirmClear && (
        <div className={styles.confirmBackdrop} onClick={() => setConfirmClear(false)}>
          <div className={styles.confirmCard} onClick={e => e.stopPropagation()} role="alertdialog" aria-modal="true" aria-labelledby="clear-title" aria-describedby="clear-description" onKeyDown={e => {
            if (e.key !== 'Tab') return;
            const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('button');
            if (e.shiftKey && document.activeElement === buttons[0]) { e.preventDefault(); buttons[buttons.length - 1].focus(); }
            else if (!e.shiftKey && document.activeElement === buttons[buttons.length - 1]) { e.preventDefault(); buttons[0].focus(); }
          }}>
            <div className={styles.clearIcon}><Icon name="trash" size={24} /></div>
            <h2 id="clear-title">Ryd automat {image.position + 1}?</h2>
            <p id="clear-description">Alle tegninger og tal på billedet fjernes. Du kan stadig fortryde bagefter.</p>
            <div className={styles.confirmActions}>
              <button className={styles.confirmNo} onClick={() => setConfirmClear(false)} autoFocus>Annuller</button>
              <button className={styles.confirmYes} onClick={confirmClearYes}>Ryd alle tal</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
