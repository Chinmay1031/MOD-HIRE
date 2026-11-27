import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RegistrationRole } from '@/types/user';
import { ApiError, registrationApi } from './api';
import {
  buildAccountPayload,
  buildStepPayload,
  clearDraft,
  loadDraft,
  resumeIndex,
  saveDraft,
  validateStep,
  valuesFromState,
} from './engine';
import { FLOWS, visibleFields, type StepKey } from './flows';
import { countryOptions, DEFAULT_OPTIONS } from './options';
import type { FieldErrors, FormValues, Invitation, MediaItem, OnboardingState, RegistrationOptions, VideoLink } from './types';
import type { OptionLists } from './components/Fields';

export type Phase = 'loading' | 'form' | 'other-account' | 'done';

/** Steps that happen before the account exists. Once it does, they're read-only. */
export const PRE_ACCOUNT_STEPS: StepKey[] = ['client-type', 'account'];

export function toOptionLists(role: RegistrationRole, o: RegistrationOptions): OptionLists {
  return {
    specializations: o.specializations[role] ?? [],
    experience_levels: o.experience_levels,
    travel_availability: o.travel_availability,
    availability_status: o.availability_status,
    hair_colors: o.hair_colors,
    eye_colors: o.eye_colors,
    clothing_sizes: o.clothing_sizes,
    studio_availability: o.studio_availability,
    agency_types: o.agency_types,
    agency_boards: o.agency_boards,
    agency_business_categories: o.agency_business_categories,
    business_categories: o.business_categories,
    countries: countryOptions(o.country_codes),
    client_types: [
      { value: 'private', label: 'Private client' },
      { value: 'company', label: 'Company / Brand / Production' },
    ],
  };
}

