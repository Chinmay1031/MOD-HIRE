import { ArrowLeft, ArrowRight, Crop, Eye, EyeOff, Film, ImagePlus, PenLine, Play, RefreshCw, Star, Trash2 } from 'lucide-react';
import { useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import { ApiError, registrationApi } from '@/features/registration/api';
import type { MediaItem, MediaKind } from '@/features/registration/types';
import { dashboardApi } from '../api';
import { useDashboard } from '../useDashboard';
import { CropDialog } from './CropDialog';
import { EmptyState } from './EmptyState';
import { checkImageFile, checkPortfolioVideo, checkVideoFile, MAX_PORTFOLIO_SECONDS, VIDEO_ACCEPT } from './files';
import styles from '../Dashboard.module.css';

const MAX_PHOTOS = 30;
// Server limit for videographers (dashboard/views.py MAX_VIDEOS).
const MAX_VIDEOS = 12;

interface Upload {
  key: string;
  name: string;
  preview: string;
  progress: number;
  error?: string;
}

type DetailKey = 'title' | 'description' | 'credits' | 'copyright_notice' | 'project_credits';
const DETAILS: { key: DetailKey; label: string; max: number }[] = [
  { key: 'title', label: 'Title', max: 150 },
  { key: 'description', label: 'Description', max: 300 },
  { key: 'credits', label: 'Photographer', max: 300 },
  { key: 'project_credits', label: 'Project / client credits', max: 300 },
  { key: 'copyright_notice', label: 'Copyright', max: 200 },
];

/**
 * Portfolio photos: drag-and-drop upload with progress, details, main image,
 * public/private, crop, replace, delete and reorder (drag, buttons or
 * Alt + arrow keys). Everything changes the draft only. With `video`
 * (videographers) it takes videos instead, shown by their poster frame;
 * crop and replace don't apply to them.
 */
export function PortfolioManager({
  kind = 'portfolio',
  noun = 'portfolio photos',
  emptyTitle = 'No portfolio photos yet',
  emptyText = 'Three or more strong images make a good start. Drop them above or choose them from your device.',
  video = false,
}: {
  kind?: MediaKind;
  video?: boolean;
  noun?: string;
  emptyTitle?: string;
  emptyText?: string;
} = {}) {
  const { state, mediaChanged, setMediaLocal } = useDashboard();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [cropping, setCropping] = useState<MediaItem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const replaceInput = useRef<HTMLInputElement>(null);

  const max = video ? MAX_VIDEOS : MAX_PHOTOS;
  const unit = video ? 'Video' : 'Photo';
  const all = state?.draft.media ?? [];
  const photos = all.filter((m) => m.kind === kind).sort((a, b) => a.position - b.position);
  const others = all.filter((m) => m.kind !== kind);

  const setPhotos = (next: MediaItem[]) => setMediaLocal([...others, ...next]);

  async function addFiles(files: FileList | File[]) {
    setMessage(null);
    const room = max - photos.length - uploads.length;
    const list = Array.from(files);
    if (list.length > room) setMessage(`You can have up to ${max} ${noun}; ${Math.max(room, 0)} more fit.`);
    const accepted = list.slice(0, Math.max(room, 0));
    await Promise.all(
      accepted.map(async (file) => {
        const key = `${file.name}-${file.size}-${Math.random()}`;
        const problem = !video
          ? checkImageFile(file)
          : kind === 'portfolio'
            ? await checkPortfolioVideo(file)
            : checkVideoFile(file);
        const preview = URL.createObjectURL(file);
        setUploads((u) => [...u, { key, name: file.name, preview, progress: 0, error: problem ?? undefined }]);
        if (problem) return;
        try {
          const onProgress = (p: number) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, progress: p } : x)));
          if (video) await dashboardApi.uploadVideo(kind === 'exclusive' ? 'exclusive' : 'portfolio', file, onProgress);
          else await registrationApi.uploadMedia(kind, file, onProgress);
          setUploads((u) => u.filter((x) => x.key !== key));
          URL.revokeObjectURL(preview);
        } catch (err) {
          const text = err instanceof ApiError ? (err.fields.image ?? err.fields.video ?? err.message) : 'Upload failed.';
          setUploads((u) => u.map((x) => (x.key === key ? { ...x, error: text } : x)));
        }
      }),
    );
    await mediaChanged();
  }

  async function update(item: MediaItem, fields: Partial<MediaItem>) {
    // Shown at once; the server confirms (and clears other "main" images).
    const next = photos.map((p) =>
      p.id === item.id ? { ...p, ...fields } : fields.is_main ? { ...p, is_main: false } : p,
    );
    setPhotos(next);
    try {
      await registrationApi.updateMedia(item.id, fields);
      await mediaChanged();
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Could not save this change.');
      await mediaChanged();
    }
  }

  async function remove(item: MediaItem) {
    setConfirmDelete(null);
    setPhotos(photos.filter((p) => p.id !== item.id));
    try {
      await registrationApi.deleteMedia(item.id);
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Could not delete the photo.');
    }
    await mediaChanged();
  }

  async function reorder(next: MediaItem[]) {
    setPhotos(next.map((p, i) => ({ ...p, position: i })));
    try {
      await registrationApi.reorderMedia(kind, next.map((p) => p.id));
    } catch (err) {
      setMessage(err instanceof ApiError ? err.message : 'Could not save the new order.');
    }
    await mediaChanged();
  }

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= photos.length) return;
    const next = [...photos];
    [next[index], next[target]] = [next[target], next[index]];
    void reorder(next);
  };

  const onCardKey = (index: number) => (e: KeyboardEvent) => {
    if (!e.altKey) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(index, -1);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(index, 1);
    }
  };

  const onDropCard = (targetId: string) => (e: DragEvent) => {
    e.preventDefault();
    if (!dragId || dragId === targetId) return;
    const next = photos.filter((p) => p.id !== dragId);
    const at = next.findIndex((p) => p.id === targetId);
    next.splice(at, 0, photos.find((p) => p.id === dragId)!);
    setDragId(null);
    void reorder(next);
  };

  async function replace(file: File) {
    const id = replacing;
    setReplacing(null);
    if (!id) return;
    const problem = checkImageFile(file);
    if (problem) return setMessage(problem);
    try {
      await dashboardApi.replace(id, file, () => undefined);
      await mediaChanged();
    } catch (err) {
      setMessage(err instanceof ApiError ? (err.fields.image ?? err.message) : 'Could not replace the photo.');
    }
  }

  return (
    <div className={styles.portfolio}>
      <div
        className={`${styles.dropzone} ${dragOver ? styles.dropzoneActive : ''}`}
        onDragOver={(e) => {
          if (dragId) return;
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          if (dragId) return;
          e.preventDefault();
          setDragOver(false);
          void addFiles(e.dataTransfer.files);
        }}
      >
        {video ? <Film size={24} aria-hidden="true" /> : <ImagePlus size={24} aria-hidden="true" />}
        <p>
          <strong>Drop {video ? 'videos' : 'photos'} here</strong> or{' '}
          <button type="button" className={styles.textButton} onClick={() => inputRef.current?.click()}>
            choose from your device
          </button>
        </p>
        <p className={styles.small}>
          {video
            ? `MP4, MOV or WebM, up to ${kind === 'portfolio' ? `${MAX_PORTFOLIO_SECONDS} seconds and ` : ''}200 MB each. Location and other metadata are removed automatically.`
            : 'JPG, PNG or WebP, up to 10 MB each. Photos are resized and stripped of location data automatically.'}{' '}
          {photos.length}/{max}
        </p>
        <input
          ref={inputRef}
          type="file"
          accept={video ? VIDEO_ACCEPT : 'image/jpeg,image/png,image/webp'}
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) void addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>

      {message && (
        <p className={styles.errorText} role="alert">
          {message}
        </p>
      )}

      <p className={styles.small}>
        Drag {video ? 'videos' : 'photos'} to reorder, or focus one and press Alt + arrow keys. The main{' '}
        {video ? 'video' : 'photo'} is shown first.
      </p>

      <ul className={styles.photoGrid}>
        {photos.map((item, index) => (
          <li
            key={item.id}
            className={`${styles.photo} ${dragId === item.id ? styles.dragging : ''} ${!item.is_public ? styles.private : ''}`}
            draggable
            onDragStart={() => setDragId(item.id)}
            onDragEnd={() => setDragId(null)}
            onDragOver={(e) => dragId && e.preventDefault()}
            onDrop={onDropCard(item.id)}
          >
            <div
              className={styles.photoImage}
              tabIndex={0}
              onKeyDown={onCardKey(index)}
              aria-label={`${unit} ${index + 1} of ${photos.length}${item.title ? `: ${item.title}` : ''}${item.is_main ? ', main photo' : ''}${item.is_public ? '' : ', private'}. Alt and arrow keys move it.`}
            >
              <img src={item.url} alt="" style={{ objectPosition: `${item.focal_x}% ${item.focal_y}%` }} draggable={false} />
              {item.video_url && <Play className={styles.videoBadge} size={28} aria-hidden="true" />}
              <div className={styles.badges}>
                {item.is_main && <span className={styles.badge}>Main</span>}
                {!item.is_public && <span className={styles.badge}>Private</span>}
              </div>
            </div>

            <div className={styles.photoActions}>
              <button
                type="button"
                className={styles.iconOnly}
                onClick={() => update(item, { is_main: true })}
                aria-pressed={item.is_main}
                title={`Make this the main ${unit.toLowerCase()}`}
                aria-label={`Make this the main ${unit.toLowerCase()}`}
              >
                <Star size={16} aria-hidden="true" fill={item.is_main ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                className={styles.iconOnly}
                onClick={() => update(item, { is_public: !item.is_public })}
                aria-pressed={!item.is_public}
                title={item.is_public ? 'Public — click to make private' : 'Private — click to make public'}
                aria-label={item.is_public ? 'Make private' : 'Make public'}
              >
                {item.is_public ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
              </button>
              <button type="button" className={styles.iconOnly} onClick={() => setEditing(editing === item.id ? null : item.id)} title="Edit details" aria-label="Edit title and credits" aria-expanded={editing === item.id}>
                <PenLine size={16} aria-hidden="true" />
              </button>
              {!item.video_url && (
                <>
                  <button type="button" className={styles.iconOnly} onClick={() => setCropping(item)} title="Crop" aria-label="Crop">
                    <Crop size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={styles.iconOnly}
                    onClick={() => {
                      setReplacing(item.id);
                      replaceInput.current?.click();
                    }}
                    title="Replace"
                    aria-label="Replace photo"
                  >
                    <RefreshCw size={16} aria-hidden="true" />
                  </button>
                </>
              )}
              <button type="button" className={styles.iconOnly} onClick={() => move(index, -1)} disabled={index === 0} aria-label="Move earlier" title="Move earlier">
                <ArrowLeft size={16} aria-hidden="true" />
              </button>
              <button type="button" className={styles.iconOnly} onClick={() => move(index, 1)} disabled={index === photos.length - 1} aria-label="Move later" title="Move later">
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <button type="button" className={styles.iconOnly} onClick={() => setConfirmDelete(item.id)} aria-label={`Delete ${unit.toLowerCase()}`} title="Delete">
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </div>

            {confirmDelete === item.id && (
              <div className={styles.inlineConfirm} role="alertdialog" aria-label={`Delete this ${unit.toLowerCase()}?`}>
                <span>Delete from your draft?</span>
                <button type="button" className={styles.dangerButton} onClick={() => remove(item)} autoFocus>
                  Delete
                </button>
                <button type="button" className={styles.ghostButton} onClick={() => setConfirmDelete(null)}>
                  Keep
                </button>
              </div>
            )}

            {editing === item.id && <PhotoDetails item={item} onSave={(fields) => update(item, fields)} />}
          </li>
        ))}

        {uploads.map((u) => (
          <li key={u.key} className={styles.photo}>
            <div className={styles.photoImage}>
              {video ? <video src={u.preview} muted playsInline preload="metadata" /> : <img src={u.preview} alt="" />}
              {!u.error && (
                <div className={styles.progressOverlay}>
                  <progress value={u.progress} max={1} aria-label={`Uploading ${u.name}`} />
                  {video && u.progress >= 1 && <span className={styles.small}>Processing…</span>}
                </div>
              )}
            </div>
            {u.error && (
              <p className={styles.errorText} role="alert">
                {u.error}{' '}
                <button type="button" className={styles.textButton} onClick={() => setUploads((x) => x.filter((y) => y.key !== u.key))}>
                  Dismiss
                </button>
              </p>
            )}
          </li>
        ))}
      </ul>

      {photos.length === 0 && uploads.length === 0 && (
        <EmptyState title={emptyTitle}>{emptyText}</EmptyState>
      )}

      <input
        ref={replaceInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void replace(file);
        }}
      />

      {cropping && (
        <CropDialog
          item={cropping}
          onClose={() => setCropping(null)}
          onCropped={() => {
            setCropping(null);
            void mediaChanged();
          }}
        />
      )}
    </div>
  );
}

function PhotoDetails({ item, onSave }: { item: MediaItem; onSave: (fields: Partial<MediaItem>) => void }) {
  const [draft, setDraft] = useState(() => Object.fromEntries(DETAILS.map((d) => [d.key, item[d.key] ?? ''])));
  return (
    <div className={styles.photoDetails}>
      {DETAILS.map((d) => (
        <label key={d.key} className={styles.detailField}>
          <span>{d.label}</span>
          <input
            value={draft[d.key]}
            maxLength={d.max}
            onChange={(e) => setDraft((v) => ({ ...v, [d.key]: e.target.value }))}
            // Saved when you leave the field.
            onBlur={() => {
              if (draft[d.key] !== (item[d.key] ?? '')) onSave({ [d.key]: draft[d.key].trim() });
            }}
          />
        </label>
      ))}
    </div>
  );
}
