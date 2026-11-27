/**
 * The eight agency workspaces, as configuration: one dashboard component
 * renders every role from this table instead of eight copies of a page.
 *
 * What a role may actually see and do is decided by the server
 * (backend/agency/permissions.py); the `permission` fields here only hide
 * what the server would refuse anyway.
 */
import { PATHS } from '@/routes/paths';
import type { AgencyRole, Permission } from './types';

export type CardId =
  | 'agency_overview'
  | 'financial_overview'
  | 'agency_performance'
  | 'team_management'
  | 'upcoming_schedule'
  | 'agency_operations'
  | 'team_overview'
  | 'pending_approvals'
  | 'active_projects'
  | 'upcoming_deadlines'
  | 'active_bookings'
  | 'pending_booking_requests'
  | 'talent_availability'
  | 'upcoming_jobs'
  | 'client_requests'
  | 'talent_roster'
  | 'active_models'
  | 'upcoming_castings'
  | 'talent_applications'
  | 'upcoming_events'
  | 'active_event_projects'
  | 'event_calendar'
  | 'event_staffing'
  | 'pending_event_confirmations'
  | 'creative_roster'
  | 'active_productions'
  | 'upcoming_shoots'
  | 'creative_availability'
  | 'pending_production_requests'
  | 'revenue_expenses'
  | 'pending_payments'
  | 'invoices'
  | 'monthly_financial'
  | 'my_tasks'
  | 'my_upcoming_jobs'
  | 'my_schedule'
  | 'my_notifications'
  | 'my_recent_activity';

export type NavKey =
  | 'summary'
  | 'bookings'
  | 'talent'
  | 'agencyEvents'
  | 'finance'
  | 'team'
  | 'tasks'
  | 'mySchedule';

export interface NavItem {
  to: string;
  label: string;
  /** Shown when any of these is held; none = everyone in the agency. */
  permission?: Permission[];
}

/** Agency sections, in the order they appear in the main navigation. */
export const AGENCY_NAV: Record<NavKey, NavItem> = {
  summary: { to: PATHS.agencySummary, label: 'Overview', permission: ['agency.overview'] },
  bookings: { to: PATHS.agencyBookings, label: 'Bookings', permission: ['bookings.view'] },
  talent: { to: PATHS.agencyTalent, label: 'Talent', permission: ['talent.view'] },
  agencyEvents: { to: PATHS.agencyEvents, label: 'Agency events', permission: ['events.view'] },
  finance: { to: PATHS.agencyFinance, label: 'Finance', permission: ['finance.view'] },
  team: { to: PATHS.agencyTeam, label: 'Team', permission: ['team.view'] },
  tasks: { to: PATHS.agencyTasks, label: 'Tasks' },
  mySchedule: { to: PATHS.agencyMe, label: 'My schedule' },
};

export interface QuickAction {
  label: string;
  to: string;
  permission?: Permission[];
}

export interface RoleConfig {
  label: string;
  /** Dashboard heading, e.g. "Bookings". */
  title: string;
  lead: string;
  /** The four cards in the two-column grid, most relevant first. */
  primary: [CardId, CardId, CardId, CardId];
  /** Shown beside the To-Do list. */
  secondary: CardId;
  todoTitle: string;
  nav: NavKey[];
  actions: QuickAction[];
}

