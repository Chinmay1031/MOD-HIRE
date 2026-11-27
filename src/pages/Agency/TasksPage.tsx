import { useMemo, useState } from 'react';
import { agencyApi } from '@/features/agency/api';
import { AgencyPage } from '@/features/agency/components/AgencyPage';
import { RecordForm, StatusBadge, Tabs } from '@/features/agency/components/forms';
import { useAction, type FieldSpec } from '@/features/agency/formUtils';
import { PRIORITY_LABEL, STATUS_LABEL } from '@/features/agency/labels';
import type { AgencyOptions, MemberBrief, TaskStatus, TeamTask } from '@/features/agency/types';
import { useCommunity } from '@/features/community/context';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { formatDay } from '@/features/community/format';
import type { Choice } from '@/features/community/types';
import { useLoad } from '@/features/community/useLoad';
import { Pager } from './HiringPage';
import styles from '@/features/agency/Agency.module.css';

type Scope = 'mine' | 'all';
const STATUS_FILTERS: Choice[] = [
  { value: 'open', label: 'Open' },
  { value: 'todo', label: 'To do' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'completed', label: 'Completed' },
  { value: '', label: 'All' },
];

/**
 * /agency/tasks — the one task system every role uses. "Mine" is the role's
 * To-Do list; "Everything I can see" adds tasks I created (and, for roles
 * allowed to, every task in the agency). The server applies the filtering.
 */