export function useRegistrationFlow(role: RegistrationRole) {
  const flow = FLOWS[role];
  const [phase, setPhase] = useState<Phase>('loading');
  const [values, setValues] = useState<FormValues>({});
  const [stepIndex, setStepIndex] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [server, setServer] = useState<OnboardingState | null>(null);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [videos, setVideos] = useState<VideoLink[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [options, setOptions] = useState<OptionLists>(() => toOptionLists(role, DEFAULT_OPTIONS));
  const loadToken = useRef(0);

  const adoptServerState = useCallback((state: OnboardingState) => {
    setServer(state);
    setMedia(state.media);
    setVideos(state.videos);
    setInvitations(state.invitations ?? []);
  }, []);

  const load = useCallback(async () => {
    const token = ++loadToken.current;
    setPhase('loading');
    setFormError(null);

    registrationApi
      .options()
      .then((o) => token === loadToken.current && setOptions(toOptionLists(role, o)))
      .catch(() => {
        // Keep the built-in lists.
      });

    try {
      const state = await registrationApi.me();
      if (token !== loadToken.current) return;
      setOffline(false);
      adoptServerState(state);
      if (state.user.role !== role) {
        setPhase('other-account');
        return;
      }
      setValues(valuesFromState(state));
      const index = resumeIndex(flow, state);
      setStepIndex(index);
      setFurthest(index);
      setPhase(state.user.onboarding_completed ? 'done' : 'form');
    } catch (err) {
      if (token !== loadToken.current) return;
      // Not signed in (or no server): start from the local draft.
      setServer(null);
      setOffline(err instanceof ApiError && err.offline);
      setValues(loadDraft(role));
      setStepIndex(0);
      setFurthest(0);
      setPhase('form');
    }
  }, [adoptServerState, flow, role]);

  useEffect(() => {
    void load();
  }, [load]);

  // Draft in this browser until the account exists (never passwords or birth date).
  useEffect(() => {
    if (server || phase !== 'form') return;
    const timer = window.setTimeout(() => saveDraft(role, values), 400);
    return () => window.clearTimeout(timer);
  }, [phase, role, server, values]);

  /** Accepts a value or an updater of the field's latest value (for rapid toggles). */
  const setValue = useCallback((name: string, value: unknown) => {
    setValues((v) => ({
      ...v,
      [name]: typeof value === 'function' ? (value as (prev: unknown) => unknown)(v[name]) : value,
    }));
    setErrors((e) => {
      if (!(name in e)) return e;
      const next = { ...e };
      delete next[name];
      return next;
    });
  }, []);

  const step = flow.steps[stepIndex];
  const accountExists = server !== null;
  const contactVerified = server?.user.contact_verified ?? false;
  // Steps that are finished for good once the account exists (or the number or email is verified).
  const locked =
    accountExists && (PRE_ACCOUNT_STEPS.includes(step.key) || (step.key === 'verify-phone' && contactVerified));

  const moveTo = (index: number) => {
    setStepIndex(index);
    setFurthest((f) => Math.max(f, index));
    setErrors({});
    setFormError(null);
  };

  function applyError(err: unknown) {
    if (err instanceof ApiError) {
      setOffline(err.offline);
      setErrors(err.fields);
      setFormError(err.message);
    } else {
      setFormError('Something went wrong. Please try again.');
    }
  }

  async function next() {
    if (busy) return;
    if (locked) return moveTo(stepIndex + 1);
    if (step.key === 'review') return complete();
    // The verify step has its own form (PhoneVerification).
    if (step.key === 'verify-phone') return;

    const found = validateStep(step, values);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setFormError('Please check the highlighted fields.');
      return;
    }
    if (step.key === 'client-type') return moveTo(stepIndex + 1);

    setBusy(true);
    setFormError(null);
    try {
      if (step.key === 'account') {
        const state = await registrationApi.createAccount(buildAccountPayload(flow, values));
        adoptServerState(state);
        clearDraft(role);
        // Don't keep the password in memory once it has been used.
        setValues((v) => ({ ...valuesFromState(state), ...v, password: '', password_confirm: '' }));
      } else {
        adoptServerState(await registrationApi.saveStep(buildStepPayload(step, values)));
      }
      setOffline(false);
      moveTo(stepIndex + 1);
    } catch (err) {
      applyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function complete() {
    setBusy(true);
    setFormError(null);
    try {
      const state = await registrationApi.complete();
      adoptServerState(state);
      setPhase('done');
    } catch (err) {
      const missing = err instanceof ApiError ? (err.data.missing as string[] | undefined) : undefined;
      if (missing?.length) {
        // Send the user to the first step that has a missing field.
        const target = flow.steps.findIndex((s) => visibleFields(s, values).some((f) => missing.includes(f.name)));
        if (target >= 0) {
          setStepIndex(target);
          setErrors(Object.fromEntries(missing.map((m) => [m, 'This field is required.'])));
          setFormError('Some required information is missing.');
          return;
        }
      }
      applyError(err);
    } finally {
      setBusy(false);
    }
  }

  const back = () => stepIndex > 0 && moveTo(stepIndex - 1);
  const goTo = (key: StepKey) => {
    const index = flow.steps.findIndex((s) => s.key === key);
    if (index >= 0 && index <= furthest) moveTo(index);
  };

  async function signOut() {
    try {
      await registrationApi.logout();
    } finally {
      await load();
    }
  }

  const mediaByKind = useMemo(() => {
    const map: Record<string, MediaItem[]> = {};
    for (const item of media) (map[item.kind] ??= []).push(item);
    return map;
  }, [media]);

  const setMediaForKind = (kind: string, items: MediaItem[]) =>
    setMedia((all) => [...all.filter((m) => m.kind !== kind), ...items]);

  return {
    flow,
    phase,
    step,
    stepIndex,
    furthest,
    values,
    setValue,
    errors,
    formError,
    busy,
    offline,
    server,
    accountExists,
    locked,
    options,
    mediaByKind,
    setMediaForKind,
    videos,
    setVideos,
    invitations,
    setInvitations,
    next,
    back,
    goTo,
    retry: load,
    signOut,
  };
}

export type RegistrationFlowState = ReturnType<typeof useRegistrationFlow>;