export const ROLE_CONFIG: Record<AgencyRole, RoleConfig> = {
  company_owner: {
    label: 'Company Owner',
    title: 'Dashboard',
    lead: 'The whole agency at a glance: talent, money, performance and people.',
    primary: ['agency_overview', 'financial_overview', 'agency_performance', 'team_management'],
    secondary: 'upcoming_schedule',
    todoTitle: 'Owner’s To-Do List',
    nav: ['summary', 'bookings', 'talent', 'agencyEvents', 'finance', 'team', 'tasks'],
    actions: [
      { label: 'Add team member', to: PATHS.agencyTeam, permission: ['team.manage'] },
      { label: 'New invoice', to: `${PATHS.agencyFinance}?tab=invoices`, permission: ['finance.manage'] },
      { label: 'Agency settings', to: PATHS.agencyProfile, permission: ['agency.settings'] },
    ],
  },
  agency_administrator: {
    label: 'Agency Administrator',
    title: 'Operations',
    lead: 'Daily operations across departments: approvals, projects, deadlines and the team.',
    primary: ['agency_operations', 'team_overview', 'pending_approvals', 'active_projects'],
    secondary: 'upcoming_deadlines',
    todoTitle: 'Administrator’s To-Do List',
    nav: ['summary', 'bookings', 'talent', 'agencyEvents', 'team', 'tasks'],
    actions: [
      { label: 'Assign a task', to: PATHS.agencyTasks, permission: ['tasks.assign'] },
      { label: 'Manage team', to: PATHS.agencyTeam, permission: ['team.manage'] },
      { label: 'Review requests', to: `${PATHS.agencyBookings}?tab=requests`, permission: ['bookings.view'] },
    ],
  },
  booking_manager: {
    label: 'Booking Manager',
    title: 'Bookings',
    lead: 'Client requests, confirmed jobs and who is free to take them.',
    primary: ['active_bookings', 'pending_booking_requests', 'talent_availability', 'upcoming_jobs'],
    secondary: 'client_requests',
    todoTitle: 'Booking Manager’s To-Do List',
    nav: ['bookings', 'talent', 'tasks'],
    actions: [
      { label: 'New booking request', to: `${PATHS.agencyBookings}?tab=requests`, permission: ['bookings.manage'] },
      { label: 'Book a model', to: PATHS.agencyModels, permission: ['bookings.manage'] },
      { label: 'Book PH/VM', to: PATHS.agencyCreatives, permission: ['bookings.manage'] },
    ],
  },
  talent_manager: {
    label: 'Talent Manager',
    title: 'Talent',
    lead: 'Your roster, who is working, castings and new applications.',
    primary: ['talent_roster', 'active_models', 'talent_availability', 'upcoming_castings'],
    secondary: 'talent_applications',
    todoTitle: 'Talent Manager’s To-Do List',
    nav: ['talent', 'bookings', 'tasks'],
    actions: [
      { label: 'Review applications', to: `${PATHS.agencyTalent}?tab=applications`, permission: ['talent.view'] },
      { label: 'Plan a casting', to: `${PATHS.agencyTalent}?tab=castings`, permission: ['castings.manage'] },
      { label: 'Update availability', to: `${PATHS.agencyTalent}?tab=availability`, permission: ['talent.manage'] },
    ],
  },
  event_manager: {
    label: 'Event Manager',
    title: 'Events',
    lead: 'Agency events from planning to confirmation, and who is staffing them.',
    primary: ['upcoming_events', 'active_event_projects', 'event_calendar', 'event_staffing'],
    secondary: 'pending_event_confirmations',
    todoTitle: 'Event Manager’s To-Do List',
    nav: ['agencyEvents', 'team', 'tasks'],
    actions: [
      { label: 'Create an event', to: PATHS.agencyEvents, permission: ['events.manage'] },
      { label: 'Staff events', to: `${PATHS.agencyEvents}?tab=staffing`, permission: ['events.manage'] },
      { label: 'Assign a task', to: PATHS.agencyTasks, permission: ['tasks.assign'] },
    ],
  },
  ph_vm_coordinator: {
    label: 'Photographer/Videomaker Coordinator',
    title: 'Productions',
    lead: 'Photographers and videomakers, their shoots and the productions they work on.',
    primary: ['creative_roster', 'active_productions', 'upcoming_shoots', 'creative_availability'],
    secondary: 'pending_production_requests',
    todoTitle: 'PH/VM Coordinator’s To-Do List',
    nav: ['talent', 'bookings', 'tasks'],
    actions: [
      { label: 'New production', to: PATHS.agencyProductions, permission: ['productions.manage'] },
      { label: 'Book PH/VM', to: PATHS.agencyCreatives, permission: ['productions.manage', 'bookings.manage'] },
      { label: 'Check availability', to: `${PATHS.agencyTalent}?tab=availability`, permission: ['talent.view'] },
    ],
  },
  financial_manager: {
    label: 'Financial Manager',
    title: 'Finance',
    lead: 'Revenue, expenses, invoices and payments the agency has recorded.',
    primary: ['financial_overview', 'revenue_expenses', 'pending_payments', 'invoices'],
    secondary: 'monthly_financial',
    todoTitle: 'Financial Manager’s To-Do List',
    nav: ['finance', 'bookings', 'tasks'],
    actions: [
      { label: 'New invoice', to: `${PATHS.agencyFinance}?tab=invoices`, permission: ['finance.manage'] },
      { label: 'Record an expense', to: `${PATHS.agencyFinance}?tab=expenses`, permission: ['finance.manage'] },
      { label: 'Booking payments', to: PATHS.agencyBookings, permission: ['bookings.view'] },
    ],
  },
  team_member: {
    label: 'Team Member',
    title: 'My workspace',
    lead: 'Your tasks, jobs and schedule.',
    primary: ['my_tasks', 'my_upcoming_jobs', 'my_schedule', 'my_notifications'],
    secondary: 'my_recent_activity',
    todoTitle: 'My To-Do List',
    nav: ['tasks', 'mySchedule'],
    actions: [
      { label: 'My tasks', to: PATHS.agencyTasks },
      { label: 'Set my availability', to: PATHS.agencyMe },
    ],
  },
};

