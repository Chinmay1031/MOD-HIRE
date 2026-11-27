/** Agency management data: /api/agency/… and /api/bookings/… (backend/agency). */
import type { Choice } from '@/features/community/types';

/** The eight roles inside an agency (backend: agency.models.AgencyRole). */
export type AgencyRole =
  | 'company_owner'
  | 'agency_administrator'
  | 'booking_manager'
  | 'talent_manager'
  | 'event_manager'
  | 'ph_vm_coordinator'
  | 'financial_manager'
  | 'team_member';

/** Permission names (backend: agency/permissions.py). */
export type Permission =
  | 'agency.overview'
  | 'agency.settings'
  | 'finance.view'
  | 'finance.manage'
  | 'team.view'
  | 'team.manage'
  | 'team.access'
  | 'bookings.view'
  | 'bookings.manage'
  | 'talent.view'
  | 'talent.manage'
  | 'castings.view'
  | 'castings.manage'
  | 'events.view'
  | 'events.manage'
  | 'productions.view'
  | 'productions.manage'
  | 'tasks.view_all'
  | 'tasks.assign'
  | 'jobs.post'
  | 'roles.preview';

/** GET /api/agency/workspace/ — who is signed in here, and as which role. */
export interface Workspace {
  agency: { id: string; name: string };
  /** The agency account itself (the company owner), not a team sign-in. */
  is_owner_account: boolean;
  member: { id: string; name: string } | null;
  roles: { value: AgencyRole; label: string }[];
  /** The role the workspace is shown as (the previewed one, if any). */
  active_role: AgencyRole;
  active_roles: { value: AgencyRole; label: string }[];
  preview_role: AgencyRole | null;
  can_preview: boolean;
  preview_roles: { value: AgencyRole; label: string }[];
  permissions: Permission[];
}

export type TalentGroup = 'models' | 'creatives';
export type TalentRole = 'model' | 'photographer' | 'videomaker';

export interface TalentBrief {
  id: string;
  name: string;
  role: TalentRole;
  /** Only when the profile is published. */
  photo: string | null;
}

export interface WorkingPreview {
  count: number;
  /** The first few, for the dashboard card. */
  people: (TalentBrief & { assignment: string })[];
}

export interface AgencyOverview {
  roster: { models: number; creatives: number };
  working_models: WorkingPreview;
  working_creatives: WorkingPreview;
  team: { on_duty: number; people: { id: string; name: string }[] };
  /** Null until a payment system is connected. */
  balance: null;
}

export type AssignmentState = 'working' | 'upcoming' | 'completed' | 'offered' | 'declined' | 'cancelled';

export interface Assignment {
  id: string;
  talent: TalentBrief;
  title: string;
  client_name: string;
  city: string;
  country: string;
  starts_at: string;
  ends_at: string;
  fee_amount: string | null;
  currency: string;
  status: 'offered' | 'accepted' | 'declined' | 'cancelled';
  state: AssignmentState;
  contract_status: string;
  payment_status: string;
  notes: string;
  created_at: string;
  responded_at: string | null;
}

export interface AssignmentInput {
  talent_id: string;
  title: string;
  client_name: string;
  city: string;
  country: string;
  starts_at: string;
  ends_at: string;
  fee_amount: string | null;
  currency: string;
  notes: string;
}

export interface TalentCard extends TalentBrief {
  role_label: string;
  city: string;
  country: string;
  specializations: string[];
  availability: string;
  availability_label: string;
  is_published: boolean;
  on_roster: boolean;
  current_assignment: { id: string; title: string; ends_at: string } | null;
}

export interface AgencySummary {
  range: { from: string; to: string };
  roster: { role: TalentRole; label: string; active: number; inactive: number }[];
  assignments: { working: number; upcoming: number; completed: number; open_offers: number };
  fees: { currency: string; paid: string; outstanding: string }[];
  monthly: { month: string; completed: number }[];
  current: Assignment[];
  recent: Assignment[];
  payments: Assignment[];
  team: { size: number; active: number; on_duty: number };
  balance: null;
}

export interface AgencyOptions {
  team_roles: Choice[];
  grantable_permissions: Permission[];
  contract_statuses: Choice[];
  payment_statuses: Choice[];
  currencies: Choice[];
  task_priorities: Choice[];
  task_statuses: Choice[];
  request_statuses: Choice[];
  request_groups: Choice[];
  casting_statuses: Choice[];
  application_statuses: Choice[];
  application_roles: Choice[];
  event_statuses: Choice[];
  production_kinds: Choice[];
  production_statuses: Choice[];
  availability_kinds: Choice[];
  invoice_directions: Choice[];
  invoice_statuses: Choice[];
  expense_categories: Choice[];
}

export interface RoleChoice {
  value: AgencyRole;
  label: string;
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: AgencyRole;
  role_label: string;
  additional_roles: AgencyRole[];
  roles: RoleChoice[];
  granted_permissions: Permission[];
  department: string;
  is_active: boolean;
  on_duty: boolean;
  /** Has their own sign-in. */
  has_login: boolean;
  /** Invited, but hasn't set a password yet. */
  login_pending: boolean;
  invited_at: string | null;
  open_tasks: number;
  created_at: string;
}

/** Who work can be assigned to (GET /api/agency/people/). */
export interface MemberBrief {
  id: string;
  name: string;
  role: AgencyRole;
  roles: RoleChoice[];
  department: string;
}

export interface Company {
  name: string;
  type: string;
  city: string;
  country: string;
  website: string;
  verification_status: string;
}

