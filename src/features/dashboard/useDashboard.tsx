import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError, registrationApi } from '@/features/registration/api';
import type { OptionLists } from '@/features/registration/components/Fields';
import { validateStep } from '@/features/registration/engine';
import type { FieldDef } from '@/features/registration/flows';
import { DEFAULT_OPTIONS } from '@/features/registration/options';
import type { FieldErrors, FormValues, MediaItem } from '@/features/registration/types';
import { toOptionLists } from '@/features/registration/useRegistrationFlow';
import { dashboardApi } from './api';
import { ALL_DRAFT_FIELDS } from './fields';
import type { DashboardState, Publication, SaveStatus } from './types';

/** Pause after the last keystroke before a draft is saved. */
const AUTOSAVE_DELAY_MS = 1200;
/** One automatic retry after a failed save (e.g. a dropped connection). */
const RETRY_DELAY_MS = 8000;

const NUMERIC = new Set(['height_cm', 'bust_cm', 'waist_cm', 'hips_cm', 'shoe_size_eu', 'years_experience']);
const FIELDS = new Map<string, FieldDef>(ALL_DRAFT_FIELDS.map((f) => [f.name, f]));
// Edited with custom controls rather than a FieldDef.
const CUSTOM_TARGET: Partial<Record<string, 'profile' | 'measurements'>> = { links: 'profile', hidden_fields: 'measurements' };

function valuesFrom(state: DashboardState): FormValues {
  const values: FormValues = {
    display_name: state.draft.display_name,
    first_name: state.account.first_name,
    last_name: state.account.last_name,
    ...state.draft.profile,
    ...(state.draft.measurements ?? {}),
  };
  for (const key of NUMERIC) {
    const raw = values[key];
    const n = raw === null || raw === undefined || raw === '' ? undefined : Number(raw);
    values[key] = Number.isFinite(n) ? n : undefined;
  }
  return values;
}

/** The API value for one field, with each kind's own "empty". */
function toApi(name: string, raw: unknown): unknown {
  // Rows still waiting for an address aren't sent.
  if (name === 'links') return (Array.isArray(raw) ? raw : []).filter((l) => l.url?.trim());
  const field = FIELDS.get(name);
  if (!field) return raw;
  if (field.kind === 'checkbox') return raw === true;
  if (['number', 'length', 'height', 'shoe'].includes(field.kind)) return typeof raw === 'number' ? raw : null;
  if (field.kind === 'tags' || field.kind === 'chips' || field.kind === 'multiselect') return Array.isArray(raw) ? raw : [];
  return typeof raw === 'string' ? raw.trim() : '';
}

function buildPayload(names: string[], values: FormValues, version: number) {
  const payload: Record<string, unknown> = { version };
  const profile: Record<string, unknown> = {};
  const measurements: Record<string, unknown> = {};
  for (const name of names) {
    const target = CUSTOM_TARGET[name] ?? FIELDS.get(name)?.target;
    const value = toApi(name, values[name]);
    if (target === 'account') payload[name] = value;
    else if (target === 'profile') profile[name] = value;
    else if (target === 'measurements') measurements[name] = value;
  }
  if (Object.keys(profile).length) payload.profile = profile;
  if (Object.keys(measurements).length) payload.measurements = measurements;
  return payload;
}

/** Client-side checks for the fields about to be saved (same rules as registration). */
function checkFields(names: string[], values: FormValues): FieldErrors {
  const fields = names.map((n) => FIELDS.get(n)).filter((f): f is FieldDef => Boolean(f));
  const errors = validateStep({ key: 'details', short: '', title: '', sections: [{ fields }] }, values);
  if (names.includes('links') && Array.isArray(values.links)) {
    const bad = values.links.some((l) => l.url?.trim() && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(l.url.trim()));
    if (bad) errors.links = 'Use full links starting with https://';
  }
  return errors;
}

