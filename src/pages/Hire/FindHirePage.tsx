import { ArrowLeft, ArrowRight, Camera, Check, Sparkles, UsersRound } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { money } from '@/features/agency/format';
import { useCommunity } from '@/features/community/context';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { formatDateTime } from '@/features/community/format';
import { useDebounced, useLoad } from '@/features/community/useLoad';
import { dashboardApi } from '@/features/dashboard/api';
import { PublicProfileView } from '@/features/dashboard/components/PublicProfileView';
import { hiringApi } from '@/features/hiring/api';
import { NO_GUARANTEE } from '@/features/hiring/labels';
import type { HireGroup, HireOptions, ProfessionalBrief } from '@/features/hiring/types';
import { ApiError } from '@/features/registration/api';
import { countryOptions, DEFAULT_OPTIONS } from '@/features/registration/options';
import { candidatesPath, PATHS } from '@/routes/paths';
import community from '@/features/community/Community.module.css';
import styles from '@/features/hiring/Hiring.module.css';

const COUNTRIES = countryOptions(DEFAULT_OPTIONS.country_codes);
const STEPS = ['Category', 'Specialization', 'Browse', 'Profile', 'Selection', 'Project', 'Review'];
const STORAGE_KEY = 'hiremod.find-hire';
const URGENT_MS = 72 * 60 * 60 * 1000;

const GROUP_ICON: Record<HireGroup, ReactNode> = {
  models: <Sparkles size={22} aria-hidden="true" />,
  creatives: <Camera size={22} aria-hidden="true" />,
  events: <UsersRound size={22} aria-hidden="true" />,
};
const GROUP_TEXT: Record<HireGroup, string> = {
  models: 'Models for campaigns, editorials, runway and commercial work.',
  creatives: 'Photographers and videomakers for shoots, films and content.',
  events: 'Photographers and videomakers who cover events and productions.',
};

type Selected = Pick<ProfessionalBrief, 'id' | 'name' | 'role' | 'photo' | 'city'> & { role_label?: string };

interface Project {
  title: string;
  job_type: string;
  description: string;
  requirements: string;
  shoot_starts_at: string;
  shoot_ends_at: string;
  city: string;
  country: string;
  deadline: string;
  budget_amount: string;
  currency: string;
  budget_unit: string;
  pricing: 'standard' | 'urgent';
  positions: number;
}

interface WizardState {
  step: number;
  group: HireGroup | null;
  role: string;
  specialization: string;
  selected: Selected[];
  viewing: string | null;
  project: Project;
}

const EMPTY_PROJECT: Project = {
  title: '', job_type: '', description: '', requirements: '', shoot_starts_at: '', shoot_ends_at: '', city: '', country: '',
  deadline: '', budget_amount: '', currency: 'EUR', budget_unit: 'total', pricing: 'standard', positions: 1,
};
const START: WizardState = { step: 0, group: null, role: '', specialization: '', selected: [], viewing: null, project: EMPTY_PROJECT };

function load(): WizardState {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? { ...START, ...JSON.parse(raw) } : START;
  } catch {
    return START;
  }
}

/**
 * /hire/find — Find & Hire for clients, seven steps. Selections survive going
 * back (and a reload, in this tab). Submitting creates a private job and invites
 * each selected professional, who then accepts the price or negotiates.
 */
