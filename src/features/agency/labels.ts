import type { CardId } from './roles';
import type { TaskPriority, TaskStatus } from './types';

export const PRIORITY_LABEL: Record<TaskPriority, string> = { low: 'Low', medium: 'Medium', high: 'High', urgent: 'Urgent' };
export const STATUS_LABEL: Record<TaskStatus, string> = { todo: 'To do', in_progress: 'In progress', completed: 'Completed' };

/** Extra permissions an owner can grant, in plain words. */
export const PERMISSION_LABEL: Record<string, string> = {
  'finance.view': 'See finances',
  'finance.manage': 'Manage invoices and expenses',
  'agency.overview': 'See the agency overview',
  'tasks.view_all': 'See every task',
};

export const CARD_TITLES: Record<CardId, string> = {
  agency_overview: 'Agency overview',
  financial_overview: 'Financial overview',
  agency_performance: 'Agency performance',
  team_management: 'Team management',
  upcoming_schedule: 'Upcoming events & bookings',
  agency_operations: 'Agency operations',
  team_overview: 'Team overview',
  pending_approvals: 'Pending approvals',
  active_projects: 'Active projects',
  upcoming_deadlines: 'Upcoming deadlines',
  active_bookings: 'Active bookings',
  pending_booking_requests: 'Booking requests',
  talent_availability: 'Talent availability',
  upcoming_jobs: 'Upcoming confirmed jobs',
  client_requests: 'Client requests',
  talent_roster: 'Talent roster',
  active_models: 'Active models',
  upcoming_castings: 'Upcoming castings',
  talent_applications: 'Talent applications',
  upcoming_events: 'Upcoming events',
  active_event_projects: 'Active event projects',
  event_calendar: 'Event calendar',
  event_staffing: 'Event staffing',
  pending_event_confirmations: 'Pending confirmations',
  creative_roster: 'PH/VM roster',
  active_productions: 'Active productions',
  upcoming_shoots: 'Upcoming shoots',
  creative_availability: 'PH/VM availability',
  pending_production_requests: 'Production requests',
  revenue_expenses: 'Revenue & expenses',
  pending_payments: 'Pending payments',
  invoices: 'Invoices',
  monthly_financial: 'Monthly performance',
  my_tasks: 'My tasks',
  my_upcoming_jobs: 'My upcoming jobs',
  my_schedule: 'My schedule',
  my_notifications: 'My notifications',
  my_recent_activity: 'My recent activity',
};