export function TasksPage() {
  const { can } = useCommunity();
  const canAssign = can(['tasks.assign']);
  const [scope, setScope] = useState<Scope>('mine');
  const [status, setStatus] = useState('open');
  const [priority, setPriority] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const run = useAction(setError);

  const tasks = useLoad(() => agencyApi.tasks({ scope, status, priority, page, size: 25 }), [scope, status, priority, page]);
  const options = useLoad(() => agencyApi.options(), []);
  const people = useLoad(() => (canAssign ? agencyApi.people() : Promise.resolve([] as MemberBrief[])), [canAssign]);

  const related = useRelatedChoices();
  const fields = useTaskFields(options.data, people.data ?? [], canAssign, related);

  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <AgencyPage
      id="tasks-title"
      eyebrow="Tasks"
      title="Tasks"
      lead="One list for the whole agency. You see what is assigned to you, your role, or shared with you."
    >
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}

      <section className={styles.block} aria-labelledby="new-task-title">
        <h2 id="new-task-title" className={styles.blockTitle}>
          New task
        </h2>
        {!canAssign && <p className={styles.note}>Your role creates tasks for yourself. A manager can assign work to you.</p>}
        {fields && (
          <RecordForm
            label="New task"
            fields={fields}
            initial={{ priority: 'medium', status: 'todo' }}
            submitLabel="Add task"
            onSubmit={async (body) => {
              await agencyApi.addTask(clean(body));
              tasks.retry();
            }}
          />
        )}
      </section>

      <section className={styles.block} aria-labelledby="task-list-title">
        <h2 id="task-list-title" className={styles.blockTitle}>
          {scope === 'mine' ? 'My To-Do list' : 'Every task I can see'}
        </h2>
        <Tabs
          label="Whose tasks"
          tabs={[
            { key: 'mine', label: 'Mine' },
            { key: 'all', label: can(['tasks.view_all']) ? 'Whole agency' : 'Everything I can see' },
          ]}
          value={scope}
          onChange={(s) => reset(() => setScope(s))}
        />
        <div className={styles.filters} role="group" aria-label="Filters">
          <label className={styles.control}>
            Status
            <select value={status} onChange={(e) => reset(() => setStatus(e.target.value))}>
              {STATUS_FILTERS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.control}>
            Priority
            <select value={priority} onChange={(e) => reset(() => setPriority(e.target.value))}>
              <option value="">Any</option>
              {Object.entries(PRIORITY_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${scope}`}>
          {tasks.error ? (
            <LoadFailed message={tasks.error} onRetry={tasks.retry} />
          ) : !tasks.data ? (
            <Loading label="Loading tasks…" />
          ) : tasks.data.results.length === 0 ? (
            <Empty title="No tasks here">Change the filters, or add a task above.</Empty>
          ) : (
            <>
              <p className={styles.note}>
                {tasks.data.count} {tasks.data.count === 1 ? 'task' : 'tasks'}
              </p>
              <ul className={styles.list}>
                {tasks.data.results.map((t) => (
                  <li key={t.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <TaskRow
                      task={t}
                      editing={editing === t.id}
                      onEdit={() => setEditing(editing === t.id ? null : t.id)}
                      onStatus={(s) => run(() => agencyApi.updateTask(t.id, { status: s }), tasks.retry)}
                      onProgress={(p) => run(() => agencyApi.updateTask(t.id, { progress: p, status: p >= 100 ? 'completed' : t.status === 'todo' && p > 0 ? 'in_progress' : t.status }), tasks.retry)}
                      onDelete={() => {
                        if (window.confirm(`Delete “${t.title}”?`)) run(() => agencyApi.removeTask(t.id), tasks.retry);
                      }}
                    />
                    {editing === t.id && fields && (
                      <div className={styles.editPanel}>
                        <RecordForm
                          label={`Edit ${t.title}`}
                          fields={fields}
                          initial={t as unknown as Record<string, unknown>}
                          editing
                          submitLabel="Save"
                          onCancel={() => setEditing(null)}
                          onSubmit={async (body) => {
                            await agencyApi.updateTask(t.id, clean(body, canAssign));
                            setEditing(null);
                            tasks.retry();
                          }}
                        />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <Pager page={page} hasNext={tasks.data.has_next} onPage={setPage} />
            </>
          )}
        </div>
      </section>
    </AgencyPage>
  );
}

/** Empty choices are "not set"; people without tasks.assign never send assignment fields. */
function clean(body: Record<string, unknown>, canAssign = true) {
  const out: Record<string, unknown> = { ...body };
  for (const key of ['member_id', 'assigned_role']) if (out[key] === null) out[key] = key === 'assigned_role' ? '' : null;
  if (!canAssign) {
    delete out.member_id;
    delete out.assigned_role;
    delete out.shared_with_ids;
  }
  if (typeof out.progress === 'string') out.progress = Number(out.progress) || 0;
  return out;
}

interface RelatedChoices {
  bookings: Choice[];
  events: Choice[];
  productions: Choice[];
  castings: Choice[];
  talent: Choice[];
}

const none = <T,>() => Promise.resolve({ results: [] as T[] });

/** What a task can be linked to: only kinds of records this role can see. */
function useRelatedChoices(): RelatedChoices {
  const { can } = useCommunity();
  const bookings = can(['bookings.view']);
  const events = can(['events.view']);
  const productions = can(['productions.view']);
  const castings = can(['castings.view']);
  const talent = can(['talent.view']);
  const b = useLoad(() => (bookings ? agencyApi.assignments({ state: 'upcoming', group: 'all' }) : none<{ id: string; title: string; talent: { name: string } }>()), [bookings]);
  const w = useLoad(() => (bookings ? agencyApi.assignments({ state: 'working', group: 'all' }) : none<{ id: string; title: string; talent: { name: string } }>()), [bookings]);
  const e = useLoad(() => (events ? agencyApi.events.list({ when: 'upcoming' }) : none<{ id: string; title: string }>()), [events]);
  const p = useLoad(() => (productions ? agencyApi.productions.list() : none<{ id: string; title: string }>()), [productions]);
  const c = useLoad(() => (castings ? agencyApi.castings.list() : none<{ id: string; title: string }>()), [castings]);
  const tm = useLoad(() => (talent ? agencyApi.talent({ group: 'models', scope: 'roster', size: 48 }) : none<{ id: string; name: string }>()), [talent]);
  const tc = useLoad(() => (talent ? agencyApi.talent({ group: 'creatives', scope: 'roster', size: 48 }) : none<{ id: string; name: string }>()), [talent]);
  return useMemo(
    () => ({
      bookings: [...(w.data?.results ?? []), ...(b.data?.results ?? [])].map((a) => ({ value: a.id, label: `${a.title} · ${a.talent.name}` })),
      events: (e.data?.results ?? []).map((x) => ({ value: x.id, label: x.title })),
      productions: (p.data?.results ?? []).map((x) => ({ value: x.id, label: x.title })),
      castings: (c.data?.results ?? []).map((x) => ({ value: x.id, label: x.title })),
      talent: [...(tm.data?.results ?? []), ...(tc.data?.results ?? [])].map((x) => ({ value: x.id, label: x.name })),
    }),
    [b.data, w.data, e.data, p.data, c.data, tm.data, tc.data],
  );
}

function useTaskFields(
  options: AgencyOptions | undefined,
  people: MemberBrief[],
  canAssign: boolean,
  related: RelatedChoices,
): FieldSpec[] | null {
  return useMemo(() => {
    if (!options) return null;
    const relatedFields: FieldSpec[] = (
      [
        ['related_assignment_id', 'Related booking', related.bookings],
        ['related_event_id', 'Related event', related.events],
        ['related_production_id', 'Related production', related.productions],
        ['related_casting_id', 'Related casting', related.castings],
        ['related_talent_id', 'Related talent', related.talent],
      ] as [string, string, Choice[]][]
    )
      .filter(([, , choices]) => choices.length > 0)
      .map(([name, label, choices]) => ({ name, label, kind: 'select', blank: 'None', options: choices }));
    const memberChoices = people.map((p) => ({ value: p.id, label: `${p.name} · ${p.roles.map((r) => r.label).join(', ')}` }));
    const base: FieldSpec[] = [
      { name: 'title', label: 'Task', kind: 'text', required: true, wide: true, max: 140 },
      { name: 'description', label: 'Description', kind: 'textarea', max: 2000 },
      { name: 'priority', label: 'Priority', kind: 'select', required: true, options: options.task_priorities },
      { name: 'status', label: 'Status', kind: 'select', required: true, options: options.task_statuses },
      { name: 'due_date', label: 'Due date', kind: 'date' },
      { name: 'department', label: 'Department', kind: 'text', max: 80 },
      ...relatedFields,
    ];
    if (!canAssign) return base;
    return [
      ...base,
      { name: 'member_id', label: 'Assign to a person', kind: 'select', blank: 'Nobody in particular', options: memberChoices },
      { name: 'assigned_role', label: 'Or to everyone in a role', kind: 'select', blank: 'No role', options: options.team_roles },
      { name: 'shared_with_ids', label: 'Also share with', kind: 'multi', options: memberChoices },
    ];
  }, [options, people, canAssign, related]);
}

function TaskRow({
  task,
  editing,
  onEdit,
  onStatus,
  onProgress,
  onDelete,
}: {
  task: TeamTask;
  editing: boolean;
  onEdit: () => void;
  onStatus: (status: TaskStatus) => void;
  onProgress: (progress: number) => void;
  onDelete: () => void;
}) {
  const assignee = task.member_name || (task.assigned_role_label ? `All ${task.assigned_role_label}s` : 'Nobody in particular');
  return (
    <div className={styles.block} style={{ gap: 'var(--space-2)' }}>
      <div className={styles.recordHead}>
        <strong className={task.is_done ? styles.done : undefined}>{task.title}</strong>
        <span className={styles.actions}>
          <span className={styles.priority} data-priority={task.priority}>
            {PRIORITY_LABEL[task.priority]}
          </span>
          {task.is_overdue && <StatusBadge label="Overdue" tone="warn" />}
          <label className={styles.srOnly} htmlFor={`status-${task.id}`}>
            Status
          </label>
          <select id={`status-${task.id}`} className={styles.inlineSelect} value={task.status} onChange={(e) => onStatus(e.target.value as TaskStatus)}>
            {(Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <label className={styles.srOnly} htmlFor={`progress-${task.id}`}>
            Progress
          </label>
          <select id={`progress-${task.id}`} className={styles.inlineSelect} value={String(Math.round(task.progress / 25) * 25)} onChange={(e) => onProgress(Number(e.target.value))}>
            {[0, 25, 50, 75, 100].map((p) => (
              <option key={p} value={p}>
                {p}%
              </option>
            ))}
          </select>
          {task.can_edit && (
            <>
              <button type="button" className={styles.textButton} onClick={onEdit} aria-expanded={editing}>
                {editing ? 'Close' : 'Edit'}
              </button>
              <button type="button" className={styles.textButton} data-tone="danger" onClick={onDelete}>
                Delete
              </button>
            </>
          )}
        </span>
      </div>
      <span className={styles.recordMeta}>
        <span>{assignee}</span>
        {task.department && <span>{task.department}</span>}
        {task.due_date && <span>Due {formatDay(task.due_date)}</span>}
        {task.related && (
          <span>
            {task.related.kind[0].toUpperCase() + task.related.kind.slice(1)}: {task.related.label}
          </span>
        )}
        <span>By {task.created_by_name}</span>
        {task.completed_at && <span>Completed {formatDay(task.completed_at.slice(0, 10))}</span>}
      </span>
      {task.description && <p className={styles.note}>{task.description}</p>}
      <span className={styles.progress} role="img" aria-label={`${task.progress}% done`} style={{ width: '100%', maxWidth: '18rem' }}>
        <span style={{ width: `${task.progress}%` }} />
      </span>
    </div>
  );
}
