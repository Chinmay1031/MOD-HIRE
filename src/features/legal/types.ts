/** Legal Center data (/api/legal/). */

export const LEGAL_SLUGS = [
  'terms',
  'privacy',
  'cookies',
  'copyright',
  'model-release',
  'nsfw',
  'contracts',
  'payments',
  'disputes',
] as const;

export type LegalSlug = (typeof LEGAL_SLUGS)[number];

export const isLegalSlug = (value: string): value is LegalSlug => (LEGAL_SLUGS as readonly string[]).includes(value);

export interface LegalDocumentSummary {
  slug: LegalSlug;
  title: string;
  summary: string;
  /** False until a version has been approved and has taken effect. */
  published: boolean;
  version: string | null;
  effective_at: string | null;
}

export interface LegalDocument {
  slug: LegalSlug;
  title: string;
  summary: string;
  version: string;
  status: 'draft' | 'approved';
  effective_at: string | null;
  updated_at: string;
  /** Markdown. */
  body: string;
  /** A staff-only preview of an unapproved draft. */
  preview: boolean;
}
