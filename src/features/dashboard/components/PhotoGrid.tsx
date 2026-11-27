import { ChevronLeft, ChevronRight, EyeOff, Pin, X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import styles from '../Dashboard.module.css';

export interface GridPhoto {
  id: string;
  url: string;
  title: string;
  credits: string;
  description: string;
  /** Further caption lines in the full view (project credits, copyright). */
  notes?: string[];
  focal_x: number;
  focal_y: number;
  isMain?: boolean;
  isPrivate?: boolean;
}

/**
 * Instagram-style grid: three equal portrait tiles per row, each cropped
 * around its focal point. Opening a tile shows the whole, uncropped photo.
 */
export function PhotoGrid({ photos, label }: { photos: GridPhoto[]; label: string }) {
  const [open, setOpen] = useState<number | null>(null);

  return (
    <>
      <ul className={styles.igGrid} aria-label={label}>
        {photos.map((p, i) => (
          <li key={p.id}>
            <button
              type="button"
              className={styles.igTile}
              onClick={() => setOpen(i)}
              aria-label={`Open photo ${i + 1} of ${photos.length}${p.title ? `: ${p.title}` : ''}${p.isMain ? ', main photo' : ''}${p.isPrivate ? ', private' : ''}`}
            >
              <img src={p.url} alt="" loading="lazy" style={{ objectPosition: `${p.focal_x}% ${p.focal_y}%` }} />
              {(p.isMain || p.isPrivate) && (
                <span className={styles.igTileIcons} aria-hidden="true">
                  {p.isMain && <Pin size={16} />}
                  {p.isPrivate && <EyeOff size={16} />}
                </span>
              )}
              {(p.title || p.credits) && (
                <span className={styles.igTileOverlay} aria-hidden="true">
                  {p.title && <strong>{p.title}</strong>}
                  {p.credits && <span>Photo: {p.credits}</span>}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {open !== null && photos[open] && (
        <Lightbox photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </>
  );
}

function Lightbox({
  photos,
  index,
  onIndex,
  onClose,
}: {
  photos: GridPhoto[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const photo = photos[index];
  const hasPrev = index > 0;
  const hasNext = index < photos.length - 1;

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const onKey = (e: KeyboardEvent<HTMLDialogElement>) => {
    if (e.key === 'ArrowLeft' && hasPrev) onIndex(index - 1);
    if (e.key === 'ArrowRight' && hasNext) onIndex(index + 1);
  };

  return (
    <dialog
      ref={ref}
      className={styles.igLightbox}
      aria-label={photo.title || `Photo ${index + 1} of ${photos.length}`}
      onClose={onClose}
      onKeyDown={onKey}
      // A click on the dimmed backdrop lands on the dialog itself.
      onClick={(e) => e.target === e.currentTarget && ref.current?.close()}
    >
      <div className={styles.igLightboxImage}>
        <img src={photo.url} alt={photo.title || photo.description || ''} />
        {hasPrev && (
          <button type="button" className={`${styles.igNav} ${styles.igPrev}`} onClick={() => onIndex(index - 1)} aria-label="Previous photo">
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
        )}
        {hasNext && (
          <button type="button" className={`${styles.igNav} ${styles.igNext}`} onClick={() => onIndex(index + 1)} aria-label="Next photo">
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className={styles.igLightboxCaption}>
        <div>
          {photo.title && <p className={styles.igCaptionTitle}>{photo.title}</p>}
          {photo.credits && <p className={styles.small}>Photo: {photo.credits}</p>}
          {photo.description && <p className={styles.small}>{photo.description}</p>}
          {photo.notes?.map((n) => (
            <p key={n} className={styles.small}>
              {n}
            </p>
          ))}
          <p className={styles.small}>
            {index + 1} of {photos.length}
            {photo.isPrivate ? ' · Private' : ''}
          </p>
        </div>
        <button type="button" className={styles.closeButton} onClick={() => ref.current?.close()} aria-label="Close" autoFocus>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
    </dialog>
  );
}