export interface Shift {
  id: string;
  member_id: string;
  starts_at: string;
  ends_at: string;
  note: string;
}

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in_progress' | 'completed';

export interface TeamTask {
  id: string;
  title: string;
  description: string;
  member_id: string | null;
  member_name: string;
  assigned_role: AgencyRole | '';
  assigned_role_label: string;
  shared_with_ids: string[];
  department: string;
  priority: TaskPriority;
  status: TaskStatus;
  progress: number;
  due_date: string | null;
  /** Open and past its due date ("Overdue" is never stored). */
  is_overdue: boolean;
  is_done: boolean;
  related_assignment_id: string | null;
  related_event_id: string | null;
  related_production_id: string | null;
  related_casting_id: string | null;
  related_talent_id: string | null;
  related: { kind: 'booking' | 'event' | 'production' | 'casting' | 'talent'; id: string; label: string } | null;
  created_by_name: string;
  /** May change the task itself (not only its progress). */
  can_edit: boolean;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export type TaskInput = Partial<
  Pick<
    TeamTask,
    | 'title' | 'description' | 'member_id' | 'assigned_role' | 'shared_with_ids' | 'department' | 'priority' | 'status'
    | 'progress' | 'due_date' | 'related_assignment_id' | 'related_event_id' | 'related_production_id'
    | 'related_casting_id' | 'related_talent_id'
  >
>;

/** An offer or booking, as the booked talent sees it. */
export interface TalentOffer {
  id: string;
  agency_name: string;
  title: string;
  client_name: string;
  city: string;
  country: string;
  starts_at: string;
  ends_at: string;
  fee_amount: string | null;
  currency: string;
  status: Assignment['status'];
  state: AssignmentState;
}

export interface Money {
  currency: string;
  amount: string;
}

export interface FinanceTotals {
  currency: string;
  revenue: string;
  expenses: string;
  profit: string;
}

export interface OpenInvoices {
  count: number;
  overdue: number;
  amounts: Money[];
  overdue_amounts: Money[];
}

export interface FinanceOverview {
  this_month: FinanceTotals[];
  last_month: FinanceTotals[];
  year_to_date: FinanceTotals[];
  net_recorded: Money[];
  open: { receivable: OpenInvoices; payable: OpenInvoices };
  counts: { draft: number; sent: number; paid: number; overdue: number };
  monthly: { currency: string; months: (Omit<FinanceTotals, 'currency'> & { month: string })[] };
}

export interface BookingRequest {
  id: string;
  client_name: string;
  client_email: string;
  title: string;
  talent_group: 'models' | 'creatives' | 'any';
  starts_at: string;
  ends_at: string;
  city: string;
  country: string;
  budget_amount: string | null;
  currency: string;
  notes: string;
  status: 'new' | 'confirmed' | 'rejected';
  assignment_id: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface Casting {
  id: string;
  title: string;
  client_name: string;
  starts_at: string;
  location: string;
  status: 'planned' | 'open' | 'closed' | 'cancelled';
  talent_ids: string[];
  talents: TalentBrief[];
  notes: string;
  created_at: string;
}

export interface TalentApplication {
  id: string;
  name: string;
  email: string;
  role: TalentRole;
  portfolio_url: string;
  message: string;
  status: 'new' | 'reviewing' | 'accepted' | 'rejected';
  created_at: string;
  decided_at: string | null;
}

export interface AgencyEvent {
  id: string;
  title: string;
  client_name: string;
  venue: string;
  city: string;
  country: string;
  starts_at: string;
  ends_at: string;
  status: 'planning' | 'pending_confirmation' | 'confirmed' | 'completed' | 'cancelled';
  progress: number;
  staff_ids: string[];
  staff: { id: string; name: string }[];
  staff_needed: number;
  budget_amount: string | null;
  currency: string;
  notes: string;
  created_at: string;
}

export interface Production {
  id: string;
  title: string;
  client_name: string;
  kind: 'photo' | 'video' | 'photo_video';
  status: 'requested' | 'planned' | 'in_production' | 'post_production' | 'delivered' | 'cancelled';
  shoot_starts_at: string | null;
  shoot_ends_at: string | null;
  location: string;
  progress: number;
  team_ids: string[];
  team: { id: string; name: string }[];
  crew: (TalentBrief & { status: string })[];
  notes: string;
  created_at: string;
}

export interface AvailabilityBlock {
  id: string;
  talent_id: string | null;
  member_id: string | null;
  person: { id: string; name: string; kind: 'talent' | 'member'; role?: TalentRole; photo?: string | null };
  kind: 'unavailable' | 'hold';
  starts_at: string;
  ends_at: string;
  note: string;
}

export interface Invoice {
  id: string;
  direction: 'receivable' | 'payable';
  number: string;
  counterparty: string;
  assignment_id: string | null;
  issue_date: string;
  due_date: string;
  amount: string;
  currency: string;
  status: 'draft' | 'sent' | 'paid' | 'void';
  is_overdue: boolean;
  paid_on: string | null;
  notes: string;
  created_at: string;
}

export interface Expense {
  id: string;
  spent_on: string;
  category: string;
  description: string;
  amount: string;
  currency: string;
  created_at: string;
}

/** GET /api/agency/me/ */
export interface MyAccount {
  workspace: Workspace;
  member: {
    id: string;
    name: string;
    email: string;
    department: string;
    roles: RoleChoice[];
    granted_permissions: Permission[];
  } | null;
}

/** GET /api/team/join/?token= */
export interface TeamInvite {
  agency_name: string;
  name: string;
  email: string;
  roles: RoleChoice[];
}
