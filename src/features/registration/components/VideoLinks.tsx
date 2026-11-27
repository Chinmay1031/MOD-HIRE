import { ExternalLink, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ApiError, registrationApi } from '../api';
import type { VideoLink } from '../types';
import { checkVideoUrl } from '../validation';
import styles from './Lists.module.css';

/**
 * Project videos as links (YouTube / Vimeo). Only the URL and text are stored;
 * nothing from those sites is embedded.
 */
export function VideoLinks({ videos, onChange }: { videos: VideoLink[]; onChange: (v: VideoLink[]) => void }) {
  const [form, setForm] = useState({ url: '', title: '', description: '', credits: '' });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function add(e: FormEvent) {
    e.preventDefault();
    const problem = checkVideoUrl(form.url);
    if (problem) return setError(problem);
    setSaving(true);
    setError(null);
    try {
      const video = await registrationApi.addVideo({ ...form, url: form.url.trim() });
      onChange([...videos, video]);
      setForm({ url: '', title: '', description: '', credits: '' });
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.url ?? err.message) : 'Could not add the video.');
    } finally {
      setSaving(false);
    }
  }

  async function remove(video: VideoLink) {
    const before = videos;
    onChange(videos.filter((v) => v.id !== video.id));
    try {
      await registrationApi.deleteVideo(video.id);
    } catch (err) {
      onChange(before);
      setError(err instanceof ApiError ? err.message : 'Could not remove the video.');
    }
  }

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  return (
    <section className={styles.block} aria-labelledby="videos-title">
      <h3 id="videos-title" className={styles.title}>
        Project videos
      </h3>
      {videos.length > 0 && (
        <ul className={styles.list}>
          {videos.map((v) => (
            <li key={v.id} className={styles.row}>
              <div className={styles.rowText}>
                <strong>{v.title || 'Untitled project'}</strong>
                <a href={v.url} target="_blank" rel="noopener noreferrer nofollow" className={styles.link}>
                  {v.platform === 'vimeo' ? 'Vimeo' : 'YouTube'} <ExternalLink size={12} aria-hidden="true" />
                </a>
                {v.credits && <span className={styles.muted}>{v.credits}</span>}
              </div>
              <button type="button" className={styles.iconButton} onClick={() => remove(v)} aria-label={`Remove ${v.title || 'video'}`}>
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form className={styles.form} onSubmit={add} noValidate>
        <label className={styles.wide}>
          <span>Video link</span>
          <input type="url" value={form.url} onChange={set('url')} placeholder="https://youtube.com/watch?v=…" required />
        </label>
        <label>
          <span>Title</span>
          <input value={form.title} onChange={set('title')} maxLength={150} />
        </label>
        <label>
          <span>Credits</span>
          <input value={form.credits} onChange={set('credits')} maxLength={300} placeholder="Client, director, crew…" />
        </label>
        <label className={styles.wide}>
          <span>Description</span>
          <input value={form.description} onChange={set('description')} maxLength={500} />
        </label>
        <button type="submit" className={styles.add} disabled={saving}>
          {saving ? 'Adding…' : 'Add video'}
        </button>
      </form>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
