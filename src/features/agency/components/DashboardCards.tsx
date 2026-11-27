/**
 * What each dashboard card shows. Data comes from GET /api/agency/dashboard/
 * (backend/agency/cards.py); every number is computed from the agency's own
 * records. Empty states say what is missing rather than showing zeros as if
 * they were results.
 */
import { UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatDate, formatDateTime, formatDay } from '@/features/community/format';
import type { CardId } from '../roles';
import type { FinanceTotals, Money, OpenInvoices, TalentBrief } from '../types';
import { money } from '../format';
import { FinanceBars } from './FinanceBars';
import { Avatar } from './Avatar';
import { Donut } from './Donut';
import styles from '../Agency.module.css';


/* ---------- Data shapes (backend/agency/cards.py) ---------- */

interface Brief {
  id: string;
  title: string;
}
interface EventBrief extends Brief {
  starts_at: string;
  ends_at: string;
  status: string;
  status_label: string;
  city: string;
  progress: number;
}
interface ProductionBrief extends Brief {
  status: string;
  status_label: string;
  kind_label: string;
  shoot_starts_at: string | null;
  progress: number;
  client_name: string;
}
interface AssignmentBrief extends Brief {
  client_name: string;
  starts_at: string;
  ends_at: string;
  talent: TalentBrief;
}
interface Availability {
  total: number;
  available: number;
  working: number;
  unavailable: number;
  on_hold: number;
  people: TalentBrief[];
}
interface Working {
  count: number;
  people: (TalentBrief & { assignment: string })[];
}
interface TaskBrief extends Brief {
  priority: string;
  status: string;
  due_date: string | null;
  is_overdue: boolean;
}
interface FeedItem {
  kind: string;
  text: string;
  at: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- each card narrows its own payload below */
type Renderer = (data: any) => ReactNode;

/* ---------- Small building blocks ---------- */

function Count({ value, unit, icon }: { value: number; unit: string; icon?: ReactNode }) {
  return (
    <p className={styles.bigCount}>
      {icon}
      {value} {unit}
    </p>
  );
}

function Muted({ children }: { children: ReactNode }) {
  return <p className={styles.cardEmpty}>{children}</p>;
}

function Counters({ rows }: { rows: [string, ReactNode, ('1' | '2')?][] }) {
  return (
    <dl className={styles.counters}>
      {rows.map(([label, value, series]) => (
        <div key={label}>
          <dt>
            {series && <span className={styles.swatch} data-series={series} aria-hidden="true" />} {label}
          </dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Rows({ items }: { items: { key: string; name: ReactNode; what?: ReactNode; live?: boolean }[] }) {
  return (
    <ul className={styles.workingList}>
      {items.map((i) => (
        <li key={i.key}>
          {i.live !== false && <span className={styles.liveDot} aria-hidden="true" data-live={i.live || undefined} />}
          <span className={styles.workingName}>{i.name}</span>
          {i.what && <span className={styles.workingWhat}>— {i.what}</span>}
        </li>
      ))}
    </ul>
  );
}

function More({ total, shown }: { total: number; shown: number }) {
  return total > shown ? <span className={styles.more}>+{total - shown} more</span> : null;
}

/** Money figures stay per currency: never added across currencies. */
function MoneyLines({ rows, field, empty }: { rows: Money[] | FinanceTotals[]; field?: 'revenue' | 'expenses' | 'profit'; empty: string }) {
  if (rows.length === 0) return <span className={styles.balanceMissing}>{empty}</span>;
  return (
    <span className={styles.moneyLines}>
      {rows.map((r) => (
        <span key={r.currency}>{money(field ? (r as FinanceTotals)[field] : (r as Money).amount, r.currency)}</span>
      ))}
    </span>
  );
}

function Foot({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.balance}>
      <span className={styles.kicker}>{label}</span>
      {children}
    </div>
  );
}

function Progress({ value, label }: { value: number; label: string }) {
  return (
    <span className={styles.cardProgress} role="img" aria-label={`${label}: ${value}% done`}>
      <span style={{ width: `${value}%` }} />
    </span>
  );
}

const when = (iso: string | null) => (iso ? formatDate(iso) : 'Date to be set');

function WorkingList({ preview, unit, empty }: { preview: Working; unit: string; empty: string }) {
  return (
    <>
      <Count value={preview.count} unit={`${unit} working`} />
      {preview.count === 0 ? (
        <Muted>{empty}</Muted>
      ) : (
        <>
          <span className={styles.kicker}>Currently working</span>
          <Rows items={preview.people.map((p) => ({ key: p.id + p.assignment, name: p.name, what: p.assignment, live: true }))} />
          <More total={preview.count} shown={preview.people.length} />
        </>
      )}
    </>
  );
}

function AvailabilityBody({ data, who }: { data: Availability; who: string }) {
  if (data.total === 0) return <Muted>No {who} on your roster yet. Talent joins it by accepting your invitation.</Muted>;
  return (
    <>
      <Count value={data.available} unit={`of ${data.total} available now`} />
      <Counters
        rows={[
          ['Working', data.working],
          ['Unavailable', data.unavailable],
          ['On hold', data.on_hold],
        ]}
      />
      {data.people.length > 0 && (
        <div className={styles.avatarStack}>
          {data.people.map((p) => (
            <Avatar key={p.id} name={p.name} photo={p.photo} />
          ))}
          <More total={data.available} shown={data.people.length} />
        </div>
      )}
    </>
  );
}

function EventRows({ items }: { items: EventBrief[] }) {
  return (
    <Rows
      items={items.map((e) => ({
        key: e.id,
        name: e.title,
        what: `${formatDate(e.starts_at)} · ${e.status_label}`,
        live: false,
      }))}
    />
  );
}

function ProductionRows({ items }: { items: ProductionBrief[] }) {
  return (
    <Rows
      items={items.map((p) => ({ key: p.id, name: p.title, what: `${p.kind_label} · ${p.status_label} · ${when(p.shoot_starts_at)}`, live: false }))}
    />
  );
}

function OpenInvoiceLine({ label, data }: { label: string; data: OpenInvoices }) {
  return (
    <div className={styles.openLine}>
      <span className={styles.kicker}>{label}</span>
      <span>
        {data.count} open{data.overdue > 0 && <strong className={styles.warnText}> · {data.overdue} overdue</strong>}
      </span>
      <MoneyLines rows={data.amounts} empty="Nothing outstanding" />
    </div>
  );
}

function Feed({ items, empty }: { items: FeedItem[]; empty: string }) {
  if (items.length === 0) return <Muted>{empty}</Muted>;
  return <Rows items={items.map((i, n) => ({ key: `${n}-${i.text}`, name: i.text, what: formatDay(String(i.at).slice(0, 10)), live: i.kind === 'overdue' }))} />;
}

/* ---------- The cards ---------- */

const CARD_RENDERERS: Record<CardId, Renderer> = {
  agency_overview: (d: { talents: number; models: number; creatives: number; employees: number; events: number; ongoing_bookings: number; upcoming_bookings: number }) => (
    <>
      <div className={styles.summaryBody}>
        <Donut
          label="Active talent on your roster"
          slices={[
            { key: 'models', label: 'Models', value: d.models },
            { key: 'creatives', label: 'Photographers & videomakers', value: d.creatives },
          ]}
        />
        <Counters rows={[['Active models', d.models, '1'], ['Active PH/VM', d.creatives, '2']]} />
      </div>
      <Foot label="Agency">
        <span className={styles.inlineStats}>
          <span>{d.employees} employees</span>
          <span>{d.events} events</span>
          <span>{d.ongoing_bookings} ongoing bookings</span>
        </span>
      </Foot>
    </>
  ),

  financial_overview: (d: { this_month: FinanceTotals[]; net_recorded: Money[]; open: { receivable: OpenInvoices } }) => (
    <>
      {d.this_month.length === 0 ? (
        <Muted>No paid invoices or expenses recorded this month.</Muted>
      ) : (
        <dl className={styles.counters}>
          {d.this_month.map((r) => (
            <div key={r.currency} className={styles.financeRow}>
              <dt>{r.currency} this month</dt>
              <dd>
                <span>Revenue {money(r.revenue, r.currency)}</span>
                <span>Expenses {money(r.expenses, r.currency)}</span>
                <strong>Profit {money(r.profit, r.currency)}</strong>
              </dd>
            </div>
          ))}
        </dl>
      )}
      <Foot label="Net recorded (paid in − paid out)">
        <MoneyLines rows={d.net_recorded} empty="Nothing recorded yet" />
        <span className={styles.footNote}>From your invoices and expenses; no bank account is connected.</span>
      </Foot>
    </>
  ),

  agency_performance: (d: { completed_this_month: number; completed_last_month: number; growth: number | null; acceptance_rate: number | null; task_completion_rate: number | null }) => (
    <>
      <Count value={d.completed_this_month} unit="bookings completed this month" />
      <Counters
        rows={[
          ['Monthly growth', d.growth === null ? '—' : `${d.growth > 0 ? '+' : ''}${d.growth}%`],
          ['Offers accepted (90 days)', d.acceptance_rate === null ? '—' : `${d.acceptance_rate}%`],
          ['Tasks completed (30 days)', d.task_completion_rate === null ? '—' : `${d.task_completion_rate}%`],
        ]}
      />
      {d.growth === null && <Muted>Growth appears once last month has completed bookings ({d.completed_last_month} so far).</Muted>}
    </>
  ),

  team_management: (d: { active: number; on_duty: number; with_login: number; open_tasks: number; overdue_tasks: number; top: { id: string; name: string; completed: number }[] }) => (
    <>
      <Count value={d.on_duty} unit="currently working" icon={<UserRound size={20} aria-hidden="true" />} />
      <Counters rows={[['Active members', d.active], ['With sign-in', d.with_login], ['Open tasks', d.open_tasks], ['Overdue tasks', d.overdue_tasks]]} />
      {d.top.length > 0 && (
        <>
          <span className={styles.kicker}>Most tasks completed (30 days)</span>
          <Rows items={d.top.map((m) => ({ key: m.id, name: m.name, what: `${m.completed} done`, live: false }))} />
        </>
      )}
    </>
  ),

  upcoming_schedule: (d: { events: number; bookings: number; items: ((EventBrief & { kind: 'event' }) | (AssignmentBrief & { kind: 'booking' }))[] }) => (
    <>
      <Count value={d.events + d.bookings} unit="coming up" />
      {d.items.length === 0 ? (
        <Muted>No upcoming agency events or confirmed bookings.</Muted>
      ) : (
        <Rows
          items={d.items.map((i) => ({
            key: i.kind + i.id,
            name: i.title,
            what: `${i.kind === 'event' ? 'Event' : `Booking · ${i.talent.name}`} · ${formatDate(i.starts_at)}`,
            live: false,
          }))}
        />
      )}
    </>
  ),

  agency_operations: (d: { running_bookings: number; open_requests: number; active_events: number; active_productions: number; open_castings: number }) => (
    <Counters
      rows={[
        ['Bookings running now', d.running_bookings],
        ['Open booking requests', d.open_requests],
        ['Active events', d.active_events],
        ['Active productions', d.active_productions],
        ['Open castings', d.open_castings],
      ]}
    />
  ),

  team_overview: (d: { active: number; on_duty: number; people: { id: string; name: string }[]; by_role: { role: string; label: string; count: number }[] }) => (
    <>
      <Count value={d.on_duty} unit="currently working" icon={<UserRound size={20} aria-hidden="true" />} />
      {d.on_duty === 0 ? (
        <Muted>No team members currently on duty.</Muted>
      ) : (
        <div className={styles.avatarStack}>
          {d.people.map((p) => (
            <Avatar key={p.id} name={p.name} />
          ))}
          <More total={d.on_duty} shown={d.people.length} />
        </div>
      )}
      {d.by_role.length > 0 && <Counters rows={d.by_role.slice(0, 3).map((r) => [r.label, r.count] as [string, number])} />}
    </>
  ),

  pending_approvals: (d: { total: number; items: { key: string; label: string; count: number }[] }) => (
    <>
      <Count value={d.total} unit={d.total === 1 ? 'item waiting' : 'items waiting'} />
      <Counters rows={d.items.map((i) => [i.label, i.count] as [string, number])} />
    </>
  ),

  active_projects: (d: { events: number; productions: number; bookings: number; items: ((EventBrief & { kind: 'event' }) | (ProductionBrief & { kind: 'production' }))[] }) => (
    <>
      <Count value={d.events + d.productions} unit="projects in progress" />
      {d.items.length === 0 ? (
        <Muted>No active events or productions. {d.bookings > 0 && `${d.bookings} bookings are running.`}</Muted>
      ) : (
        <ul className={styles.progressList}>
          {d.items.map((i) => (
            <li key={i.kind + i.id}>
              <span className={styles.workingName}>{i.title}</span>
              <span className={styles.workingWhat}>{i.kind === 'event' ? 'Event' : 'Production'} · {i.status_label}</span>
              <Progress value={i.progress} label={i.title} />
            </li>
          ))}
        </ul>
      )}
    </>
  ),

  upcoming_deadlines: (d: { count: number; overdue: number; items: { kind: string; id: string; title: string; date: string; is_overdue: boolean }[] }) => (
    <>
      <Count value={d.count} unit="due in the next 7 days" />
      {d.items.length === 0 ? (
        <Muted>Nothing due this week.</Muted>
      ) : (
        <Rows
          items={d.items.map((i) => ({
            key: i.kind + i.id,
            name: i.title,
            what: `${i.is_overdue ? 'Overdue · ' : ''}${formatDay(i.date)}`,
            live: i.is_overdue,
          }))}
        />
      )}
    </>
  ),

  active_bookings: (d: { working: number; upcoming: number; open_offers: number; items: AssignmentBrief[] }) => (
    <>
      <Count value={d.working} unit="running now" />
      <Counters rows={[['Upcoming', d.upcoming], ['Offers awaiting reply', d.open_offers]]} />
      {d.items.length > 0 && <Rows items={d.items.map((a) => ({ key: a.id, name: a.talent.name, what: a.title, live: true }))} />}
    </>
  ),

  pending_booking_requests: (d: { count: number; items: { id: string; title: string; client_name: string; starts_at: string }[] }) => (
    <>
      <Count value={d.count} unit={d.count === 1 ? 'request to answer' : 'requests to answer'} />
      {d.count === 0 ? (
        <Muted>No client requests waiting. Record one when a client asks for talent.</Muted>
      ) : (
        <Rows items={d.items.map((r) => ({ key: r.id, name: r.client_name, what: `${r.title} · ${formatDate(r.starts_at)}`, live: false }))} />
      )}
    </>
  ),

  talent_availability: (d: Availability) => <AvailabilityBody data={d} who="talent" />,

  upcoming_jobs: (d: { count: number; items: AssignmentBrief[] }) => (
    <>
      <Count value={d.count} unit="confirmed" />
      {d.count === 0 ? (
        <Muted>No accepted bookings coming up.</Muted>
      ) : (
        <Rows items={d.items.map((a) => ({ key: a.id, name: a.talent.name, what: `${a.title} · ${formatDate(a.starts_at)}`, live: false }))} />
      )}
    </>
  ),

  client_requests: (d: { last_30_days: number; confirmed: number; rejected: number; new: number; clients: number; items: { id: string; title: string; client_name: string; status_label: string }[] }) => (
    <>
      <Count value={d.last_30_days} unit={`requests from ${d.clients} ${d.clients === 1 ? 'client' : 'clients'} (30 days)`} />
      <Counters rows={[['New', d.new], ['Confirmed', d.confirmed], ['Rejected', d.rejected]]} />
    </>
  ),

  talent_roster: (d: { total: number; roles: { role: string; label: string; active: number; inactive: number }[] }) => (
    <>
      <Count value={d.total} unit="active talent" />
      <Counters rows={d.roles.map((r) => [`${r.label}s`, r.inactive ? `${r.active} (+${r.inactive} inactive)` : r.active] as [string, ReactNode])} />
    </>
  ),

  active_models: (d: Working & { roster: number }) => (
    <WorkingList preview={d} unit="models" empty={`No models currently on assignment (${d.roster} on your roster).`} />
  ),

  upcoming_castings: (d: { count: number; items: { id: string; title: string; starts_at: string; location: string; talents: number }[] }) => (
    <>
      <Count value={d.count} unit="upcoming" />
      {d.count === 0 ? (
        <Muted>No castings planned.</Muted>
      ) : (
        <Rows items={d.items.map((c) => ({ key: c.id, name: c.title, what: `${formatDateTime(c.starts_at)} · ${c.talents} talent`, live: false }))} />
      )}
    </>
  ),

  talent_applications: (d: { new: number; reviewing: number; accepted: number; items: { id: string; name: string; role_label: string; status: string }[] }) => (
    <>
      <Count value={d.new + d.reviewing} unit="to review" />
      <Counters rows={[['New', d.new], ['In review', d.reviewing], ['Accepted', d.accepted]]} />
    </>
  ),

  upcoming_events: (d: { count: number; items: EventBrief[] }) => (
    <>
      <Count value={d.count} unit="upcoming" />
      {d.count === 0 ? <Muted>No agency events planned.</Muted> : <EventRows items={d.items} />}
    </>
  ),

  active_event_projects: (d: { count: number; running: number; items: EventBrief[] }) => (
    <>
      <Count value={d.count} unit={`active · ${d.running} running now`} />
      {d.items.length === 0 ? (
        <Muted>No events in progress.</Muted>
      ) : (
        <ul className={styles.progressList}>
          {d.items.map((e) => (
            <li key={e.id}>
              <span className={styles.workingName}>{e.title}</span>
              <span className={styles.workingWhat}>{e.status_label}</span>
              <Progress value={e.progress} label={e.title} />
            </li>
          ))}
        </ul>
      )}
    </>
  ),

  event_calendar: (d: { month: string; count: number; days: string[]; items: EventBrief[] }) => <MiniMonth month={d.month} days={d.days} count={d.count} />,

  event_staffing: (d: { events: number; understaffed: number; missing: number; items: (EventBrief & { staffed: number; staff_needed: number })[] }) => (
    <>
      <Count value={d.understaffed} unit={`of ${d.events} events need staff`} />
      {d.understaffed === 0 ? (
        <Muted>{d.events === 0 ? 'No events to staff.' : 'Every event has the staff it needs.'}</Muted>
      ) : (
        <Rows items={d.items.map((e) => ({ key: e.id, name: e.title, what: `${e.staffed}/${e.staff_needed} staffed`, live: false }))} />
      )}
    </>
  ),

  pending_event_confirmations: (d: { count: number; items: EventBrief[] }) => (
    <>
      <Count value={d.count} unit="awaiting confirmation" />
      {d.count === 0 ? <Muted>No events waiting for the client’s confirmation.</Muted> : <EventRows items={d.items} />}
    </>
  ),

  creative_roster: (d: Working & { photographers: number; videomakers: number }) => (
    <>
      <Counters rows={[['Photographers', d.photographers, '1'], ['Videomakers', d.videomakers, '2']]} />
      <WorkingList preview={d} unit="professionals" empty="No photographers or videomakers currently on assignment." />
    </>
  ),

  active_productions: (d: { count: number; by_status: { status: string; label: string; count: number }[]; items: ProductionBrief[] }) => (
    <>
      <Count value={d.count} unit="active" />
      <Counters rows={d.by_status.map((s) => [s.label, s.count] as [string, number])} />
    </>
  ),

  upcoming_shoots: (d: { count: number; items: ProductionBrief[] }) => (
    <>
      <Count value={d.count} unit="scheduled" />
      {d.count === 0 ? <Muted>No shoots scheduled.</Muted> : <ProductionRows items={d.items} />}
    </>
  ),

  creative_availability: (d: Availability) => <AvailabilityBody data={d} who="photographers or videomakers" />,

  pending_production_requests: (d: { count: number; items: ProductionBrief[] }) => (
    <>
      <Count value={d.count} unit={d.count === 1 ? 'request' : 'requests'} />
      {d.count === 0 ? <Muted>No production requests waiting.</Muted> : <ProductionRows items={d.items} />}
    </>
  ),

  revenue_expenses: (d: { year: number; year_to_date: FinanceTotals[]; last_month: FinanceTotals[] }) => (
    <>
      <span className={styles.kicker}>{d.year} to date</span>
      {d.year_to_date.length === 0 ? (
        <Muted>No paid invoices or expenses recorded this year.</Muted>
      ) : (
        <dl className={styles.counters}>
          {d.year_to_date.map((r) => (
            <div key={r.currency} className={styles.financeRow}>
              <dt>{r.currency}</dt>
              <dd>
                <span>Revenue {money(r.revenue, r.currency)}</span>
                <span>Expenses {money(r.expenses, r.currency)}</span>
                <strong>Profit {money(r.profit, r.currency)}</strong>
              </dd>
            </div>
          ))}
        </dl>
      )}
      <Foot label="Last month profit">
        <MoneyLines rows={d.last_month} field="profit" empty="Nothing recorded" />
      </Foot>
    </>
  ),

  pending_payments: (d: { receivable: OpenInvoices; payable: OpenInvoices }) => (
    <>
      <OpenInvoiceLine label="Money in (sent to clients)" data={d.receivable} />
      <OpenInvoiceLine label="Money out (to pay)" data={d.payable} />
    </>
  ),

  invoices: (d: { counts: { draft: number; sent: number; paid: number; overdue: number }; items: { id: string; number: string; counterparty: string; amount: string; currency: string; status: string; is_overdue: boolean }[] }) => (
    <>
      <Counters rows={[['Draft', d.counts.draft], ['Sent', d.counts.sent], ['Paid', d.counts.paid], ['Overdue', d.counts.overdue]]} />
      {d.items.length === 0 && <Muted>No invoices yet.</Muted>}
    </>
  ),

  monthly_financial: (d: { currency: string; months: { month: string; revenue: string; expenses: string }[] }) => <FinanceBars data={d} />,

  my_tasks: (d: { todo: number; in_progress: number; overdue: number; completed: number; items: TaskBrief[] }) => (
    <>
      <Count value={d.todo + d.in_progress} unit="open tasks" />
      <Counters rows={[['To do', d.todo], ['In progress', d.in_progress], ['Overdue', d.overdue], ['Completed', d.completed]]} />
    </>
  ),

  my_upcoming_jobs: (d: { count: number; items: ((EventBrief & { kind: 'event' }) | (ProductionBrief & { kind: 'production' }))[] }) => (
    <>
      <Count value={d.count} unit="assigned to you" />
      {d.count === 0 ? (
        <Muted>No events or productions assigned to you yet.</Muted>
      ) : (
        <Rows
          items={d.items.map((i) => ({
            key: i.kind + i.id,
            name: i.title,
            what: i.kind === 'event' ? formatDate(i.starts_at) : when(i.shoot_starts_at),
            live: false,
          }))}
        />
      )}
    </>
  ),

  my_schedule: (d: { on_duty: boolean; shift_count: number; shifts: { id: string; starts_at: string; ends_at: string; note: string; member: string }[]; unavailable: { id: string; starts_at: string; ends_at: string }[] }) => (
    <>
      <Count value={d.shift_count} unit="shifts in the next 7 days" />
      {d.on_duty && (
        <span className={styles.badge} data-tone="live">
          On duty now
        </span>
      )}
      {d.shifts.length === 0 ? (
        <Muted>No shifts planned for you.</Muted>
      ) : (
        <Rows items={d.shifts.map((s) => ({ key: s.id, name: formatDateTime(s.starts_at), what: s.note || s.member, live: false }))} />
      )}
    </>
  ),

  my_notifications: (d: { count: number; items: FeedItem[] }) => (
    <>
      <Count value={d.count} unit={d.count === 1 ? 'update' : 'updates'} />
      <Feed items={d.items} empty="You’re all caught up." />
    </>
  ),

  my_recent_activity: (d: { completed_14_days: number; items: FeedItem[] }) => (
    <>
      <Count value={d.completed_14_days} unit="tasks completed (14 days)" />
      <Feed items={d.items} empty="No activity in the last two weeks." />
    </>
  ),
};
/* eslint-enable @typescript-eslint/no-explicit-any */

/** The body of one dashboard card, from that card's data. */
export function CardBody({ id, data }: { id: CardId; data: unknown }) {
  return <>{CARD_RENDERERS[id](data)}</>;
}

/** A compact month grid marking the days with agency events. */
function MiniMonth({ month, days, count }: { month: string; days: string[]; count: number }) {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const length = new Date(y, m, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // Monday first
  const marked = new Set(days.map((d) => Number(d.slice(8, 10))));
  const today = new Date();
  const isThisMonth = today.getFullYear() === y && today.getMonth() === m - 1;
  const title = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(first);
  return (
    <>
      <p className={styles.bigCount}>
        {count} {count === 1 ? 'event' : 'events'} in {title}
      </p>
      <div className={styles.miniMonth} role="img" aria-label={`Event days in ${title}: ${days.length ? days.map((d) => Number(d.slice(8, 10))).join(', ') : 'none'}`}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <span key={`h${i}`} className={styles.miniHead}>
            {d}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`l${i}`} />
        ))}
        {Array.from({ length }, (_, i) => i + 1).map((day) => (
          <span
            key={day}
            className={styles.miniDay}
            data-event={marked.has(day) || undefined}
            data-today={(isThisMonth && today.getDate() === day) || undefined}
          >
            {day}
          </span>
        ))}
      </div>
    </>
  );
}
