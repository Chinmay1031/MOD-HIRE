import { Crop, ImagePlus, Loader2, Move, RefreshCw, Trash2 } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { ApiError, registrationApi } from '@/features/registration/api';
import type { MediaKind } from '@/features/registration/types';
import { dashboardApi } from '../api';
import { useDashboard } from '../useDashboard';
import { CropDialog } from './CropDialog';
import { checkImageFile } from './files';
import styles from '../Dashboard.module.css';

interface Props {
  kind: Extract<MediaKind, 'profile' | 'cover' | 'headshot' | 'full_body'>;
  label: string;
  help: string;
  /** Shape of the preview and the default crop. */
  ratio: number;
  round?: boolean;
}

/**
 * One image (profile photo, cover, headshot, full body): upload, replace,
 * crop, reposition (focal point) or remove. Changes go to the draft.
 */
export function ImageSlot({ kind, label, help, ratio, round = false }: Props) {
  const { state, mediaChanged } = useDashboard();
  const item = state?.draft.media.find((m) => m.kind === kind) ?? null;
  const inputRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cropping, setCropping] = useState(false);
  const [repositioning, setRepositioning] = useState(false);
  const [focal, setFocal] = useState<{ x: number; y: number } | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const fx = focal?.x ?? item?.focal_x ?? 50;
  const fy = focal?.y ?? item?.focal_y ?? 50;

  async function upload(file: File) {
    const problem = checkImageFile(file);
    if (problem) return setError(problem);
    setError(null);
    setProgress(0);
    try {
      // Replacing keeps the same image (and its place); a first upload creates it.
      if (item) await dashboardApi.replace(item.id, file, setProgress);
      else await registrationApi.uploadMedia(kind, file, setProgress);
      await mediaChanged();
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.image ?? err.message) : 'Upload failed. Please try again.');
    } finally {
      setProgress(null);
    }
  }

  async function remove() {
    if (!item) return;
    setConfirmRemove(false);
    try {
      await registrationApi.deleteMedia(item.id);
      await mediaChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not remove the image.');
    }
  }

  async function saveFocal() {
    if (!item || !focal) return setRepositioning(false);
    try {
      await registrationApi.updateMedia(item.id, { focal_x: focal.x, focal_y: focal.y });
      await mediaChanged();
      setFocal(null);
      setRepositioning(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the position.');
    }
  }

  const pickFocal = (e: MouseEvent<HTMLDivElement>) => {
    if (!repositioning) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setFocal({
      x: Math.round(((e.clientX - rect.left) / rect.width) * 100),
      y: Math.round(((e.clientY - rect.top) / rect.height) * 100),
    });
  };

  const nudgeFocal = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!repositioning) return;
    const step = e.shiftKey ? 10 : 2;
    const d: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const m = d[e.key];
    if (e.key === 'Enter') return void saveFocal();
    if (!m) return;
    e.preventDefault();
    setFocal({ x: Math.min(100, Math.max(0, fx + m[0])), y: Math.min(100, Math.max(0, fy + m[1])) });
  };

  return (
    <div className={styles.slot}>
      <div className={styles.slotHead}>
        <h3 className={styles.slotTitle}>{label}</h3>
        <p className={styles.groupHelp}>{help}</p>
      </div>

      <div
        className={`${styles.slotImage} ${round ? styles.round : ''} ${repositioning ? styles.repositioning : ''}`}
        style={{ aspectRatio: String(ratio) }}
        onClick={pickFocal}
        onKeyDown={nudgeFocal}
        tabIndex={repositioning ? 0 : -1}
        role={repositioning ? 'application' : undefined}
        aria-label={repositioning ? 'Click the part to keep in view, or use the arrow keys. Enter saves.' : undefined}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const file = e.dataTransfer.files[0];
          if (file) void upload(file);
        }}
      >
        {item ? (
          <img src={item.url} alt={label} style={{ objectPosition: `${fx}% ${fy}%` }} draggable={false} />
        ) : (
          <button type="button" className={styles.emptySlot} onClick={() => inputRef.current?.click()}>
            <ImagePlus size={22} aria-hidden="true" />
            <span>Add {label.toLowerCase()}</span>
            <span className={styles.small}>or drop a photo here</span>
          </button>
        )}
        {repositioning && <span className={styles.focalDot} style={{ left: `${fx}%`, top: `${fy}%` }} aria-hidden="true" />}
        {progress !== null && (
          <div className={styles.progressOverlay}>
            <progress value={progress} max={1} aria-label="Upload progress" />
          </div>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void upload(file);
        }}
      />

      {item && (
        <div className={styles.slotActions}>
          {repositioning ? (
            <>
              <button type="button" className={styles.primaryButton} onClick={saveFocal}>
                Save position
              </button>
              <button
                type="button"
                className={styles.ghostButton}
                onClick={() => {
                  setFocal(null);
                  setRepositioning(false);
                }}
              >
                Cancel
              </button>
            </>
          ) : confirmRemove ? (
            <>
              <span className={styles.small}>Remove this image from your draft?</span>
              <button type="button" className={styles.dangerButton} onClick={remove}>
                Remove
              </button>
              <button type="button" className={styles.ghostButton} onClick={() => setConfirmRemove(false)}>
                Keep
              </button>
            </>
          ) : (
            <>
              <button type="button" className={styles.iconButton} onClick={() => inputRef.current?.click()} disabled={progress !== null}>
                {progress !== null ? <Loader2 size={16} className={styles.spin} aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}
                Replace
              </button>
              <button type="button" className={styles.iconButton} onClick={() => setCropping(true)}>
                <Crop size={16} aria-hidden="true" /> Crop
              </button>
              <button type="button" className={styles.iconButton} onClick={() => setRepositioning(true)}>
                <Move size={16} aria-hidden="true" /> Reposition
              </button>
              <button type="button" className={styles.iconButton} onClick={() => setConfirmRemove(true)}>
                <Trash2 size={16} aria-hidden="true" /> Remove
              </button>
            </>
          )}
        </div>
      )}

      {error && (
        <p className={styles.errorText} role="alert">
          {error}
        </p>
      )}

      {cropping && item && (
        <CropDialog
          item={item}
          defaultRatio={ratio}
          onClose={() => setCropping(false)}
          onCropped={() => {
            setCropping(false);
            void mediaChanged();
          }}
        />
      )}
    </div>
  );
}
