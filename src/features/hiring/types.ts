/** Applications, negotiation and the client's hiring pages (backend/hiring). */

export type ApplicationStatus =
  | 'invited'
  | 'requested'
  | 'countered'
  | 'agreed'
  | 'waitlisted'
  | 'hired'
  | 'declined'
  | 'not_selected';

/** What the professional can do: accept / negotiate / decline. The poster: the rest. */
export type ApplicationAction = 'accept' | 'negotiate' | 'decline' | 'accept_price' | 'counter' | 'waitlist' | 'hire' | 'reject';

export interface ProfessionalBrief {
  id: string;
  name: string;
  role: string;
  role_label?: string;
  photo: string | null;
  city: string;
  country?: string;
  specializations: string[];
  availability_label: string;
  is_published: boolean;
}

export interface ApplicationEvent {
  actor: 'client' | 'professional';
  action: string;
  action_label: string;
  amount: string | null;
  /** Client counteroffer round (1 or 2); 0 for other steps. */
  round: number;
  note: string;
  status_after: ApplicationStatus;
  created_at: string;
}

export interface Application {
  id: string;
  job: {
    id: string;
    title: string;
    brand_name: string;
    currency: string;
    budget_unit: string;
    budget_unit_label: string;
    pricing: 'standard' | 'urgent';
    shoot_starts_at: string | null;
    shoot_date: string | null;
    city: string;
    country: string;
    status: string;
    positions: number;
    is_private: boolean;
  };
  professional: ProfessionalBrief;
  status: ApplicationStatus;
  status_label: string;
  /** Whose turn it is. */
  awaiting: 'professional' | 'client' | null;
  is_final_offer: boolean;
  initial_price: string | null;
  requested_price: string | null;
  current_price: string | null;
  agreed_price: string | null;
  client_counteroffers: number;
  max_counteroffers: number;
  actions: ApplicationAction[];
  booking_id: string | null;
  created_at: string;
  updated_at: string;
  events?: ApplicationEvent[];
}

export interface JobCandidates {
  job: {
    id: string;
    title: string;
    pricing: 'standard' | 'urgent';
    positions: number;
    currency: string;
    budget_amount: string | null;
    budget_unit: string;
    status: string;
    is_private: boolean;
  };
  results: Application[];
}

export type HireGroup = 'models' | 'creatives' | 'events';

export interface HireOptions {
  groups: {
    key: HireGroup;
    label: string;
    roles: { value: string; label: string }[];
    specializations: { value: string; label: string; role: string }[];
  }[];
  job_types: { value: string; label: string }[];
  currencies: { value: string; label: string }[];
  budget_units: { value: string; label: string }[];
}

export interface ProfessionalCard extends ProfessionalBrief {
  role_label: string;
  country: string;
}

export interface HireBooking {
  id: string;
  title: string;
  job_id: string | null;
  professional: ProfessionalBrief & { role_label: string };
  starts_at: string;
  ends_at: string;
  amount: string | null;
  currency: string;
  payment_status: 'unpaid' | 'invoiced' | 'paid';
  paid_at: string | null;
  state: 'completed' | 'running' | 'upcoming';
}

export interface WorkOverview {
  payments: {
    totals: { currency: string; paid: string; pending: string; paid_count: number; pending_count: number }[];
    history: HireBooking[];
  };
  stats: {
    completed_jobs: number;
    completed_bookings: number;
    professionals_hired: number;
    currency: string;
    months: { month: string; hires: number; spent: string }[];
  };
  archive: {
    professional: ProfessionalBrief & { role_label: string };
    collaborations: number;
    last_date: string;
    projects: string[];
  }[];
}
