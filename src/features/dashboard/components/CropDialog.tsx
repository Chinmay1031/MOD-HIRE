import { Loader2 } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ApiError } from '@/features/registration/api';
import type { MediaItem } from '@/features/registration/types';
import { dashboardApi } from '../api';
import styles from '../Dashboard.module.css';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const ASPECTS: { label: string; ratio: number | null }[] = [
  { label: 'Free', ratio: null },
  { label: '3:4', ratio: 3 / 4 },
  { label: '4:5', ratio: 4 / 5 },
  { label: '1:1', ratio: 1 },
  { label: '16:9', ratio: 16 / 9 },
];
const MIN = 0.1;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

interface Props {
  item: MediaItem;
  /** Preselected aspect, e.g. 16/9 for a cover. */
  defaultRatio?: number | null;
  onClose: () => void;
  onCropped: (item: MediaItem) => void;
}

/**
 * Choose the part of a photo to keep. The server makes a new, cropped file;
 * the original stays in use by the published profile until you publish.
 */
export function CropDialog({ item, defaultRatio = null, onClose, onCropped }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState<number | null>(defaultRatio);
  const [box, setBox] = useState<Box>({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ mode: 'move' | 'resize'; startX: number; startY: number; start: Box } | null>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  /** Height (as a fraction) that gives `ratio` for a width fraction, on this image. */
  const heightFor = (w: number, r: number) => (w * item.width) / (r * item.height);

  const fit = (next: Box, r: number | null): Box => {
    let { x, y, w, h } = next;
    w = clamp(w, MIN, 1);
    if (r) {
      h = heightFor(w, r);
      if (h > 1) {
        h = 1;
        w = (h * r * item.height) / item.width;
      }
    }
    h = clamp(h, MIN, 1);
    x = clamp(x, 0, 1 - w);
    y = clamp(y, 0, 1 - h);
    return { x, y, w, h };
  };

  const chooseRatio = (r: number | null) => {
    setRatio(r);
    setBox((b) => fit({ ...b, x: b.x, y: b.y }, r));
  };

  useEffect(() => {
    setBox((b) => fit(b, ratio));
    // Only on open: fit the preset ratio to this image.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPointerDown = (mode: 'move' | 'resize') => (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { mode, startX: e.clientX, startY: e.clientY, start: box };
  };

  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    const frame = frameRef.current?.getBoundingClientRect();
    if (!d || !frame) return;
    const dx = (e.clientX - d.startX) / frame.width;
    const dy = (e.clientY - d.startY) / frame.height;
    if (d.mode === 'move') setBox(fit({ ...d.start, x: d.start.x + dx, y: d.start.y + dy }, ratio));
    else setBox(fit({ ...d.start, w: d.start.w + dx, h: d.start.h + dy }, ratio));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const step = 0.01;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const m = moves[e.key];
    if (!m) return;
    e.preventDefault();
    setBox((b) =>
      e.shiftKey ? fit({ ...b, w: b.w + m[0], h: b.h + m[1] }, ratio) : fit({ ...b, x: b.x + m[0], y: b.y + m[1] }, ratio),
    );
  };

  async function apply() {
    setBusy(true);
    setError(null);
    try {
      const res = await dashboardApi.crop(item.id, { x: box.x, y: box.y, width: box.w, height: box.h });
      onCropped(res.item);
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.crop ?? err.message) : 'Could not crop this photo.');
      setBusy(false);
    }
  }

  const pct = (v: number) => `${v * 100}%`;

  return (
    <dialog ref={dialogRef} className={styles.dialog} onClose={onClose} aria-labelledby="crop-title">
      <h2 id="crop-title" className={styles.dialogTitle}>
        Crop photo
      </h2>
      <div className={styles.aspects} role="radiogroup" aria-label="Shape">
        {ASPECTS.map((a) => (
          <button
            key={a.label}
            type="button"
            role="radio"
            aria-checked={ratio === a.ratio}
            className={styles.aspect}
            onClick={() => chooseRatio(a.ratio)}
          >
            {a.label}
          </button>
        ))}
      </div>

      <div
        ref={frameRef}
        className={styles.cropFrame}
        style={{ aspectRatio: `${item.width} / ${item.height}` }}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
      >
        <img src={item.url} alt="" draggable={false} />
        <div
          className={styles.cropBox}
          style={{ left: pct(box.x), top: pct(box.y), width: pct(box.w), height: pct(box.h) }}
          tabIndex={0}
          role="slider"
          aria-label="Crop area. Arrow keys move it; Shift and arrow keys resize it."
          aria-valuetext={`${Math.round(box.w * 100)}% wide, ${Math.round(box.h * 100)}% high`}
          onPointerDown={onPointerDown('move')}
          onKeyDown={onKeyDown}
        >
          <span className={styles.cropHandle} onPointerDown={onPointerDown('resize')} aria-hidden="true" />
        </div>
      </div>

      {error && (
        <p className={styles.errorText} role="alert">
          {error}
        </p>
      )}
      <div className={styles.dialogActions}>
        <button type="button" className={styles.ghostButton} onClick={() => dialogRef.current?.close()}>
          Cancel
        </button>
        <button type="button" className={styles.primaryButton} onClick={apply} disabled={busy}>
          {busy ? <Loader2 size={16} className={styles.spin} aria-hidden="true" /> : null} Apply crop
        </button>
      </div>
    </dialog>
  );
}
