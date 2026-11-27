import type { Page } from '@/features/community/types';
import { request } from '@/features/registration/api';
import type { AccountSummary } from '@/features/registration/types';
import type {
  AgencyEvent,
  AgencyOptions,
  AgencyOverview,
  AgencyRole,
  AgencySummary,
  Assignment,
  AssignmentInput,
  AvailabilityBlock,
  BookingRequest,
  Casting,
  Company,
  Expense,
  FinanceOverview,
  Invoice,
  MemberBrief,
  MyAccount,
  Production,
  Shift,
  TalentApplication,
  TalentCard,
  TalentOffer,
  TaskInput,
  TeamInvite,
  TeamMember,
  TeamTask,
  Workspace,
} from './types';

const query = (params: Record<string, string | number | undefined>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') search.set(key, String(value));
  const text = search.toString();
  return text ? `?${text}` : '';
};

/** List/create/update/delete for one kind of agency record. */
function records<T extends { id: string }>(name: string) {
  const base = `/api/agency/${name}/`;
  return {
    list: (params: Record<string, string | number | undefined> = {}) => request<Page<T>>('GET', `${base}${query({ size: 48, ...params })}`),
    create: (input: Partial<T> & Record<string, unknown>) => request<T>('POST', base, input),
    update: (id: string, changes: Partial<T> & Record<string, unknown>) => request<T>('PATCH', `${base}${id}/`, changes),
    remove: (id: string) => request<void>('DELETE', `${base}${id}/`),
  };
}

/** Client for agency management (backend/agency). The server limits every call to the signed-in agency. */
export const agencyApi = {
  options: () => request<AgencyOptions>('GET', '/api/agency/options/'),
  overview: () => request<AgencyOverview>('GET', '/api/agency/overview/'),
  summary: (params: { from?: string; to?: string; group?: string }) =>
    request<AgencySummary>('GET', `/api/agency/summary/${query(params)}`),

  talent: (params: { group: string; q?: string; city?: string; scope?: string; page?: number; size?: number }) =>
    request<Page<TalentCard>>('GET', `/api/agency/talent/${query(params)}`),
  assignments: (params: { state: string; group?: string; page?: number }) =>
    request<Page<Assignment>>('GET', `/api/agency/assignments/${query(params)}`),
  offer: (input: AssignmentInput & { production_id?: string | null; event_id?: string | null }) => request<Assignment>('POST', '/api/agency/assignments/', input),
  updateAssignment: (id: string, changes: Partial<Pick<Assignment, 'status' | 'contract_status' | 'payment_status' | 'notes'>>) =>
    request<Assignment>('PATCH', `/api/agency/assignments/${id}/`, changes),

  team: () => request<{ company: Company; members: TeamMember[] }>('GET', '/api/agency/team/'),
  addMember: (input: Pick<TeamMember, 'name' | 'email' | 'role' | 'department'>) =>
    request<TeamMember>('POST', '/api/agency/team/', input),
  updateMember: (
    id: string,
    changes: Partial<Pick<TeamMember, 'name' | 'email' | 'role' | 'department' | 'is_active' | 'additional_roles' | 'granted_permissions'>>,
  ) => request<TeamMember>('PATCH', `/api/agency/team/${id}/`, changes),
  removeMember: (id: string) => request<void>('DELETE', `/api/agency/team/${id}/`),
  /** Email the member a link to set a password and sign in. */
  inviteMember: (id: string) => request<TeamMember>('POST', `/api/agency/team/${id}/invite/`),
  revokeMember: (id: string) => request<TeamMember>('POST', `/api/agency/team/${id}/revoke/`),
  people: () => request<MemberBrief[]>('GET', '/api/agency/people/'),

  shifts: () => request<Shift[]>('GET', '/api/agency/shifts/'),
  addShift: (input: Omit<Shift, 'id'>) => request<Shift>('POST', '/api/agency/shifts/', input),
  removeShift: (id: string) => request<void>('DELETE', `/api/agency/shifts/${id}/`),

  /** One task system; `scope=mine` is the To-Do list, `all` everything this role may see. */
  tasks: (params: { scope?: 'mine' | 'all'; status?: string; priority?: string; page?: number; size?: number } = {}) =>
    request<Page<TeamTask>>('GET', `/api/agency/tasks/${query({ scope: 'mine', ...params })}`),
  addTask: (input: TaskInput) => request<TeamTask>('POST', '/api/agency/tasks/', input),
  updateTask: (id: string, changes: TaskInput) => request<TeamTask>('PATCH', `/api/agency/tasks/${id}/`, changes),
  removeTask: (id: string) => request<void>('DELETE', `/api/agency/tasks/${id}/`),

  /** Who is signed in, as which role; and the "Log in as" preview. */
  workspace: () => request<Workspace>('GET', '/api/agency/workspace/'),
  preview: (role: AgencyRole | null) => request<Workspace>('POST', '/api/agency/workspace/preview/', { role }),
  dashboard: (cards: string[]) =>
    request<{ cards: Record<string, unknown> }>('GET', `/api/agency/dashboard/${query({ cards: cards.join(',') })}`),
  me: () => request<MyAccount>('GET', '/api/agency/me/'),
  changePassword: (current_password: string, new_password: string) =>
    request<void>('POST', '/api/agency/me/password/', { current_password, new_password }),
  joinInfo: (token: string) => request<TeamInvite>('GET', `/api/team/join/${query({ token })}`),
  join: (token: string, password: string) => request<AccountSummary>('POST', '/api/team/join/', { token, password }),

  bookingRequests: records<BookingRequest>('booking-requests'),
  decideRequest: (id: string, body: { decision: 'confirm' | 'reject'; talent_id?: string; fee_amount?: string | null }) =>
    request<BookingRequest>('POST', `/api/agency/booking-requests/${id}/decide/`, body),
  castings: records<Casting>('castings'),
  applications: records<TalentApplication>('applications'),
  decideApplication: (id: string, decision: 'review' | 'accept' | 'reject') =>
    request<TalentApplication & { invited: boolean }>('POST', `/api/agency/applications/${id}/decide/`, { decision }),
  events: records<AgencyEvent>('events'),
  productions: records<Production>('productions'),
  invoices: records<Invoice>('invoices'),
  expenses: records<Expense>('expenses'),
  finance: () => request<FinanceOverview>('GET', '/api/agency/finance/'),
  availability: (who?: 'talent' | 'members' | 'me') =>
    request<AvailabilityBlock[]>('GET', `/api/agency/availability/${query({ who })}`),
  addAvailability: (input: Pick<AvailabilityBlock, 'kind' | 'starts_at' | 'ends_at' | 'note'> & { talent_id?: string | null; member_id?: string | null }) =>
    request<AvailabilityBlock>('POST', '/api/agency/availability/', input),
  removeAvailability: (id: string) => request<void>('DELETE', `/api/agency/availability/${id}/`),

  /** The talent's side: offers to answer and bookings that haven't ended. */
  myBookings: () => request<{ offers: TalentOffer[]; booked: TalentOffer[] }>('GET', '/api/bookings/mine/'),
  respond: (id: string, accept: boolean) => request<TalentOffer>('POST', `/api/bookings/${id}/respond/`, { accept }),
};