export function FindHirePage() {
  const { account } = useCommunity();
  const navigate = useNavigate();
  const location = useLocation();
  const options = useLoad(() => hiringApi.options(), []);
  const [state, setState] = useState<WizardState>(() => {
    // "Hire again" from the archive: start with that person selected.
    const again = (location.state as { hireAgain?: Selected & { group: HireGroup } } | null)?.hireAgain;
    if (again) return { ...START, group: again.group, selected: [again], step: 4 };
    return load();
  });
  const [submitted, setSubmitted] = useState<{ job_id: string; invited: number } | null>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Private mode: the wizard still works, it just won't survive a reload.
    }
  }, [state]);

  if (account.role !== 'client') {
    return (
      <Frame>
        <Empty title="Find & Hire is for client accounts" />
      </Frame>
    );
  }
  if (options.error) return <Frame><LoadFailed message={options.error} onRetry={options.retry} /></Frame>;
  if (!options.data) return <Frame><Loading label="Loading…" /></Frame>;

  const set = (patch: Partial<WizardState>) => setState((s) => ({ ...s, ...patch }));
  const go = (step: number) => {
    set({ step });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const group = options.data.groups.find((g) => g.key === state.group) ?? null;
  const toggle = (p: Selected) =>
    set({ selected: state.selected.some((s) => s.id === p.id) ? state.selected.filter((s) => s.id !== p.id) : [...state.selected, p] });

  if (submitted) {
    return (
      <Frame>
        <div className={styles.sheet}>
          <Empty title={`Request sent to ${submitted.invited} ${submitted.invited === 1 ? 'professional' : 'professionals'}`}>
            They can accept your price or negotiate. You confirm who gets the job.
          </Empty>
          <div className={styles.actions}>
            <Link to={candidatesPath(submitted.job_id)} className={styles.primary}>
              Follow the responses
            </Link>
            <Link to={PATHS.home} className={styles.secondary}>
              Back to Hire Work
            </Link>
          </div>
        </div>
      </Frame>
    );
  }

  const canContinue = [
    !!state.group,
    true,
    state.selected.length > 0,
    state.selected.length > 0,
    state.selected.length > 0,
    !!(state.project.title && state.project.job_type && state.project.description && state.project.deadline && state.project.shoot_starts_at),
    true,
  ][state.step];

  return (
    <Frame>
      <ol className={styles.stepper} aria-label="Progress">
        {STEPS.map((label, i) => (
          <li key={label} data-state={i < state.step ? 'done' : i === state.step ? 'current' : 'next'} aria-current={i === state.step ? 'step' : undefined}>
            <span className={styles.stepDot}>{i < state.step ? <Check size={12} aria-hidden="true" /> : i + 1}</span>
            <span className={styles.stepLabel}>{label}</span>
          </li>
        ))}
      </ol>

      <div className={styles.sheet} key={state.step} data-animate>
        {state.step === 0 && (
          <StepTitle title="What kind of professional do you need?">
            <div className={styles.choiceGrid}>
              {options.data.groups.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  className={styles.choiceCard}
                  data-selected={state.group === g.key || undefined}
                  onClick={() => {
                    // A new category starts a new selection.
                    setState((s) => ({ ...s, group: g.key, role: '', specialization: '', selected: s.group === g.key ? s.selected : [], step: 1 }));
                  }}
                >
                  <span className={styles.choiceIcon}>{GROUP_ICON[g.key]}</span>
                  <span className={styles.choiceTitle}>{g.label}</span>
                  <span className={styles.choiceText}>{GROUP_TEXT[g.key]}</span>
                  <ArrowRight size={18} className={styles.choiceArrow} aria-hidden="true" />
                </button>
              ))}
            </div>
          </StepTitle>
        )}

        {state.step === 1 && group && (
          <StepTitle title={`Which ${group.label.toLowerCase()}?`}>
            {group.roles.length > 1 && (
              <div className={styles.chips} role="group" aria-label="Profession">
                {[{ value: '', label: 'All' }, ...group.roles].map((r) => (
                  <button key={r.value} type="button" aria-pressed={state.role === r.value} onClick={() => set({ role: r.value, specialization: '' })}>
                    {r.label}
                  </button>
                ))}
              </div>
            )}
            <div className={styles.choiceGrid} data-compact>
              {[{ value: '', label: `Any ${state.group === 'events' ? 'event or production' : 'specialization'}`, role: '' }, ...group.specializations]
                .filter((s) => !s.role || !state.role || s.role === state.role)
                .map((s) => (
                  <button
                    key={`${s.role}-${s.value}`}
                    type="button"
                    className={styles.choiceCard}
                    data-selected={state.specialization === s.value || undefined}
                    onClick={() => setState((st) => ({ ...st, specialization: s.value, role: s.role || st.role, step: 2 }))}
                  >
                    <span className={styles.choiceTitle}>{s.label}</span>
                    {s.role && <span className={styles.choiceText}>{group.roles.find((r) => r.value === s.role)?.label}</span>}
                  </button>
                ))}
            </div>
          </StepTitle>
        )}

        {state.step === 2 && state.group && (
          <Browse
            group={state.group}
            role={state.role}
            specialization={state.specialization}
            selected={state.selected}
            onToggle={toggle}
            onView={(id) => set({ viewing: id, step: 3 })}
          />
        )}

        {state.step === 3 && (
          <ProfileStep
            ids={state.viewing && !state.selected.some((s) => s.id === state.viewing) ? [state.viewing, ...state.selected.map((s) => s.id)] : state.selected.map((s) => s.id)}
            viewing={state.viewing ?? state.selected[0]?.id ?? null}
            selected={state.selected}
            onView={(id) => set({ viewing: id })}
            onToggle={toggle}
          />
        )}

        {state.step === 4 && (
          <StepTitle title="Your selection" lead="Everyone here receives your request. Add or remove people before continuing.">
            {state.selected.length === 0 ? (
              <Empty title="Nobody selected yet">Go back to browse and select at least one professional.</Empty>
            ) : (
              <ul className={styles.selectionList}>
                {state.selected.map((p) => (
                  <li key={p.id}>
                    <Avatar photo={p.photo} />
                    <span className={styles.grow}>
                      <strong>{p.name}</strong>
                      <span className={styles.sub}>{[p.role_label ?? p.role, p.city].filter(Boolean).join(' · ')}</span>
                    </span>
                    <button type="button" className={styles.secondary} onClick={() => set({ viewing: p.id, step: 3 })}>
                      Profile
                    </button>
                    <button type="button" className={styles.danger} onClick={() => toggle(p)}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className={styles.secondary} onClick={() => go(2)} disabled={!state.group}>
              Add more people
            </button>
          </StepTitle>
        )}

        {state.step === 5 && (
          <ProjectStep
            options={options.data}
            project={{ ...state.project, positions: Math.min(state.project.positions || 1, state.selected.length) || 1 }}
            max={state.selected.length}
            onChange={(project) => set({ project })}
          />
        )}

        {state.step === 6 && state.group && (
          <ReviewStep
            state={state}
            options={options.data}
            onEdit={go}
            onSubmitted={(result) => {
              setSubmitted(result);
              setState(START);
            }}
          />
        )}

        <div className={styles.wizardNav}>
          {state.step > 0 ? (
            <button type="button" className={styles.secondary} onClick={() => go(state.step - 1)}>
              <ArrowLeft size={16} aria-hidden="true" /> Back
            </button>
          ) : (
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                setState(START);
                navigate(PATHS.home);
              }}
            >
              Cancel
            </button>
          )}
          {state.step < 6 && (
            <button type="button" className={styles.primary} onClick={() => go(state.step + 1)} disabled={!canContinue}>
              Continue <ArrowRight size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </Frame>
  );
}

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className={community.pageStack}>
      <Link to={PATHS.home} className={community.backLink}>
        <ArrowLeft size={16} aria-hidden="true" /> Back to Hire Work
      </Link>
      <header className={community.sectionHead} data-tone="dark">
        <div>
          <p className={community.eyebrow}>01 · Find & Hire</p>
          <h1 className={community.sectionTitle}>Find & Hire</h1>
        </div>
      </header>
      {children}
    </div>
  );
}

function StepTitle({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <section className={styles.step} aria-labelledby="step-title">
      <h2 id="step-title" className={styles.stepTitle}>
        {title}
      </h2>
      {lead && <p className={styles.note}>{lead}</p>}
      {children}
    </section>
  );
}

function Avatar({ photo }: { photo: string | null }) {
  return photo ? <img src={photo} alt="" className={styles.avatar} /> : <span className={styles.avatar} aria-hidden="true" />;
}

function Browse({
  group,
  role,
  specialization,
  selected,
  onToggle,
  onView,
}: {
  group: HireGroup;
  role: string;
  specialization: string;
  selected: Selected[];
  onToggle: (p: Selected) => void;
  onView: (id: string) => void;
}) {
  const [search, setSearch] = useState({ q: '', city: '' });
  const query = useDebounced(search);
  const [page, setPage] = useState(1);
  const list = useLoad(
    () => hiringApi.professionals({ group, role, specialization, q: query.q, city: query.city, page }),
    [group, role, specialization, query.q, query.city, page],
  );
  const chosen = new Set(selected.map((s) => s.id));
  return (
    <StepTitle title="Available professionals" lead={`${selected.length} selected. Open a profile to see their portfolio and availability.`}>
      <div className={styles.searchRow}>
        <label className={styles.field}>
          <span>Name</span>
          <input value={search.q} onChange={(e) => { setSearch((s) => ({ ...s, q: e.target.value })); setPage(1); }} />
        </label>
        <label className={styles.field}>
          <span>City</span>
          <input value={search.city} onChange={(e) => { setSearch((s) => ({ ...s, city: e.target.value })); setPage(1); }} />
        </label>
      </div>
      {list.error ? (
        <LoadFailed message={list.error} onRetry={list.retry} />
      ) : !list.data ? (
        <Loading label="Loading professionals…" />
      ) : list.data.results.length === 0 ? (
        <Empty title="Nobody matches yet">Only professionals with a published profile appear. Try another specialization or city.</Empty>
      ) : (
        <>
          <ul className={styles.proGrid}>
            {list.data.results.map((p) => (
              <li key={p.id} className={styles.proCard} data-selected={chosen.has(p.id) || undefined}>
                <Avatar photo={p.photo} />
                <strong>{p.name}</strong>
                <span className={styles.sub}>{[p.role_label, p.city].filter(Boolean).join(' · ')}</span>
                {p.specializations.length > 0 && <span className={styles.sub}>{p.specializations.slice(0, 3).join(', ')}</span>}
                {p.availability_label && <span className={styles.availability}>{p.availability_label}</span>}
                <span className={styles.actions}>
                  <button type="button" className={styles.secondary} onClick={() => onView(p.id)}>
                    View profile
                  </button>
                  <button type="button" className={chosen.has(p.id) ? styles.primary : styles.secondary} aria-pressed={chosen.has(p.id)} onClick={() => onToggle(p)}>
                    {chosen.has(p.id) ? 'Selected' : 'Select'}
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {(page > 1 || list.data.has_next) && (
            <div className={styles.actions}>
              <button type="button" className={styles.secondary} disabled={page === 1} onClick={() => setPage(page - 1)}>
                Previous
              </button>
              <button type="button" className={styles.secondary} disabled={!list.data.has_next} onClick={() => setPage(page + 1)}>
                Next
              </button>
            </div>
          )}
        </>
      )}
    </StepTitle>
  );
}

function ProfileStep({
  ids,
  viewing,
  selected,
  onView,
  onToggle,
}: {
  ids: string[];
  viewing: string | null;
  selected: Selected[];
  onView: (id: string) => void;
  onToggle: (p: Selected) => void;
}) {
  const profile = useLoad(() => (viewing ? dashboardApi.publicProfile(viewing) : Promise.resolve(null)), [viewing]);
  if (!viewing) return <Empty title="No profile open">Go back and open a profile, or select someone first.</Empty>;
  const index = ids.indexOf(viewing);
  const isSelected = selected.some((s) => s.id === viewing);
  const p = profile.data;
  return (
    <StepTitle title="Profile">
      <div className={styles.actions}>
        {ids.length > 1 && (
          <>
            <button type="button" className={styles.secondary} disabled={index <= 0} onClick={() => onView(ids[index - 1])}>
              Previous
            </button>
            <button type="button" className={styles.secondary} disabled={index >= ids.length - 1} onClick={() => onView(ids[index + 1])}>
              Next
            </button>
          </>
        )}
        {p && (
          <button
            type="button"
            className={isSelected ? styles.secondary : styles.primary}
            onClick={() =>
              onToggle({ id: viewing, name: p.name, role: p.role, photo: p.profile_photo?.url ?? null, city: p.city })
            }
          >
            {isSelected ? 'Remove from selection' : 'Select this professional'}
          </button>
        )}
      </div>
      {profile.status === 404 ? (
        <Empty title="This profile is no longer published" />
      ) : profile.error ? (
        <LoadFailed message={profile.error} onRetry={profile.retry} />
      ) : !p ? (
        <Loading label="Loading profile…" />
      ) : (
        <div className={styles.profileFrame}>
          <PublicProfileView profile={p} />
        </div>
      )}
    </StepTitle>
  );
}

function ProjectStep({ options, project, max, onChange }: { options: HireOptions; project: Project; max: number; onChange: (p: Project) => void }) {
  const set = <K extends keyof Project>(key: K, value: Project[K]) => onChange({ ...project, [key]: value });
  const startsIn = project.shoot_starts_at ? new Date(project.shoot_starts_at).getTime() - Date.now() : NaN;
  const urgentAllowed = startsIn > 0 && startsIn <= URGENT_MS;
  useEffect(() => {
    if (project.pricing === 'urgent' && !urgentAllowed) onChange({ ...project, pricing: 'standard' });
  }, [urgentAllowed, project, onChange]);
  return (
    <StepTitle title="Project details" lead="What, when, where and for how much. Professionals see these details with your request.">
      <div className={styles.formGrid}>
        <Field label="Project title" wide>
          <input required maxLength={140} value={project.title} onChange={(e) => set('title', e.target.value)} />
        </Field>
        <Field label="Type of work">
          <select required value={project.job_type} onChange={(e) => set('job_type', e.target.value)}>
            <option value="">Choose…</option>
            {options.job_types.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label={`People to hire (of ${max} selected)`}>
          <input type="number" min={1} max={max} value={project.positions} onChange={(e) => set('positions', Math.max(1, Math.min(max, Number(e.target.value) || 1)))} />
        </Field>
        <Field label="Description" wide>
          <textarea required rows={4} maxLength={4000} value={project.description} onChange={(e) => set('description', e.target.value)} />
        </Field>
        <Field label="Requirements and conditions (optional)" wide>
          <textarea rows={3} maxLength={2000} value={project.requirements} onChange={(e) => set('requirements', e.target.value)} />
        </Field>
        <Field label="Starts">
          <input type="datetime-local" required value={project.shoot_starts_at} onChange={(e) => set('shoot_starts_at', e.target.value)} />
        </Field>
        <Field label="Ends (optional)">
          <input type="datetime-local" value={project.shoot_ends_at} onChange={(e) => set('shoot_ends_at', e.target.value)} />
        </Field>
        <Field label="City">
          <input maxLength={100} value={project.city} onChange={(e) => set('city', e.target.value)} />
        </Field>
        <Field label="Country">
          <select value={project.country} onChange={(e) => set('country', e.target.value)}>
            <option value="">Choose…</option>
            {COUNTRIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Answer by" wide>
          <input type="datetime-local" required value={project.deadline} onChange={(e) => set('deadline', e.target.value)} />
        </Field>
      </div>
      <div className={styles.choiceGrid} data-compact role="radiogroup" aria-label="Price type">
        <label className={styles.choiceCard} data-selected={project.pricing === 'standard' || undefined}>
          <input type="radio" name="pricing" checked={project.pricing === 'standard'} onChange={() => set('pricing', 'standard')} className={styles.srOnly} />
          <span className={styles.choiceTitle}>Standard — negotiable price</span>
          <span className={styles.choiceText}>They accept your price or negotiate; you can counter twice.</span>
        </label>
        <label className={styles.choiceCard} data-selected={project.pricing === 'urgent' || undefined} data-disabled={!urgentAllowed || undefined}>
          <input type="radio" name="pricing" checked={project.pricing === 'urgent'} disabled={!urgentAllowed} onChange={() => set('pricing', 'urgent')} className={styles.srOnly} />
          <span className={styles.choiceTitle}>Urgent — fixed price</span>
          <span className={styles.choiceText}>
            {urgentAllowed ? 'Starts within 72 hours: they accept and apply, or decline.' : 'Available when the work starts within the next 72 hours.'}
          </span>
        </label>
      </div>
      <div className={styles.formGrid}>
        <Field label={project.pricing === 'urgent' ? 'Fixed price' : 'Proposed payment'}>
          <input type="number" min="0.01" step="0.01" inputMode="decimal" required value={project.budget_amount} onChange={(e) => set('budget_amount', e.target.value)} />
        </Field>
        <Field label="Currency">
          <select value={project.currency} onChange={(e) => set('currency', e.target.value)}>
            {options.currencies.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Paid">
          <select value={project.budget_unit} onChange={(e) => set('budget_unit', e.target.value)}>
            {options.budget_units.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </StepTitle>
  );
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={styles.field} data-wide={wide || undefined}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function ReviewStep({
  state,
  options,
  onEdit,
  onSubmitted,
}: {
  state: WizardState;
  options: HireOptions;
  onEdit: (step: number) => void;
  onSubmitted: (result: { job_id: string; invited: number }) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const p = state.project;
  const group = options.groups.find((g) => g.key === state.group)!;
  const spec = useMemo(() => group.specializations.find((s) => s.value === state.specialization)?.label, [group, state.specialization]);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const iso = (v: string) => (v ? new Date(v).toISOString() : null);
      onSubmitted(
        await hiringApi.sendRequest({
          group: state.group,
          professional_ids: state.selected.map((s) => s.id),
          title: p.title.trim(),
          job_type: p.job_type,
          description: p.description.trim(),
          requirements: p.requirements.trim(),
          city: p.city.trim(),
          country: p.country,
          shoot_starts_at: iso(p.shoot_starts_at),
          shoot_ends_at: iso(p.shoot_ends_at),
          deadline: iso(p.deadline),
          budget_amount: p.budget_amount || null,
          currency: p.currency,
          budget_unit: p.budget_unit,
          pricing: p.pricing,
          positions: Math.min(p.positions, state.selected.length),
        }),
      );
    } catch (err) {
      setError(err instanceof ApiError ? Object.values(err.fields)[0] || err.message : 'Could not send the request. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const unitLabel = options.budget_units.find((u) => u.value === p.budget_unit)?.label ?? '';
  return (
    <StepTitle title="Review and send">
      <dl className={styles.review}>
        <Row label="Category" onEdit={() => onEdit(0)}>
          {group.label}
          {spec && ` · ${spec}`}
        </Row>
        <Row label="Professionals" onEdit={() => onEdit(4)}>
          {state.selected.map((s) => s.name).join(', ')}
        </Row>
        <Row label="Project" onEdit={() => onEdit(5)}>
          {p.title} · {options.job_types.find((t) => t.value === p.job_type)?.label}
        </Row>
        <Row label="When" onEdit={() => onEdit(5)}>
          {p.shoot_starts_at ? formatDateTime(new Date(p.shoot_starts_at).toISOString()) : '—'}
          {p.shoot_ends_at && ` – ${formatDateTime(new Date(p.shoot_ends_at).toISOString())}`}
        </Row>
        <Row label="Where" onEdit={() => onEdit(5)}>
          {[p.city, COUNTRIES.find((c) => c.value === p.country)?.label].filter(Boolean).join(', ') || '—'}
        </Row>
        <Row label={p.pricing === 'urgent' ? 'Fixed price' : 'Proposed payment'} onEdit={() => onEdit(5)}>
          {p.budget_amount ? `${money(p.budget_amount, p.currency)} ${p.budget_unit === 'total' ? '' : unitLabel}` : 'Not set'}
          {p.pricing === 'urgent' && ' · urgent, non-negotiable'}
        </Row>
        <Row label="Hiring" onEdit={() => onEdit(5)}>
          {Math.min(p.positions, state.selected.length)} of {state.selected.length} invited
        </Row>
      </dl>
      <p className={styles.disclaimer}>
        Each professional gets a private request. {NO_GUARANTEE.replace('The Client retains', 'You retain')}
      </p>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={submit} disabled={busy}>
          {busy ? 'Sending…' : 'Send hiring request'}
        </button>
      </div>
    </StepTitle>
  );
}

function Row({ label, onEdit, children }: { label: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
      <button type="button" className={styles.link} onClick={onEdit} aria-label={`Change ${label.toLowerCase()}`}>
        Change
      </button>
    </div>
  );
}
