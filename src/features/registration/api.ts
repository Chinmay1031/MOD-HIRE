import type {
  AccountSummary,
  CodeChannel,
  FieldErrors,
  Invitation,
  MediaItem,
  MediaKind,
  OnboardingState,
  RegistrationOptions,
  VideoLink,
} from './types';

/**
 * Client for the Django registration API (backend/profiles, backend/accounts).
 * Session-cookie auth: the browser holds the session; nothing sensitive is
 * kept in JavaScript or browser storage. Writes carry the CSRF token.
 */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Field name → message, flattened from DRF's error body. */
    readonly fields: FieldErrors = {},
    /** Extra machine-readable data, e.g. `missing` from /complete/. */
    readonly data: Record<string, unknown> = {},
  ) {
    super(message);
  }

  /** The server could not be reached at all. */
  get offline() {
    return this.status === 0;
  }
}

const OFFLINE_MESSAGE =
  'We could not reach the HIRE.MOD server. Check your connection and try again.';

function readCookie(name: string) {
  return document.cookie
    .split('; ')
    .find((row) => row.startsWith(`${name}=`))
    ?.split('=')[1];
}

async function csrfToken(): Promise<string> {
  let token = readCookie('csrftoken');
  if (!token) {
    await fetch('/api/auth/csrf/', { credentials: 'same-origin' });
    token = readCookie('csrftoken');
  }
  return token ?? '';
}

/** DRF errors can be nested ({profile: {country: [...]}}); the form uses flat names. */
export function flattenErrors(body: unknown, into: FieldErrors = {}): FieldErrors {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return into;
  for (const [key, value] of Object.entries(body)) {
    if (key === 'detail' || key === 'missing') continue;
    if (Array.isArray(value)) {
      const first = value.find((v) => typeof v === 'string');
      if (first) into[key] = first;
    } else if (typeof value === 'string') {
      into[key] = value;
    } else {
      flattenErrors(value, into);
    }
  }
  return into;
}

async function toApiError(res: Response): Promise<ApiError> {
  const text = await res.text().catch(() => '');
  let body: Record<string, unknown> | null = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON: a proxy or crash page rather than an answer from the API.
  }
  // The dev proxy answers 500 with an empty body when the API isn't running;
  // gateways answer 502–504. Either way the API itself wasn't reached.
  if ((res.status >= 500 && text.trim() === '') || [502, 503, 504].includes(res.status)) {
    return new ApiError(OFFLINE_MESSAGE, 0);
  }
  if (body === null) {
    return new ApiError(`Something went wrong on our side (error ${res.status}). Please try again.`, res.status);
  }
  const fields = flattenErrors(body);
  const message =
    typeof body.detail === 'string'
      ? body.detail
      : Object.keys(fields).length > 0
        ? 'Please check the highlighted fields.'
        : `Something went wrong (error ${res.status}). Please try again.`;
  return new ApiError(message, res.status, fields, body);
}

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  let payload: BodyInit | undefined;
  if (method !== 'GET') headers['X-CSRFToken'] = await csrfToken().catch(() => '');
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(path, { method, headers, body: payload, credentials: 'same-origin' });
  } catch {
    throw new ApiError(OFFLINE_MESSAGE, 0);
  }
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  try {
    return (await res.json()) as T;
  } catch {
    // e.g. the dev server answering with index.html because the API is down.
    throw new ApiError(OFFLINE_MESSAGE, 0);
  }
}

/** Multipart upload with progress, which fetch() can't report. */
export function uploadWithProgress<T>(path: string, form: FormData, onProgress: (ratio: number) => void) {
  return csrfToken()
    .catch(() => '')
    .then(
      (token) =>
        new Promise<T>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open('POST', path);
          xhr.withCredentials = true;
          xhr.setRequestHeader('X-CSRFToken', token);
          xhr.setRequestHeader('Accept', 'application/json');
          xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
          xhr.onerror = () => reject(new ApiError(OFFLINE_MESSAGE, 0));
          xhr.onload = async () => {
            const res = new Response(xhr.responseText, { status: xhr.status });
            if (xhr.status >= 200 && xhr.status < 300) {
              try {
                resolve(JSON.parse(xhr.responseText) as T);
              } catch {
                reject(new ApiError(OFFLINE_MESSAGE, 0));
              }
            } else {
              reject(await toApiError(res));
            }
          };
          xhr.send(form);
        }),
    );
}

