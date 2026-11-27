/** Shared homepage data: /api/home/, /api/news/, /api/events/, /api/jobs/. */

export interface Choice {
  value: string;
  label: string;
}

export interface NewsCard {
  id: string;
  title: string;
  summary: string;
  category: string;
  category_label: string;
  cover_url: string | null;
  published_at: string;
}

export interface NewsDetail extends NewsCard {
  body: string;
  source_url: string;
}

/** A headline from an external publication (/api/news/live/): title and link only. */
export interface LiveHeadline {
  id: number;
  title: string;
  url: string;
  source: string;
  /** Publisher's image (https only), or empty. */
  image_url: string;
  /** Publisher's time; null when the feed doesn't say. */
  published_at: string | null;
}

export interface LiveNews {
  articles: LiveHeadline[];
  /** Our last successful sync — not when the articles were published. */
  refreshed_at: string | null;
  /** True when the last good sync is old: the strip shows saved headlines. */
  stale: boolean;
}

export interface EventCard {
  id: string;
  title: string;
  summary: string;
  category: string;
  category_label: string;
  image_url: string | null;
  starts_at: string;
  ends_at: string | null;
  is_online: boolean;
  venue: string;
  city: string;
  country: string;
}

export interface EventDetail extends EventCard {
  description: string;
  url: string;
}

export interface Budget {
  amount: string;
  currency: string;
  unit: 'total' | 'day' | 'hour';
}

export type JobStatus = 'draft' | 'open' | 'closed' | 'filled' | 'cancelled';

export interface JobCard {
  id: string;
  title: string;
  /** Empty when the client keeps their name private. */
  brand_name: string;
  category: string;
  category_label: string;
  job_type: string;
  job_type_label: string;
  city: string;
  country: string;
  is_remote: boolean;
  shoot_date: string | null;
  shoot_starts_at: string | null;
  deadline: string;
  budget: Budget | null;
  /** `urgent`: fixed, non-negotiable price; the shoot starts within 72 hours. */
  pricing: 'standard' | 'urgent';
  /** How many professionals will be hired. */
  positions: number;
  summary: string;
  /** Set by the server's ranking: closing within 72 h, or an active paid boost. */
  badge: 'closing_soon' | 'promoted' | null;
  published_at: string | null;
}

export interface JobDetail extends JobCard {
  description: string;
  requirements: string;
  shoot_ends_at: string | null;
  /** A Find & Hire request: only the invited professionals see it. */
  is_private: boolean;
  status: JobStatus;
  is_owner: boolean;
  is_open: boolean;
  is_urgent?: boolean;
  /** Poster only. */
  candidates?: { total: number; awaiting_you: number; hired: number; waitlisted: number };
  /** Everyone else: their own application, or why they can't apply (null: they can). */
  my_application?: import('@/features/hiring/types').Application | null;
  apply_blocked?: string | null;
  /** Author only: the budget as saved, even when hidden from the card. */
  budget_settings?: { amount: string | null; currency: string; unit: Budget['unit']; show: boolean };
}

/** What a poster sends when creating or editing a job. */
export interface JobInput {
  title: string;
  brand_name: string;
  category: string;
  job_type: string;
  description: string;
  city: string;
  country: string;
  is_remote: boolean;
  shoot_date: string | null;
  shoot_starts_at: string | null;
  shoot_ends_at: string | null;
  requirements: string;
  deadline: string;
  budget_amount: string | null;
  currency: string;
  budget_unit: string;
  show_budget: boolean;
  pricing: 'standard' | 'urgent';
  positions: number;
  status: JobStatus;
}

export interface Page<T> {
  count: number;
  page: number;
  has_next: boolean;
  results: T[];
}

export interface HomeData {
  news: NewsCard[];
  events: EventCard[];
  jobs: { count: number; results: JobCard[] };
  can_post_jobs: boolean;
}

export interface ContentOptions {
  news_categories: Choice[];
  event_categories: Choice[];
  job_categories: Choice[];
  job_types: Choice[];
  can_post_jobs: boolean;
}

/** HIRE WORK filters, as kept in the URL. */
export interface JobFilters {
  category: string;
  job_type: string;
  location: string;
  /** '' = normal (every open job). */
  deadline: '' | 'last_minute' | 'new';
  min_budget: string;
}