interface DashboardContextValue {
  state: DashboardState | null;
  loadError: string | null;
  values: FormValues;
  errors: FieldErrors;
  options: OptionLists;
  setValue: (name: string, value: unknown) => void;
  status: SaveStatus;
  statusMessage: string | null;
  /** Saves pending edits now. Resolves true when nothing is left unsaved. */
  saveNow: () => Promise<boolean>;
  publish: () => Promise<{ ok: boolean; problems?: Record<string, string>; message?: string }>;
  discard: () => Promise<boolean>;
  setVisible: (visible: boolean) => Promise<void>;
  resolveConflict: (choice: 'reload' | 'overwrite') => Promise<void>;
  /** Images changed through the media endpoints: refresh version and publication status. */
  mediaChanged: (media?: MediaItem[]) => Promise<void>;
  setMediaLocal: (media: MediaItem[]) => void;
  patchState: (fn: (s: DashboardState) => DashboardState) => void;
  reload: () => Promise<void>;
}

const DashboardContext = createContext<DashboardContextValue | null>(null);

export function useDashboard() {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error('useDashboard must be used inside <DashboardProvider>.');
  return ctx;
}

export function DashboardProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DashboardState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [values, setValues] = useState<FormValues>({});
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [rawOptions, setRawOptions] = useState(DEFAULT_OPTIONS);
  const role = state?.role ?? 'model';
  // Specializations differ per role.
  const options = useMemo<OptionLists>(() => toOptionLists(role, rawOptions), [role, rawOptions]);

  // Refs: the autosave timer reads the latest values without re-rendering.
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const versionRef = useRef(0);
  const dirty = useRef(new Set<string>());
  const timer = useRef<number | undefined>(undefined);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const statusRef = useRef(status);
  statusRef.current = status;

  const adopt = useCallback((next: DashboardState, { keepEdits = false } = {}) => {
    setState(next);
    versionRef.current = next.version;
    if (!keepEdits) {
      dirty.current.clear();
      setValues(valuesFrom(next));
      setErrors({});
    }
  }, []);

  const reload = useCallback(async () => {
    try {
      adopt(await dashboardApi.load());
      setStatus('idle');
      setStatusMessage(null);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : 'Could not load your dashboard.');
      throw err;
    }
  }, [adopt]);

  useEffect(() => {
    reload().catch(() => undefined);
    registrationApi
      .options()
      .then(setRawOptions)
      .catch(() => undefined);
  }, [reload]);

  const setPublication = (publication: Publication) => setState((s) => (s ? { ...s, publication } : s));

  const save = useCallback(async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    if (inFlight.current) {
      await inFlight.current;
      if (dirty.current.size === 0) return true;
    }
    const names = [...dirty.current];
    if (names.length === 0) return true;

    const sent = valuesRef.current;
    const problems = checkFields(names, sent);
    if (Object.keys(problems).length > 0) {
      setErrors((e) => ({ ...e, ...problems }));
      setStatus('unsaved');
      setStatusMessage('Fix the highlighted fields to save.');
      return false;
    }

    setStatus('saving');
    setStatusMessage(null);
    const run = (async () => {
      try {
        const res = await dashboardApi.saveDraft(buildPayload(names, sent, versionRef.current));
        versionRef.current = res.version;
        setState((s) => (s ? { ...s, version: res.version, saved_at: res.saved_at, publication: res.publication } : s));
        // A field edited again while saving stays dirty for the next save.
        for (const name of names) {
          if (JSON.stringify(valuesRef.current[name]) === JSON.stringify(sent[name])) dirty.current.delete(name);
        }
        setErrors((e) => {
          const next = { ...e };
          for (const name of names) delete next[name];
          return next;
        });
        if (dirty.current.size > 0) {
          setStatus('unsaved');
          timer.current = window.setTimeout(() => void save(), AUTOSAVE_DELAY_MS);
          return false;
        }
        setStatus('saved');
        return true;
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          setStatus('conflict');
          setStatusMessage(err.message);
        } else if (err instanceof ApiError && err.status === 400) {
          setErrors((e) => ({ ...e, ...err.fields }));
          setStatus('error');
          setStatusMessage('Some changes could not be saved. Check the highlighted fields.');
        } else {
          setStatus('error');
          setStatusMessage(err instanceof ApiError ? err.message : 'Your changes could not be saved.');
          // Your edits stay on screen; try once more shortly.
          timer.current = window.setTimeout(() => void save(), RETRY_DELAY_MS);
        }
        return false;
      } finally {
        inFlight.current = null;
      }
    })();
    inFlight.current = run;
    return run;
  }, []);

  const setValue = useCallback(
    (name: string, value: unknown) => {
      setValues((v) => ({ ...v, [name]: value }));
      setErrors((e) => {
        if (!e[name]) return e;
        const next = { ...e };
        delete next[name];
        return next;
      });
      dirty.current.add(name);
      setStatus((s) => (s === 'conflict' ? s : 'unsaved'));
      setStatusMessage(null);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        // While in conflict, nothing saves until the model chooses what to keep.
        if (statusRef.current !== 'conflict') void save();
      }, AUTOSAVE_DELAY_MS);
    },
    [save],
  );

  // Warn before leaving only while edits are not safely saved.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current.size > 0 || inFlight.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const publish = useCallback(async () => {
    const saved = await save();
    if (!saved && dirty.current.size > 0) {
      return { ok: false, message: 'Save your changes first: some fields need attention.' };
    }
    try {
      adopt(await dashboardApi.publish());
      setStatus('idle');
      setStatusMessage(null);
      return { ok: true };
    } catch (err) {
      if (err instanceof ApiError) {
        const problems = (err.data.problems as Record<string, string> | undefined) ?? undefined;
        return { ok: false, problems, message: err.message };
      }
      return { ok: false, message: 'Publishing failed. Your draft is safe; please try again.' };
    }
  }, [adopt, save]);

  const discard = useCallback(async () => {
    window.clearTimeout(timer.current);
    try {
      adopt(await dashboardApi.discard());
      setStatus('idle');
      setStatusMessage(null);
      return true;
    } catch (err) {
      setStatusMessage(err instanceof ApiError ? err.message : 'Could not discard the draft.');
      return false;
    }
  }, [adopt]);

  const setVisible = useCallback(async (visible: boolean) => {
    const res = await dashboardApi.setVisible(visible);
    setPublication(res.publication);
  }, []);

  const resolveConflict = useCallback(
    async (choice: 'reload' | 'overwrite') => {
      if (choice === 'reload') {
        await reload();
        return;
      }
      // Keep these edits: take the newest version number and save over it.
      const latest = await dashboardApi.load();
      adopt(latest, { keepEdits: true });
      for (const name of Object.keys(valuesRef.current)) {
        if (FIELDS.has(name) || name in CUSTOM_TARGET) dirty.current.add(name);
      }
      await save();
    },
    [adopt, reload, save],
  );

  const mediaChanged = useCallback(
    async (media?: MediaItem[]) => {
      if (media) setState((s) => (s ? { ...s, draft: { ...s.draft, media } } : s));
      try {
        const latest = await dashboardApi.load();
        versionRef.current = latest.version;
        setState((s) =>
          s
            ? {
                ...s,
                version: latest.version,
                saved_at: latest.saved_at,
                publication: latest.publication,
                draft: { ...s.draft, media: latest.draft.media },
              }
            : s,
        );
        if (dirty.current.size === 0) setStatus('saved');
      } catch {
        // The change itself succeeded; the status refreshes with the next save.
      }
    },
    [],
  );

  const setMediaLocal = useCallback((media: MediaItem[]) => {
    setState((s) => (s ? { ...s, draft: { ...s.draft, media } } : s));
  }, []);

  const patchState = useCallback((fn: (s: DashboardState) => DashboardState) => {
    setState((s) => (s ? fn(s) : s));
  }, []);

  const value = useMemo<DashboardContextValue>(
    () => ({
      state,
      loadError,
      values,
      errors,
      options,
      setValue,
      status,
      statusMessage,
      saveNow: save,
      publish,
      discard,
      setVisible,
      resolveConflict,
      mediaChanged,
      setMediaLocal,
      patchState,
      reload,
    }),
    [state, loadError, values, errors, options, setValue, status, statusMessage, save, publish, discard, setVisible,
      resolveConflict, mediaChanged, setMediaLocal, patchState, reload],
  );

  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}
