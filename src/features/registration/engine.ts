import type { RegistrationRole } from '@/types/user';
import { isRequired, visibleFields, type Flow, type Step } from './flows';
import type { FieldErrors, FormValues, OnboardingState } from './types';
import { isBlank } from './validation';

/** Validates the visible fields of one step. Returns field name → message. */
export function validateStep(step: Step, values: FormValues): FieldErrors {
  const errors: FieldErrors = {};
  for (const field of visibleFields(step, values)) {
    const value = values[field.name];

    if (field.kind === 'checkbox') {
      if (isRequired(field, values) && value !== true) errors[field.name] = 'Please confirm to continue.';
      continue;
    }
    if (isBlank(value)) {
      if (isRequired(field, values)) {
        errors[field.name] =
          field.kind === 'chips' || field.kind === 'multiselect' || field.kind === 'cards'
            ? 'Choose at least one option.'
            : 'This field is required.';
      }
      continue;
    }
    if ((field.kind === 'number' || field.kind === 'length') && typeof value === 'number') {
      if (value < field.min || value > field.max) {
        errors[field.name] = `Enter a value between ${field.min} and ${field.max}.`;
        continue;
      }
    }
    if (field.kind === 'height' && typeof value === 'number' && (value < 120 || value > 220)) {
      errors[field.name] = 'Enter a height between 120 and 220 cm (3′11″–7′3″).';
      continue;
    }
    if (field.kind === 'shoe' && typeof value === 'number' && (value < 30 || value > 52)) {
      errors[field.name] = 'Enter a shoe size between EU 30 and EU 52.';
      continue;
    }
    if (field.check && typeof value === 'string') {
      const message = field.check(value, values);
      if (message) errors[field.name] = message;
    }
  }
  return errors;
}

const NUMERIC_KINDS = new Set(['number', 'length', 'height', 'shoe']);

/** POST /registration/account/ body for this flow. */
export function buildAccountPayload(flow: Flow, values: FormValues): Record<string, unknown> {
  const payload: Record<string, unknown> = { role: flow.role };
  for (const step of flow.steps) {
    if (step.key !== 'account' && step.key !== 'client-type') continue;
    for (const field of visibleFields(step, values)) {
      if (field.target !== 'account') continue;
      const raw = values[field.name];
      if (field.kind === 'checkbox') payload[field.name] = raw === true;
      else if (field.kind === 'date') payload[field.name] = typeof raw === 'string' && raw ? raw : null;
      // Passwords are sent exactly as typed.
      else if (field.kind === 'password') payload[field.name] = typeof raw === 'string' ? raw : '';
      else payload[field.name] = typeof raw === 'string' ? raw.trim() : '';
    }
  }
  return payload;
}

/** PATCH /registration/step/ body for one step. */
export function buildStepPayload(step: Step, values: FormValues): Record<string, unknown> {
  const profile: Record<string, unknown> = {};
  const measurements: Record<string, unknown> = {};
  for (const field of visibleFields(step, values)) {
    const raw = values[field.name];
    // Each kind has its own "empty": false, null, [] or ''.
    let value: unknown;
    if (field.kind === 'checkbox') value = raw === true;
    else if (NUMERIC_KINDS.has(field.kind)) value = typeof raw === 'number' ? raw : null;
    else if (field.kind === 'tags' || field.kind === 'chips' || field.kind === 'multiselect') {
      value = Array.isArray(raw) ? raw : [];
    }
    else value = typeof raw === 'string' ? raw.trim() : '';
    if (field.target === 'profile') profile[field.name] = value;
    if (field.target === 'measurements') measurements[field.name] = value;
  }
  const payload: Record<string, unknown> = { step: step.key, profile };
  if (Object.keys(measurements).length > 0) payload.measurements = measurements;
  return payload;
}

const toNumber = (value: unknown) => {
  if (value === null || value === undefined || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};

const NUMERIC = new Set(['height_cm', 'bust_cm', 'waist_cm', 'hips_cm', 'shoe_size_eu', 'years_experience']);

/** Form values from the server's onboarding state, for resuming. */
export function valuesFromState(state: OnboardingState): FormValues {
  const values: FormValues = {
    first_name: state.user.first_name,
    last_name: state.user.last_name,
    display_name: state.user.display_name,
    email: state.user.email,
    date_of_birth: state.user.date_of_birth ?? '',
    // Masked; shown on review only, never sent back.
    phone: state.user.phone,
    ...state.profile,
    ...(state.measurements ?? {}),
  };
  for (const key of NUMERIC) {
    if (key in values) values[key] = toNumber(values[key]);
  }
  return values;
}

/** Where to continue: the step after the last one the user saved. */
export function resumeIndex(flow: Flow, state: OnboardingState): number {
  if (state.user.onboarding_completed) return flow.steps.length - 1;
  const verifyIndex = flow.steps.findIndex((s) => s.key === 'verify-phone');
  if (verifyIndex >= 0 && state.user.phone_verification_required && !state.user.contact_verified) {
    return verifyIndex;
  }
  const saved = flow.steps.findIndex((s) => s.key === state.user.onboarding_step);
  const accountIndex = flow.steps.findIndex((s) => s.key === 'account');
  // Verification isn't a saved step, so count it as done once the number or email is verified.
  const doneUpTo = Math.max(saved, accountIndex, state.user.contact_verified ? verifyIndex : -1);
  return Math.min(doneUpTo + 1, flow.steps.length - 1);
}

// ---------- Local draft (before the account exists) ----------

/**
 * Before the account is created, typed answers are kept in this browser so a
 * refresh doesn't lose them. Passwords and date of birth are never stored.
 * Once the account exists the server holds the progress and the draft is cleared.
 */
const NEVER_STORED = new Set(['password', 'password_confirm', 'date_of_birth']);
const draftKey = (role: RegistrationRole) => `hiremod.registration-draft.${role}`;

export function loadDraft(role: RegistrationRole): FormValues {
  try {
    const raw = localStorage.getItem(draftKey(role));
    return raw ? (JSON.parse(raw) as FormValues) : {};
  } catch {
    return {};
  }
}

export function saveDraft(role: RegistrationRole, values: FormValues) {
  const safe = Object.fromEntries(Object.entries(values).filter(([key]) => !NEVER_STORED.has(key)));
  try {
    localStorage.setItem(draftKey(role), JSON.stringify(safe));
  } catch {
    // Storage full or blocked: the draft is a convenience only.
  }
}

export function clearDraft(role: RegistrationRole) {
  try {
    localStorage.removeItem(draftKey(role));
  } catch {
    // ignore
  }
}