export const registrationApi = {
  options: () => request<RegistrationOptions>('GET', '/api/registration/options/'),
  me: () => request<OnboardingState>('GET', '/api/registration/me/'),
  createAccount: (payload: Record<string, unknown>) =>
    request<OnboardingState>('POST', '/api/registration/account/', payload),
  saveStep: (payload: Record<string, unknown>) =>
    request<OnboardingState>('PATCH', '/api/registration/step/', payload),
  complete: () => request<OnboardingState>('POST', '/api/registration/complete/'),

  uploadMedia: (kind: MediaKind, file: File, onProgress: (ratio: number) => void) => {
    const form = new FormData();
    form.append('kind', kind);
    form.append('image', file);
    return uploadWithProgress<MediaItem>('/api/registration/media/', form, onProgress);
  },
  updateMedia: (
    id: string,
    fields: Partial<
      Pick<
        MediaItem,
        | 'title'
        | 'description'
        | 'copyright_notice'
        | 'credits'
        | 'project_credits'
        | 'is_public'
        | 'is_main'
        | 'focal_x'
        | 'focal_y'
      >
    >,
  ) =>
    request<MediaItem>('PATCH', `/api/registration/media/${id}/`, fields),
  deleteMedia: (id: string) => request<void>('DELETE', `/api/registration/media/${id}/`),
  reorderMedia: (kind: MediaKind, ids: string[]) =>
    request<MediaItem[]>('POST', '/api/registration/media/order/', { kind, ids }),

  addVideo: (video: Pick<VideoLink, 'url' | 'title' | 'description' | 'credits'>) =>
    request<VideoLink>('POST', '/api/registration/videos/', video),
  deleteVideo: (id: string) => request<void>('DELETE', `/api/registration/videos/${id}/`),

  invite: (email: string, invited_role: Invitation['invited_role']) =>
    request<Invitation>('POST', '/api/agency/invitations/', { email, invited_role }),

  /** Sends a new code by SMS or email; for SMS, pass `phone` to set or correct the number first. */
  sendCode: (channel: CodeChannel, phone?: string) =>
    request<{ channel?: CodeChannel; sent_to?: string; resend_in?: number }>(
      'POST',
      '/api/auth/phone/send-code/',
      phone ? { channel, phone } : { channel },
    ),
  /** On success the server ends the session; the user signs in again. */
  verifyCode: (code: string) =>
    request<{ contact_verified: boolean; channel: CodeChannel | null }>('POST', '/api/auth/phone/verify/', { code }),

  login: (email: string, password: string) => request<AccountSummary>('POST', '/api/auth/login/', { email, password }),
  account: () => request<AccountSummary>('GET', '/api/auth/me/'),

  verifyEmail: (token: string) => request<{ email_verified: boolean }>('POST', '/api/auth/verify-email/', { token }),
  resendVerification: () => request<{ sent?: boolean }>('POST', '/api/auth/resend-verification/'),
  logout: () => request<void>('POST', '/api/auth/logout/'),
  /** Always the same answer, whether or not the address has an account. */
  requestPasswordReset: (email: string) => request<{ detail: string }>('POST', '/api/auth/password-reset/', { email }),
  /** Without a password: only checks that the link is still valid. */
  checkResetLink: (uid: string, token: string) =>
    request<{ valid: true; email: string }>('POST', '/api/auth/password-reset/confirm/', { uid, token }),
  resetPassword: (uid: string, token: string, password: string) =>
    request<{ reset: true }>('POST', '/api/auth/password-reset/confirm/', { uid, token, password }),
};
