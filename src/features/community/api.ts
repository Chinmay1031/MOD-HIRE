import { request } from '@/features/registration/api';
import type {
  ContentOptions,
  LiveNews,
  EventCard,
  EventDetail,
  HomeData,
  JobCard,
  JobDetail,
  JobInput,
  NewsCard,
  NewsDetail,
  Page,
} from './types';

const query = (params: Record<string, string | number | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : '';
};

/** Client for the shared homepage API (backend/community). */
export const communityApi = {
  home: () => request<HomeData>('GET', '/api/home/'),
  options: () => request<ContentOptions>('GET', '/api/community/options/'),

  /** Our own cached copy of external headlines; the browser revalidates it with ETag. */
  liveNews: () => request<LiveNews>('GET', '/api/news/live/'),
  news: (page = 1) => request<Page<NewsCard>>('GET', `/api/news/${query({ page })}`),
  article: (id: string) => request<NewsDetail>('GET', `/api/news/${id}/`),

  events: (when: 'upcoming' | 'past', page = 1) =>
    request<Page<EventCard>>('GET', `/api/events/${query({ when: when === 'past' ? 'past' : undefined, page })}`),
  /** Upcoming events overlapping [from, to) — the browser's own local range. */
  eventCalendar: (from: Date, to: Date) =>
    request<{ results: EventCard[] }>('GET', `/api/events/calendar/${query({ from: from.toISOString(), to: to.toISOString() })}`),
  event: (id: string) => request<EventDetail>('GET', `/api/events/${id}/`),

  jobs: (filters: Record<string, string>, page = 1, size?: number) =>
    request<Page<JobCard>>('GET', `/api/jobs/${query({ ...filters, page, size })}`),
  myJobs: (page = 1) => request<Page<JobDetail>>('GET', `/api/jobs/mine/${query({ page })}`),
  job: (id: string) => request<JobDetail>('GET', `/api/jobs/${id}/`),
  createJob: (input: JobInput) => request<JobDetail>('POST', '/api/jobs/', input),
  updateJob: (id: string, changes: Partial<JobInput>) => request<JobDetail>('PATCH', `/api/jobs/${id}/`, changes),
};
