import type { RegistrationRole } from '@/types/user';

/**
 * Central list of URL paths. Import from here instead of typing
 * strings in components, so a renamed route only changes in one place.
 */
export const PATHS = {
  start: '/',
  register: '/register',
  verifyEmail: '/register/verify',
  login: '/login',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  account: '/account',
  dashboard: '/dashboard',
  /** Shared homepage every signed-in user lands on. */
  home: '/home',
  work: '/work',
  postJob: '/work/new',
  myJobs: '/work/mine',
  /** A professional's applications and negotiations. */
  myApplications: '/work/applications',
  /** Clients: the guided hiring flow, and payments / history / archive. */
  findHire: '/hire/find',
  workPayments: '/hire/work',
  news: '/news',
  events: '/events',
  /** Public Legal Center. */
  legal: '/legal',
  /** Agency management, opened from the dashboard on /home. */
  agencySummary: '/agency/summary',
  agencyModels: '/agency/models',
  agencyCreatives: '/agency/creatives',
  agencyTeam: '/agency/team',
  agencyBookings: '/agency/bookings',
  agencyTalent: '/agency/talent',
  agencyProductions: '/agency/productions',
  agencyEvents: '/agency/events',
  agencyFinance: '/agency/finance',
  agencyTasks: '/agency/tasks',
  /** A team member's own schedule, availability and password. */
  agencyMe: '/agency/me',
  /** Team member accepts an invitation and sets a password. */
  teamJoin: '/team/join',
  /** The agency's own details ("My account"). */
  agencyProfile: '/agency/profile',
} as const;

export const legalPath = (slug: string) => `${PATHS.legal}/${slug}`;

export const jobPath = (id: string) => `${PATHS.work}/${id}`;
export const editJobPath = (id: string) => `${PATHS.work}/${id}/edit`;
/** The poster's candidates for one job, with their negotiations. */
export const candidatesPath = (id: string) => `${PATHS.work}/${id}/candidates`;
export const newsPath = (id: string) => `${PATHS.news}/${id}`;
export const eventPath = (id: string) => `${PATHS.events}/${id}`;

export type DashboardSection = 'home' | 'profile' | 'measurements' | 'portfolio' | 'career' | 'account' | 'preview';

/** A section of the model dashboard, e.g. `/dashboard/portfolio`. */
export const dashboardPath = (section: DashboardSection) =>
  section === 'home' ? PATHS.dashboard : `${PATHS.dashboard}/${section}`;

/** A model's public profile. */
export const publicModelPath = (id: string) => `/models/${id}`;

/** A photographer's public profile. */
export const publicPhotographerPath = (id: string) => `/photographers/${id}`;

/** A videographer's public profile. */
export const publicVideographerPath = (id: string) => `/videographers/${id}`;

/** The public profile of a model, photographer or videographer. */
export const publicProfilePath = (role: string, id: string) =>
  role === 'photographer'
    ? publicPhotographerPath(id)
    : role === 'videomaker'
      ? publicVideographerPath(id)
      : publicModelPath(id);

/** Registration flow for one role, e.g. `/register/model` or `/register/client`. */
export const registerAs = (role: RegistrationRole) => `${PATHS.register}/${role}`;
