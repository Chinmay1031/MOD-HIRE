import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { agencyApi } from '@/features/agency/api';
import { AgencyPage } from '@/features/agency/components/AgencyPage';
import { FinanceBars } from '@/features/agency/components/FinanceBars';
import { RecordForm, StatusBadge, Tabs } from '@/features/agency/components/forms';
import { labelOf, useAction, type FieldSpec } from '@/features/agency/formUtils';
import { isoDay, money, monthLabel } from '@/features/agency/format';
import type { AgencyOptions, FinanceTotals, Invoice } from '@/features/agency/types';
import { useCommunity } from '@/features/community/context';
import { Empty, Loading, LoadFailed } from '@/features/community/components/States';
import { formatDay } from '@/features/community/format';
import { useLoad } from '@/features/community/useLoad';
import styles from '@/features/agency/Agency.module.css';

type Tab = 'overview' | 'invoices' | 'expenses';
const TABS: { key: Tab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'invoices', label: 'Invoices' },
  { key: 'expenses', label: 'Expenses' },
];

/** /agency/finance — figures computed from the invoices and expenses the agency records. */
export function FinancePage() {
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'overview') as Tab;
  const options = useLoad(() => agencyApi.options(), []);
  return (
    <AgencyPage
      id="finance-title"
      eyebrow="Finance"
      title="Finance"
      lead="Revenue, expenses, invoices and payments. Every figure comes from what you record here, per currency."
      permission={['finance.view']}
    >
      <Tabs label="Show" tabs={TABS} value={tab} onChange={(t) => setParams({ tab: t }, { replace: true })} />
      <div id="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className={styles.block}>
        {!options.data ? (
          <Loading label="Loading…" />
        ) : tab === 'overview' ? (
          <Overview />
        ) : tab === 'invoices' ? (
          <Invoices options={options.data} />
        ) : (
          <Expenses options={options.data} />
        )}
      </div>
    </AgencyPage>
  );
}

function Totals({ title, rows }: { title: string; rows: FinanceTotals[] }) {
  return (
    <div className={styles.stat}>
      <span className={styles.kicker}>{title}</span>
      {rows.length === 0 ? (
        <span className={styles.statValue} data-missing>
          Nothing recorded
        </span>
      ) : (
        rows.map((r) => (
          <span key={r.currency} className={styles.note} style={{ color: 'var(--color-text)' }}>
            <strong className={styles.statValue}>{money(r.profit, r.currency)}</strong>
            <br />
            In {money(r.revenue, r.currency)} · out {money(r.expenses, r.currency)}
          </span>
        ))
      )}
    </div>
  );
}