/** Where each card leads when clicked. */
export const CARD_LINK: Record<CardId, { to: string; hint: string }> = {
  agency_overview: { to: PATHS.agencySummary, hint: 'Open the agency overview' },
  financial_overview: { to: PATHS.agencyFinance, hint: 'Open finance' },
  agency_performance: { to: PATHS.agencySummary, hint: 'Open the agency overview' },
  team_management: { to: PATHS.agencyTeam, hint: 'Open team management' },
  upcoming_schedule: { to: PATHS.agencyEvents, hint: 'Open agency events' },
  agency_operations: { to: PATHS.agencySummary, hint: 'Open the agency overview' },
  team_overview: { to: PATHS.agencyTeam, hint: 'Open team management' },
  pending_approvals: { to: `${PATHS.agencyBookings}?tab=requests`, hint: 'Open booking requests' },
  active_projects: { to: PATHS.agencyProductions, hint: 'Open productions' },
  upcoming_deadlines: { to: PATHS.agencyTasks, hint: 'Open tasks' },
  active_bookings: { to: PATHS.agencyBookings, hint: 'Open bookings' },
  pending_booking_requests: { to: `${PATHS.agencyBookings}?tab=requests`, hint: 'Open booking requests' },
  talent_availability: { to: `${PATHS.agencyTalent}?tab=availability`, hint: 'Open talent availability' },
  upcoming_jobs: { to: `${PATHS.agencyBookings}?tab=upcoming`, hint: 'Open upcoming bookings' },
  client_requests: { to: `${PATHS.agencyBookings}?tab=requests`, hint: 'Open client requests' },
  talent_roster: { to: PATHS.agencyTalent, hint: 'Open the talent roster' },
  active_models: { to: PATHS.agencyModels, hint: 'Open model hiring' },
  upcoming_castings: { to: `${PATHS.agencyTalent}?tab=castings`, hint: 'Open castings' },
  talent_applications: { to: `${PATHS.agencyTalent}?tab=applications`, hint: 'Open applications' },
  upcoming_events: { to: PATHS.agencyEvents, hint: 'Open agency events' },
  active_event_projects: { to: PATHS.agencyEvents, hint: 'Open agency events' },
  event_calendar: { to: PATHS.agencyEvents, hint: 'Open agency events' },
  event_staffing: { to: `${PATHS.agencyEvents}?tab=staffing`, hint: 'Open event staffing' },
  pending_event_confirmations: { to: PATHS.agencyEvents, hint: 'Open agency events' },
  creative_roster: { to: PATHS.agencyCreatives, hint: 'Open photographer and videomaker hiring' },
  active_productions: { to: PATHS.agencyProductions, hint: 'Open productions' },
  upcoming_shoots: { to: PATHS.agencyProductions, hint: 'Open productions' },
  creative_availability: { to: `${PATHS.agencyTalent}?tab=availability`, hint: 'Open availability' },
  pending_production_requests: { to: PATHS.agencyProductions, hint: 'Open production requests' },
  revenue_expenses: { to: PATHS.agencyFinance, hint: 'Open finance' },
  pending_payments: { to: `${PATHS.agencyFinance}?tab=invoices`, hint: 'Open invoices' },
  invoices: { to: `${PATHS.agencyFinance}?tab=invoices`, hint: 'Open invoices' },
  monthly_financial: { to: PATHS.agencyFinance, hint: 'Open finance' },
  my_tasks: { to: PATHS.agencyTasks, hint: 'Open my tasks' },
  my_upcoming_jobs: { to: PATHS.agencyMe, hint: 'Open my schedule' },
  my_schedule: { to: PATHS.agencyMe, hint: 'Open my schedule' },
  my_notifications: { to: PATHS.agencyTasks, hint: 'Open my tasks' },
  my_recent_activity: { to: PATHS.agencyTasks, hint: 'Open my tasks' },
};

/** The configuration of the role a workspace is shown as. */
export const configFor = (role: AgencyRole) => ROLE_CONFIG[role];

/**
 * Navigation for a workspace: the roles' own sections first, then any other
 * section the person was explicitly granted (e.g. finance for an administrator).
 * Everything is filtered by the permissions the server reported.
 */
export function navFor(roles: AgencyRole[], can: (perms?: Permission[]) => boolean): NavItem[] {
  const keys = new Set<NavKey>(roles.flatMap((r) => ROLE_CONFIG[r].nav));
  const extra = (Object.keys(AGENCY_NAV) as NavKey[]).filter(
    (k) => !keys.has(k) && k !== 'mySchedule' && AGENCY_NAV[k].permission,
  );
  return [...keys, ...extra].map((k) => AGENCY_NAV[k]).filter((item) => can(item.permission));
}
