import type { Page } from '@/features/community/types';
import { request } from '@/features/registration/api';
import type { Application, ApplicationAction, HireGroup, HireOptions, JobCandidates, ProfessionalCard, WorkOverview } from './types';

const query = (params: Record<string, string | number | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : '';
};

interface Step {
  price?: string;
  note?: string;
}

/** Client for applications, negotiation and hiring (backend/hiring). The server enforces every rule. */
export const hiringApi = {
  apply: (jobId: string, action: 'accept' | 'negotiate', step: Step = {}) =>
    request<Application>('POST', `/api/jobs/${jobId}/apply/`, { action, ...step }),
  candidates: (jobId: string) => request<JobCandidates>('GET', `/api/jobs/${jobId}/applications/`),
  mine: (open = false) => request<Application[]>('GET', `/api/applications/mine/${query({ open: open ? 1 : undefined })}`),
  application: (id: string) => request<Application>('GET', `/api/applications/${id}/`),
  respond: (id: string, action: ApplicationAction, step: Step = {}) =>
    request<Application>('POST', `/api/applications/${id}/respond/`, { action, ...step }),
  decide: (id: string, action: ApplicationAction, step: Step = {}) =>
    request<Application>('POST', `/api/applications/${id}/decide/`, { action, ...step }),

  options: () => request<HireOptions>('GET', '/api/hire/options/'),
  professionals: (params: { group: HireGroup; specialization?: string; role?: string; q?: string; city?: string; page?: number }) =>
    request<Page<ProfessionalCard>>('GET', `/api/hire/professionals/${query({ size: 24, ...params })}`),
  sendRequest: (body: Record<string, unknown>) => request<{ job_id: string; invited: number }>('POST', '/api/hire/requests/', body),
  overview: () => request<WorkOverview>('GET', '/api/hire/overview/'),
  recordPayment: (bookingId: string, paid: boolean) =>
    request<{ id: string; payment_status: string; paid_at: string | null }>('POST', `/api/hire/bookings/${bookingId}/payment/`, { paid }),
};
