import { ArrowRight, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { LoadFailed, Loading } from '@/features/community/components/States';
import { formatDay } from '@/features/community/format';
import { useLoad } from '@/features/community/useLoad';
import { ApiError } from '@/features/registration/api';
import { PATHS } from '@/routes/paths';
import { agencyApi } from '../api';
import { PRIORITY_LABEL, STATUS_LABEL } from '../labels';
import type { TaskPriority, TaskStatus, TeamTask } from '../types';
import styles from '../Agency.module.css';

const SHOWN = 6;


/**
 * The role's To-Do list on the dashboard: open tasks assigned to me, to my
 * role, or shared with me (the server decides). Quick add creates a task for
 * oneself; assigning work to others happens on the Tasks page.
 */
export function TodoCard({ number, title, refreshKey }: { number: string; title: string; refreshKey: string }) {
  const tasks = useLoad(() => agencyApi.tasks({ scope: 'mine', status: 'open', size: SHOWN }), [refreshKey]);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: '', priority: 'medium' as TaskPriority, due_date: '' });
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      tasks.retry();
    } catch (err) {
      setError(err instanceof ApiError ? Object.values(err.fields)[0] || err.message : 'Something went wrong. Try again.');
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!draft.title.trim()) return;
    setBusy(true);
    await run(() =>
      agencyApi.addTask({ title: draft.title.trim(), priority: draft.priority, due_date: draft.due_date || null }),
    );
    setDraft({ title: '', priority: 'medium', due_date: '' });
    setBusy(false);
  }

  const page = tasks.data;

  return (
    <article className={`${styles.card} ${styles.glassCard} ${styles.todoCard}`} aria-labelledby="todo-title">
      <header className={styles.cardHead}>
        <span className={styles.cardNumber}>{number}</span>
        <h3 id="todo-title" className={styles.cardTitle}>
          {title}
        </h3>
        <Link to={PATHS.agencyTasks} className={styles.todoAll}>
          All tasks <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </header>

      <form className={styles.todoAdd} onSubmit={add} aria-label="Add a task for yourself">
        <label className={styles.srOnly} htmlFor="todo-new">
          New task
        </label>
        <input
          id="todo-new"
          placeholder="Add a task…"
          maxLength={140}
          value={draft.title}
          onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
        />
        <label className={styles.srOnly} htmlFor="todo-priority">
          Priority
        </label>
        <select
          id="todo-priority"
          value={draft.priority}
          onChange={(e) => setDraft((d) => ({ ...d, priority: e.target.value as TaskPriority }))}
        >
          {(Object.keys(PRIORITY_LABEL) as TaskPriority[]).map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </select>
        <label className={styles.srOnly} htmlFor="todo-due">
          Due date
        </label>
        <input id="todo-due" type="date" value={draft.due_date} onChange={(e) => setDraft((d) => ({ ...d, due_date: e.target.value }))} />
        <button type="submit" disabled={busy || !draft.title.trim()} aria-label="Add task">
          <Plus size={16} aria-hidden="true" />
        </button>
      </form>

      {error && (
        <p className={styles.todoError} role="alert">
          {error}
        </p>
      )}

      {tasks.error && !page ? (
        <LoadFailed message={tasks.error} onRetry={tasks.retry} />
      ) : !page ? (
        <Loading label="Loading tasks…" />
      ) : page.results.length === 0 ? (
        <p className={styles.cardEmpty}>Nothing on your list. Tasks assigned to you or your role appear here.</p>
      ) : (
        <ul className={styles.todoList}>
          {page.results.map((t) => (
            <TodoItem key={t.id} task={t} onChange={(changes) => run(() => agencyApi.updateTask(t.id, changes))} />
          ))}
        </ul>
      )}
      {page && page.count > page.results.length && (
        <Link to={PATHS.agencyTasks} className={styles.more}>
          +{page.count - page.results.length} more open
        </Link>
      )}
    </article>
  );
}

function TodoItem({ task, onChange }: { task: TeamTask; onChange: (changes: { status: TaskStatus }) => void }) {
  const done = task.status === 'completed';
  return (
    <li className={styles.todoItem}>
      <input
        type="checkbox"
        checked={done}
        aria-label={`Mark “${task.title}” as ${done ? 'not done' : 'done'}`}
        onChange={(e) => onChange({ status: e.target.checked ? 'completed' : 'todo' })}
      />
      <span className={styles.todoText}>
        <span className={done ? styles.done : undefined}>{task.title}</span>
        <span className={styles.todoMeta}>
          <span className={styles.priority} data-priority={task.priority}>
            {PRIORITY_LABEL[task.priority]}
          </span>
          {task.is_overdue ? (
            <span className={styles.warnText}>Overdue · {formatDay(task.due_date!)}</span>
          ) : (
            task.due_date && <span>Due {formatDay(task.due_date)}</span>
          )}
          {task.related && <span>{task.related.label}</span>}
          {!task.member_id && task.assigned_role_label && <span>{task.assigned_role_label}s</span>}
        </span>
      </span>
      <label className={styles.srOnly} htmlFor={`st-${task.id}`}>
        Status of {task.title}
      </label>
      <select id={`st-${task.id}`} className={styles.todoStatus} value={task.status} onChange={(e) => onChange({ status: e.target.value as TaskStatus })}>
        {(Object.keys(STATUS_LABEL) as TaskStatus[]).map((s) => (
          <option key={s} value={s}>
            {STATUS_LABEL[s]}
          </option>
        ))}
      </select>
    </li>
  );
}
