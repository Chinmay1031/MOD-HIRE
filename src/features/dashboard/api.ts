import { request, uploadWithProgress } from '@/features/registration/api';
import type { MediaItem } from '@/features/registration/types';
import type { DashboardState, Publication, PublicProfile, Settings } from './types';

/** Client for /api/dashboard/ (the model's own data) and /api/public/ (published profiles). */
export const dashboardApi = {
  load: () => request<DashboardState>('GET', '/api/dashboard/'),

  /** Autosave. Refused with 409 when `version` is out of date (changed elsewhere). */
  saveDraft: (payload: Record<string, unknown>) =>
    request<{ version: number; saved_at: string; publication: Publication }>('PATCH', '/api/dashboard/draft/', payload),
  publish: () => request<DashboardState>('POST', '/api/dashboard/publish/'),
  discard: () => request<DashboardState>('POST', '/api/dashboard/discard/'),
  setVisible: (published: boolean) =>
    request<{ publication: Publication }>('POST', '/api/dashboard/visibility/', { published }),
  preview: (mode: 'draft' | 'published') =>
    request<{ profile: PublicProfile | null }>('GET', `/api/dashboard/preview/?mode=${mode}`),

  crop: (id: string, box: { x: number; y: number; width: number; height: number }) =>
    request<{ item: MediaItem; version: number }>('POST', `/api/dashboard/media/${id}/crop/`, box),
  /** Videographers: adds a video (MP4, MOV or WebM) to the portfolio or exclusive content. */
  uploadVideo: (kind: 'portfolio' | 'exclusive', file: File, onProgress: (ratio: number) => void) => {
    const form = new FormData();
    form.append('kind', kind);
    form.append('video', file);
    return uploadWithProgress<MediaItem>('/api/dashboard/videos/', form, onProgress);
  },

  replace: (id: string, file: File, onProgress: (ratio: number) => void) => {
    const form = new FormData();
    form.append('image', file);
    return uploadWithProgress<{ item: MediaItem; version: number }>(
      `/api/dashboard/media/${id}/replace/`,
      form,
      onProgress,
    );
  },

  updateSettings: (changes: Partial<Settings>) => request<Settings>('PATCH', '/api/dashboard/settings/', changes),
  requestEmailChange: (new_email: string, password: string) =>
    request<{ sent_to: string }>('POST', '/api/dashboard/account/email/', { new_email, password }),
  confirmEmailChange: (code: string) =>
    request<{ email: string }>('POST', '/api/dashboard/account/email/confirm/', { code }),
  changePassword: (current_password: string, new_password: string) =>
    request<void>('POST', '/api/dashboard/account/password/', { current_password, new_password }),
  requestDeletion: (password: string, reason: string) =>
    request<{ deletion_requested_at: string }>('POST', '/api/dashboard/deletion/', { password, reason }),
  cancelDeletion: () => request<{ deletion_requested_at: null }>('DELETE', '/api/dashboard/deletion/'),

  publicProfile: (id: string) => request<PublicProfile>('GET', `/api/public/profiles/${id}/`),
};

/** Downloaded by the browser directly (a file, not JSON for the app). */
export const EXPORT_URL = '/api/dashboard/export/';
