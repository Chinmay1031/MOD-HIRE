import { request } from '@/features/registration/api';
import type { LegalDocument, LegalDocumentSummary, LegalSlug } from './types';

export const legalApi = {
  documents: () => request<{ documents: LegalDocumentSummary[] }>('GET', '/api/legal/'),
  /** Approved text only; `draft` previews work for staff and 404 for everyone else. */
  document: (slug: LegalSlug, draft = false) =>
    request<LegalDocument>('GET', `/api/legal/${slug}/${draft ? '?preview=draft' : ''}`),
};
