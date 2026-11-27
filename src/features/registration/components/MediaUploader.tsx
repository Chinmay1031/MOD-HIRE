import { ArrowLeft, ArrowRight, Film, ImagePlus, Play, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { dashboardApi } from '@/features/dashboard/api';
import { checkPortfolioVideo, MAX_PORTFOLIO_SECONDS, VIDEO_ACCEPT } from '@/features/dashboard/components/files';
import { ApiError, registrationApi } from '../api';
import type { MediaSlot } from '../flows';
import type { MediaItem } from '../types';
import styles from './MediaUploader.module.css';

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_GALLERY = 30;
// Videographers' portfolio videos (server: dashboard/views.py MAX_VIDEOS).
const MAX_VIDEOS = 12;

interface Pending {
  key: string;
  name: string;
  preview: string;
  progress: number;
  error?: string;
}

interface Props {
  slot: MediaSlot;
  items: MediaItem[];
  onChange: (items: MediaItem[]) => void;
}

/**
 * Uploads straight to the API as soon as files are chosen, with progress and
 * previews. Gallery slots can be reordered by dragging or with the arrow
 * buttons; credit fields save when they lose focus. Video slots take short
 * clips instead, shown by their poster frame.
 */
export function MediaUploader({ slot, items, onChange }: Props) {
  const video = !!slot.video;
  const max = video ? MAX_VIDEOS : MAX_GALLERY;
  const unit = video ? 'video' : 'image';
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  // Free any preview URLs still held when the step is left.
  useEffect(() => () => pendingRef.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  const dropPending = (key: string) =>
    setPending((list) => {
      const gone = list.find((x) => x.key === key);
      if (gone) URL.revokeObjectURL(gone.preview);
      return list.filter((x) => x.key !== key);
    });

  // Single-image slots accept one file (it replaces the current one).
  const room = slot.multiple ? max - items.length : 1;
  const showDropZone = slot.multiple ? room > 0 : items.length === 0;

  async function addFiles(fileList: FileList | File[]) {
    setMessage(null);
    const files = Array.from(fileList);
    const accepted: File[] = [];
    for (const file of files) {
      if (video) {
        const problem = await checkPortfolioVideo(file);
        if (problem) setMessage(problem);
        else accepted.push(file);
      } else if (!ACCEPTED.includes(file.type)) setMessage(`${file.name}: use a JPG, PNG or WebP image.`);
      else if (file.size > MAX_BYTES) setMessage(`${file.name}: images must be 10 MB or smaller.`);
      else accepted.push(file);
    }
    const batch = accepted.slice(0, Math.max(room, 0));
    if (accepted.length > batch.length) setMessage(`You can add up to ${max} ${unit}s here.`);

    await Promise.all(batch.map(upload));
  }

  async function upload(file: File) {
    const key = `${file.name}-${crypto.randomUUID()}`;
    const entry: Pending = { key, name: file.name, preview: URL.createObjectURL(file), progress: 0 };
    setPending((p) => [...p, entry]);
    try {
      const onProgress = (ratio: number) =>
        setPending((p) => p.map((x) => (x.key === key ? { ...x, progress: ratio } : x)));
      const item = video
        ? await dashboardApi.uploadVideo('portfolio', file, onProgress)
        : await registrationApi.uploadMedia(slot.kind, file, onProgress);
      onChange(slot.multiple ? [...itemsRef.current, item] : [item]);
      dropPending(key);
    } catch (err) {
      const text = err instanceof ApiError ? (err.fields.image ?? err.fields.video ?? err.message) : 'Upload failed.';
      setPending((p) => p.map((x) => (x.key === key ? { ...x, error: text } : x)));
    }
  }

  async function remove(item: MediaItem) {
    const before = items;
    onChange(items.filter((i) => i.id !== item.id));
    try {
      await registrationApi.deleteMedia(item.id);
    } catch (err) {
      onChange(before);
      setMessage(err instanceof ApiError ? err.message : `Could not remove the ${unit}.`);
    }
  }

  async function move(from: number, to: number) {
    if (to < 0 || to >= items.length || from === to) return;
    const before = items;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
    try {
      await registrationApi.reorderMedia(slot.kind, next.map((i) => i.id));
    } catch (err) {
      onChange(before);
      setMessage(err instanceof ApiError ? err.message : 'Could not save the new order.');
    }
  }

  async function saveMeta(item: MediaItem, field: 'description' | 'copyright_notice' | 'credits', value: string) {
    if (item[field] === value) return;
    onChange(items.map((i) => (i.id === item.id ? { ...i, [field]: value } : i)));
    try {
      await registrationApi.updateMedia(item.id, { [field]: value });
    } catch (err) {
      setMessage(err instanceof ApiError ? (err.fields[field] ?? err.message) : 'Could not save.');
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files);
  };

  return (
    <section className={styles.slot} aria-labelledby={`slot-${slot.kind}`}>
      <div className={styles.head}>
        <h3 id={`slot-${slot.kind}`} className={styles.title}>
          {slot.label}
        </h3>
        <p className={styles.help}>
          {video
            ? `${slot.help} MP4, MOV or WebM, up to ${MAX_PORTFOLIO_SECONDS} seconds and 200 MB each, up to ${MAX_VIDEOS} videos.`
            : `${slot.help} JPG, PNG or WebP, up to 10 MB${slot.multiple ? `, up to ${MAX_GALLERY} images` : ''}.`}
        </p>
      </div>

      {(items.length > 0 || pending.length > 0) && (
        <ol className={slot.multiple ? styles.grid : styles.single}>
          {items.map((item, index) => (
            <li
              key={item.id}
              className={styles.item}
              draggable={slot.multiple}
              data-dragging={dragIndex === index || undefined}
              onDragStart={(e) => {
                setDragIndex(index);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => setDragIndex(null)}
              onDragOver={(e) => slot.multiple && dragIndex !== null && e.preventDefault()}
              onDrop={(e) => {
                if (dragIndex === null) return;
                e.preventDefault();
                e.stopPropagation();
                void move(dragIndex, index);
                setDragIndex(null);
              }}
            >
              <div className={styles.thumb}>
                <img src={item.url} alt={item.description || `${slot.label} ${index + 1}`} loading="lazy" />
                {video && <Play className={styles.play} size={26} aria-hidden="true" />}
                <div className={styles.actions}>
                  {slot.multiple && (
                    <>
                      <button
                        type="button"
                        onClick={() => move(index, index - 1)}
                        disabled={index === 0}
                        aria-label={`Move ${unit} ${index + 1} earlier`}
                      >
                        <ArrowLeft size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => move(index, index + 1)}
                        disabled={index === items.length - 1}
                        aria-label={`Move ${unit} ${index + 1} later`}
                      >
                        <ArrowRight size={16} aria-hidden="true" />
                      </button>
                    </>
                  )}
                  <button type="button" onClick={() => remove(item)} aria-label={`Remove ${unit} ${index + 1}`}>
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
              {slot.withCredits && (
                <div className={styles.meta}>
                  <MetaInput label="Description" value={item.description} max={300} onSave={(v) => saveMeta(item, 'description', v)} />
                  <MetaInput label="© Copyright" value={item.copyright_notice} max={200} onSave={(v) => saveMeta(item, 'copyright_notice', v)} />
                  <MetaInput label="Credits" value={item.credits} max={300} onSave={(v) => saveMeta(item, 'credits', v)} />
                </div>
              )}
            </li>
          ))}
          {pending.map((p) => (
            <li key={p.key} className={styles.item} aria-live="polite">
              <div className={styles.thumb} data-pending>
                {video ? <video src={p.preview} muted playsInline preload="metadata" /> : <img src={p.preview} alt="" />}
                {p.error ? (
                  <div className={styles.failed}>
                    <span>{p.error}</span>
                    <button type="button" onClick={() => dropPending(p.key)}>
                      Dismiss
                    </button>
                  </div>
                ) : (
                  <div
                    className={styles.progress}
                    role="progressbar"
                    aria-label={`Uploading ${p.name}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(p.progress * 100)}
                  >
                    <span style={{ width: `${Math.round(p.progress * 100)}%` }} />
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {showDropZone && (
        <div
          className={styles.drop}
          data-over={dragOver || undefined}
          onDragOver={(e) => {
            if (dragIndex !== null) return;
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
        >
          {video ? <Film size={22} aria-hidden="true" /> : <ImagePlus size={22} aria-hidden="true" />}
          <span>
            Drag {slot.multiple ? `${unit}s` : `an ${unit}`} here or{' '}
            <button type="button" className={styles.browse} onClick={() => inputRef.current?.click()}>
              choose {slot.multiple ? 'files' : 'a file'}
            </button>
          </span>
        </div>
      )}
      {!slot.multiple && items.length > 0 && (
        <button type="button" className={styles.replace} onClick={() => inputRef.current?.click()}>
          Replace image
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept={video ? VIDEO_ACCEPT : ACCEPTED.join(',')}
        multiple={slot.multiple}
        hidden
        onChange={(e) => {
          if (e.target.files) void addFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {message && (
        <p className={styles.message} role="alert">
          {message}
        </p>
      )}
    </section>
  );
}

function MetaInput({ label, value, max, onSave }: { label: string; value: string; max: number; onSave: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  return (
    <label className={styles.metaField}>
      <span>{label}</span>
      <input value={draft} maxLength={max} onChange={(e) => setDraft(e.target.value)} onBlur={() => onSave(draft.trim())} />
    </label>
  );
}
