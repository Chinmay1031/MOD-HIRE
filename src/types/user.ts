/** The creative careers a person can register for on HIRE.MOD, in display order. */
export const CAREERS = ['model', 'photographer', 'agency', 'videomaker'] as const;

export type Career = (typeof CAREERS)[number];

/** Every kind of account registration can create: the four careers plus clients. */
export type RegistrationRole = Career | 'client';

export const REGISTRATION_ROLES: readonly RegistrationRole[] = [...CAREERS, 'client'];

export const isRegistrationRole = (value: string | undefined): value is RegistrationRole =>
  REGISTRATION_ROLES.includes(value as RegistrationRole);