function Overview() {
  const data = useLoad(() => agencyApi.finance(), []);
  if (data.error) return <LoadFailed message={data.error} onRetry={data.retry} />;
  if (!data.data) return <Loading label="Loading figures…" />;
  const d = data.data;
  const open = (label: string, o: typeof d.open.receivable) => (
    <div className={styles.stat}>
      <span className={styles.kicker}>{label}</span>
      <span className={styles.statValue}>{o.count} open</span>
      <span className={styles.note}>
        {o.amounts.length ? o.amounts.map((a) => money(a.amount, a.currency)).join(' · ') : 'Nothing outstanding'}
        {o.overdue > 0 && (
          <>
            <br />
            <strong className={styles.warnText}>
              {o.overdue} overdue: {o.overdue_amounts.map((a) => money(a.amount, a.currency)).join(' · ')}
            </strong>
          </>
        )}
      </span>
    </div>
  );
  return (
    <>
      <section className={styles.block} aria-labelledby="profit-title">
        <h2 id="profit-title" className={styles.blockTitle}>
          Profit (money in − money out)
        </h2>
        <div className={styles.stats}>
          <Totals title="This month" rows={d.this_month} />
          <Totals title="Last month" rows={d.last_month} />
          <Totals title="Year to date" rows={d.year_to_date} />
          <div className={styles.stat}>
            <span className={styles.kicker}>Net recorded, all time</span>
            {d.net_recorded.length === 0 ? (
              <span className={styles.statValue} data-missing>
                Nothing recorded
              </span>
            ) : (
              d.net_recorded.map((n) => (
                <span key={n.currency} className={styles.statValue}>
                  {money(n.amount, n.currency)}
                </span>
              ))
            )}
          </div>
        </div>
        <p className={styles.note}>
          Money in is invoices to clients marked paid; money out is expenses plus invoices you paid. No bank or payment
          provider is connected, so these are not bank balances.
        </p>
      </section>

      <section className={styles.block} aria-labelledby="open-title">
        <h2 id="open-title" className={styles.blockTitle}>
          Pending payments
        </h2>
        <div className={styles.stats}>
          {open('Clients owe you', d.open.receivable)}
          {open('You owe', d.open.payable)}
          <div className={styles.stat}>
            <span className={styles.kicker}>Invoices</span>
            <span className={styles.note}>
              {d.counts.draft} draft · {d.counts.sent} sent · {d.counts.paid} paid
            </span>
          </div>
        </div>
      </section>

      <section className={styles.block} aria-labelledby="monthly-title">
        <h2 id="monthly-title" className={styles.blockTitle}>
          Last 12 months · {d.monthly.currency}
        </h2>
        <FinanceBars data={d.monthly} />
        {/* The text view of the chart. */}
        <details>
          <summary className={styles.note}>Show as a table</summary>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <caption className={styles.srOnly}>Revenue and expenses per month</caption>
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col" className={styles.num}>Revenue</th>
                  <th scope="col" className={styles.num}>Expenses</th>
                  <th scope="col" className={styles.num}>Profit</th>
                </tr>
              </thead>
              <tbody>
                {d.monthly.months.map((m) => (
                  <tr key={m.month}>
                    <td>{monthLabel(m.month, true)}</td>
                    <td className={styles.num}>{money(m.revenue, d.monthly.currency)}</td>
                    <td className={styles.num}>{money(m.expenses, d.monthly.currency)}</td>
                    <td className={styles.num}>{money(m.profit, d.monthly.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </>
  );
}

const INVOICE_TONE: Record<Invoice['status'], 'live' | 'warn' | 'off' | undefined> = { draft: undefined, sent: 'warn', paid: 'live', void: 'off' };

function Invoices({ options }: { options: AgencyOptions }) {
  const { can } = useCommunity();
  const canManage = can(['finance.manage']);
  const [direction, setDirection] = useState('');
  const [status, setStatus] = useState('');
  const rows = useLoad(() => agencyApi.invoices.list({ direction, status }), [direction, status]);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useAction(setError);
  const fields: FieldSpec[] = [
    { name: 'direction', label: 'Type', kind: 'select', required: true, options: options.invoice_directions },
    { name: 'number', label: 'Invoice number', kind: 'text', required: true, max: 40 },
    { name: 'counterparty', label: 'Client or supplier', kind: 'text', required: true, max: 120 },
    { name: 'issue_date', label: 'Issued', kind: 'date', required: true },
    { name: 'due_date', label: 'Due', kind: 'date', required: true },
    { name: 'amount', label: 'Amount', kind: 'number', required: true },
    { name: 'currency', label: 'Currency', kind: 'select', required: true, options: options.currencies },
    { name: 'status', label: 'Status', kind: 'select', required: true, options: options.invoice_statuses },
    { name: 'notes', label: 'Notes', kind: 'textarea' },
  ];
  const today = isoDay(new Date());
  return (
    <>
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
      {canManage && (
        <details className={styles.editPanel}>
          <summary>
            <strong>New invoice</strong>
          </summary>
          <RecordForm
            label="New invoice"
            fields={fields}
            initial={{ direction: 'receivable', currency: 'EUR', status: 'draft', issue_date: today, due_date: today }}
            submitLabel="Save invoice"
            onSubmit={async (body) => {
              await agencyApi.invoices.create(body);
              rows.retry();
            }}
          />
        </details>
      )}
      <div className={styles.filters} role="group" aria-label="Filters">
        <label className={styles.control}>
          Type
          <select value={direction} onChange={(e) => setDirection(e.target.value)}>
            <option value="">All</option>
            {options.invoice_directions.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.control}>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {options.invoice_statuses.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {rows.error ? (
        <LoadFailed message={rows.error} onRetry={rows.retry} />
      ) : !rows.data ? (
        <Loading label="Loading invoices…" />
      ) : rows.data.results.length === 0 ? (
        <Empty title="No invoices here" />
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption className={styles.srOnly}>Invoices</caption>
            <thead>
              <tr>
                <th scope="col">Number</th>
                <th scope="col">Client or supplier</th>
                <th scope="col">Type</th>
                <th scope="col">Due</th>
                <th scope="col" className={styles.num}>Amount</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className={styles.srOnly}>Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.data.results.map((i) => (
                <tr key={i.id}>
                  <td>{i.number}</td>
                  <td>{i.counterparty}</td>
                  <td>{i.direction === 'receivable' ? 'Money in' : 'Money out'}</td>
                  <td>
                    {formatDay(i.due_date)}
                    {i.is_overdue && <strong className={styles.warnText}> · overdue</strong>}
                  </td>
                  <td className={styles.num}>{money(i.amount, i.currency)}</td>
                  <td>
                    {canManage ? (
                      <select
                        className={styles.inlineSelect}
                        aria-label={`Status of invoice ${i.number}`}
                        value={i.status}
                        onChange={(e) => run(() => agencyApi.invoices.update(i.id, { status: e.target.value as Invoice['status'] }), rows.retry)}
                      >
                        {options.invoice_statuses.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <StatusBadge label={labelOf(options.invoice_statuses, i.status)} tone={INVOICE_TONE[i.status]} />
                    )}
                    {i.paid_on && <span className={styles.note}> {formatDay(i.paid_on)}</span>}
                  </td>
                  <td>
                    {canManage && (
                      <span className={styles.actions} style={{ flexWrap: 'nowrap' }}>
                        <button type="button" className={styles.textButton} onClick={() => setEditing(editing === i.id ? null : i.id)}>
                          {editing === i.id ? 'Close' : 'Edit'}
                        </button>
                        <button type="button" className={styles.textButton} data-tone="danger" onClick={() => window.confirm(`Delete invoice ${i.number}?`) && run(() => agencyApi.invoices.remove(i.id), rows.retry)}>
                          Delete
                        </button>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && rows.data && (
        <div className={styles.editPanel}>
          <RecordForm
            key={editing}
            label="Edit invoice"
            fields={fields}
            initial={rows.data.results.find((i) => i.id === editing) as unknown as Record<string, unknown>}
            editing
            submitLabel="Save"
            onCancel={() => setEditing(null)}
            onSubmit={async (body) => {
              await agencyApi.invoices.update(editing, body);
              setEditing(null);
              rows.retry();
            }}
          />
        </div>
      )}
    </>
  );
}

function Expenses({ options }: { options: AgencyOptions }) {
  const { can } = useCommunity();
  const canManage = can(['finance.manage']);
  const rows = useLoad(() => agencyApi.expenses.list(), []);
  const [error, setError] = useState<string | null>(null);
  const run = useAction(setError);
  const fields: FieldSpec[] = [
    { name: 'description', label: 'What for', kind: 'text', required: true, wide: true, max: 160 },
    { name: 'category', label: 'Category', kind: 'select', required: true, options: options.expense_categories },
    { name: 'spent_on', label: 'Date', kind: 'date', required: true },
    { name: 'amount', label: 'Amount', kind: 'number', required: true },
    { name: 'currency', label: 'Currency', kind: 'select', required: true, options: options.currencies },
  ];
  return (
    <>
      {error && (
        <p className={styles.formError} role="alert">
          {error}
        </p>
      )}
      {canManage && (
        <RecordForm
          label="Record an expense"
          fields={fields}
          initial={{ category: 'other', currency: 'EUR', spent_on: isoDay(new Date()) }}
          submitLabel="Record expense"
          onSubmit={async (body) => {
            await agencyApi.expenses.create(body);
            rows.retry();
          }}
        />
      )}
      {rows.error ? (
        <LoadFailed message={rows.error} onRetry={rows.retry} />
      ) : !rows.data ? (
        <Loading label="Loading expenses…" />
      ) : rows.data.results.length === 0 ? (
        <Empty title="No expenses recorded" />
      ) : (
        <ul className={styles.list}>
          {rows.data.results.map((x) => (
            <li key={x.id}>
              <span className={styles.grow}>
                <strong>{x.description}</strong> · {labelOf(options.expense_categories, x.category)} · {formatDay(x.spent_on)}
              </span>
              <strong>{money(x.amount, x.currency)}</strong>
              {canManage && (
                <button type="button" className={styles.textButton} data-tone="danger" onClick={() => window.confirm('Delete this expense?') && run(() => agencyApi.expenses.remove(x.id), rows.retry)}>
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
