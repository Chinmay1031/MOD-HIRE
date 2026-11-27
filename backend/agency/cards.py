"""
The dashboard cards every role's home page is built from.

Each card names the permission(s) it needs (any one of them) and computes its
data from the database. The frontend role configuration picks which cards a
role shows; the server still refuses any card the workspace may not see.
"""
from datetime import datetime, time, timedelta

from django.db.models import Count, Q
from django.utils import timezone

from accounts.models import Role

from . import finance, queries
from . import permissions as perms
from . import tasks as task_rules
from .models import (
    AgencyEvent,
    AgencyRole,
    Assignment,
    AvailabilityBlock,
    BookingRequest,
    Casting,
    Invoice,
    Production,
    Shift,
    TalentApplication,
    TeamMember,
    TeamTask,
)
from .serializers import talent_brief

PREVIEW = 3
SOON = timedelta(days=7)


def _brief_assignment(a):
    return {
        'id': str(a.pk), 'title': a.title, 'client_name': a.client_name, 'starts_at': a.starts_at,
        'ends_at': a.ends_at, 'talent': talent_brief(a.talent),
    }


def _brief_event(e):
    return {
        'id': str(e.pk), 'title': e.title, 'starts_at': e.starts_at, 'ends_at': e.ends_at, 'status': e.status,
        'status_label': e.get_status_display(), 'city': e.city, 'progress': e.progress,
    }


def _brief_production(p):
    return {
        'id': str(p.pk), 'title': p.title, 'status': p.status, 'status_label': p.get_status_display(),
        'kind_label': p.get_kind_display(), 'shoot_starts_at': p.shoot_starts_at, 'progress': p.progress,
        'client_name': p.client_name,
    }


def _brief_task(t, today):
    return {
        'id': str(t.pk), 'title': t.title, 'priority': t.priority, 'status': t.status, 'due_date': t.due_date,
        'is_overdue': t.is_overdue(today),
    }


# ---------- Talent availability (shared by several roles) ----------


def availability(agency, now, roles):
    roster = queries.active(queries.roster(agency).filter(role__in=roles))
    total = roster.count()
    working = set(queries.working(agency, now).filter(talent__role__in=roles).values_list('talent', flat=True))
    blocks = AvailabilityBlock.objects.filter(agency=agency, talent__in=roster, starts_at__lte=now, ends_at__gt=now)
    unavailable = set(blocks.filter(kind=AvailabilityBlock.Kind.UNAVAILABLE).values_list('talent', flat=True))
    on_hold = set(blocks.filter(kind=AvailabilityBlock.Kind.HOLD).values_list('talent', flat=True)) - unavailable
    busy = working | unavailable
    available = roster.exclude(pk__in=busy | on_hold)
    return {
        'total': total,
        'available': available.count(),
        'working': len(working),
        'unavailable': len(unavailable - working),
        'on_hold': len(on_hold - working),
        'people': [talent_brief(u) for u in available.select_related('published_profile')[:PREVIEW]],
    }


# ---------- Company owner ----------


def agency_overview(ws, now):
    agency = ws.agency
    roster = queries.active(queries.roster(agency))
    return {
        'talents': roster.count(),
        'models': roster.filter(role=Role.MODEL).count(),
        'creatives': roster.filter(role__in=queries.GROUPS['creatives']).count(),
        'employees': TeamMember.objects.filter(agency=agency, is_active=True).count(),
        'events': AgencyEvent.objects.filter(agency=agency, ends_at__gt=now).exclude(status=AgencyEvent.Status.CANCELLED).count(),
        'ongoing_bookings': queries.working(agency, now).count(),
        'upcoming_bookings': queries.upcoming(agency, now).count(),
    }


def financial_overview(ws, now):
    today = timezone.localdate()
    return {
        'this_month': finance.this_month(ws.agency, today),
        'net_recorded': finance.net_recorded(ws.agency),
        'open': finance.open_invoices(ws.agency, today),
    }


def agency_performance(ws, now):
    agency = ws.agency
    today = timezone.localdate()
    this_start = finance.month_start(today)
    last_start = finance.add_months(this_start, -1)
    tz = timezone.get_current_timezone()

    def at(day):
        return datetime.combine(day, time.min, tz)

    completed = queries.completed(agency, now)
    this_month = completed.filter(ends_at__gte=at(this_start)).count()
    last_month = completed.filter(ends_at__gte=at(last_start), ends_at__lt=at(this_start)).count()
    answered = Assignment.objects.filter(
        agency=agency, status__in=[Assignment.Status.ACCEPTED, Assignment.Status.DECLINED], created_at__gte=now - timedelta(days=90)
    )
    accepted = answered.filter(status=Assignment.Status.ACCEPTED).count()
    tasks = TeamTask.objects.filter(agency=agency, created_at__gte=now - timedelta(days=30))
    done = tasks.filter(status=TeamTask.Status.COMPLETED).count()
    return {
        'completed_this_month': this_month,
        'completed_last_month': last_month,
        'growth': None if last_month == 0 else round((this_month - last_month) / last_month * 100),
        'acceptance_rate': None if answered.count() == 0 else round(accepted / answered.count() * 100),
        'task_completion_rate': None if tasks.count() == 0 else round(done / tasks.count() * 100),
        'revenue': finance.this_month(agency, today) if ws.has(perms.FINANCE_VIEW) else None,
    }


def team_management(ws, now):
    agency = ws.agency
    today = timezone.localdate()
    members = TeamMember.objects.filter(agency=agency, is_active=True)
    open_tasks = TeamTask.objects.filter(agency=agency).exclude(status=TeamTask.Status.COMPLETED)
    month_ago = now - timedelta(days=30)
    top = (
        members.annotate(done=Count('tasks', filter=Q(tasks__status=TeamTask.Status.COMPLETED, tasks__completed_at__gte=month_ago)))
        .filter(done__gt=0).order_by('-done', 'name')[:PREVIEW]
    )
    return {
        'active': members.count(),
        'on_duty': queries.on_duty(agency, now).count(),
        'with_login': members.filter(user__onboarding_completed_at__isnull=False).count(),
        'open_tasks': open_tasks.count(),
        'overdue_tasks': open_tasks.filter(due_date__lt=today).count(),
        'top': [{'id': str(m.pk), 'name': m.name, 'completed': m.done} for m in top],
    }


def upcoming_schedule(ws, now):
    agency = ws.agency
    events = AgencyEvent.objects.filter(agency=agency, starts_at__gt=now).exclude(status=AgencyEvent.Status.CANCELLED)
    bookings = queries.upcoming(agency, now).select_related('talent', 'talent__published_profile')
    items = [{'kind': 'event', **_brief_event(e)} for e in events[:5]] + [
        {'kind': 'booking', **_brief_assignment(a)} for a in bookings[:5]
    ]
    items.sort(key=lambda i: i['starts_at'])
    return {'events': events.count(), 'bookings': bookings.count(), 'items': items[:5]}


# ---------- Agency administrator ----------


def agency_operations(ws, now):
    agency = ws.agency
    return {
        'running_bookings': queries.working(agency, now).count(),
        'open_requests': BookingRequest.objects.filter(agency=agency, status=BookingRequest.Status.NEW).count(),
        'active_events': AgencyEvent.objects.filter(agency=agency, ends_at__gt=now)
        .exclude(status__in=[AgencyEvent.Status.CANCELLED, AgencyEvent.Status.COMPLETED]).count(),
        'active_productions': Production.objects.filter(agency=agency, status__in=Production.ACTIVE).count(),
        'open_castings': Casting.objects.filter(agency=agency, status__in=[Casting.Status.PLANNED, Casting.Status.OPEN], starts_at__gt=now).count(),
    }


def team_overview(ws, now):
    agency = ws.agency
    members = TeamMember.objects.filter(agency=agency, is_active=True)
    by_role = {row['role']: row['n'] for row in members.values('role').annotate(n=Count('pk'))}
    duty = queries.on_duty(agency, now)
    return {
        'active': members.count(),
        'on_duty': duty.count(),
        'people': [{'id': str(m.pk), 'name': m.name} for m in duty[:4]],
        'by_role': [{'role': r, 'label': AgencyRole(r).label, 'count': n} for r, n in sorted(by_role.items(), key=lambda kv: -kv[1])],
    }


def pending_approvals(ws, now):
    agency = ws.agency
    items = []
    if ws.has(perms.BOOKINGS_VIEW):
        items.append({'key': 'booking_requests', 'label': 'Booking requests',
                      'count': BookingRequest.objects.filter(agency=agency, status=BookingRequest.Status.NEW).count()})
    if ws.has(perms.TALENT_VIEW):
        items.append({'key': 'applications', 'label': 'Talent applications',
                      'count': TalentApplication.objects.filter(agency=agency, status__in=[TalentApplication.Status.NEW, TalentApplication.Status.REVIEWING]).count()})
    if ws.has(perms.EVENTS_VIEW):
        items.append({'key': 'event_confirmations', 'label': 'Event confirmations',
                      'count': AgencyEvent.objects.filter(agency=agency, status=AgencyEvent.Status.PENDING).count()})
    if ws.has(perms.PRODUCTIONS_VIEW):
        items.append({'key': 'production_requests', 'label': 'Production requests',
                      'count': Production.objects.filter(agency=agency, status=Production.Status.REQUESTED).count()})
    if ws.has(perms.FINANCE_VIEW):
        items.append({'key': 'draft_invoices', 'label': 'Draft invoices',
                      'count': Invoice.objects.filter(agency=agency, status=Invoice.Status.DRAFT).count()})
    return {'total': sum(i['count'] for i in items), 'items': items}


def active_projects(ws, now):
    agency = ws.agency
    events = AgencyEvent.objects.filter(agency=agency, ends_at__gt=now).exclude(
        status__in=[AgencyEvent.Status.CANCELLED, AgencyEvent.Status.COMPLETED])
    productions = Production.objects.filter(agency=agency, status__in=Production.ACTIVE)
    running = queries.working(agency, now)
    items = [{'kind': 'event', **_brief_event(e)} for e in events[:PREVIEW]] + [
        {'kind': 'production', **_brief_production(p)} for p in productions[:PREVIEW]
    ]
    return {'events': events.count(), 'productions': productions.count(), 'bookings': running.count(), 'items': items[:4]}


def upcoming_deadlines(ws, now):
    today = timezone.localdate()
    horizon = today + SOON
    due = task_rules.visible(ws).exclude(status=TeamTask.Status.COMPLETED).filter(due_date__lte=horizon)
    items = [{'kind': 'task', 'id': str(t.pk), 'title': t.title, 'date': t.due_date, 'is_overdue': t.is_overdue(today)} for t in due[:5]]
    if ws.has(perms.FINANCE_VIEW):
        for inv in Invoice.objects.filter(agency=ws.agency, status=Invoice.Status.SENT, due_date__lte=horizon)[:5]:
            items.append({'kind': 'invoice', 'id': str(inv.pk), 'title': f'Invoice {inv.number}', 'date': inv.due_date,
                          'is_overdue': inv.due_date < today})
    if ws.has(perms.EVENTS_VIEW):
        for e in AgencyEvent.objects.filter(agency=ws.agency, starts_at__gt=now, starts_at__lte=now + SOON).exclude(status=AgencyEvent.Status.CANCELLED)[:5]:
            items.append({'kind': 'event', 'id': str(e.pk), 'title': e.title, 'date': timezone.localtime(e.starts_at).date(), 'is_overdue': False})
    items.sort(key=lambda i: i['date'])
    return {'count': len(items), 'overdue': sum(1 for i in items if i['is_overdue']), 'items': items[:5]}


# ---------- Booking manager ----------


def active_bookings(ws, now):
    agency = ws.agency
    working = queries.working(agency, now).select_related('talent', 'talent__published_profile')
    return {
        'working': working.count(),
        'upcoming': queries.upcoming(agency, now).count(),
        'open_offers': Assignment.objects.filter(agency=agency, status=Assignment.Status.OFFERED, ends_at__gt=now).count(),
        'items': [_brief_assignment(a) for a in working[:PREVIEW]],
    }


def pending_booking_requests(ws, now):
    pending = BookingRequest.objects.filter(agency=ws.agency, status=BookingRequest.Status.NEW)
    return {
        'count': pending.count(),
        'items': [{'id': str(r.pk), 'title': r.title, 'client_name': r.client_name, 'starts_at': r.starts_at} for r in pending[:PREVIEW]],
    }


def talent_availability(ws, now):
    return availability(ws.agency, now, queries.TALENT_ROLES)


def upcoming_jobs(ws, now):
    rows = queries.upcoming(ws.agency, now).select_related('talent', 'talent__published_profile')
    return {'count': rows.count(), 'items': [_brief_assignment(a) for a in rows[:PREVIEW]]}


def client_requests(ws, now):
    rows = BookingRequest.objects.filter(agency=ws.agency, created_at__gte=now - timedelta(days=30))
    by_status = {row['status']: row['n'] for row in rows.values('status').annotate(n=Count('pk'))}
    return {
        'last_30_days': rows.count(),
        'confirmed': by_status.get(BookingRequest.Status.CONFIRMED, 0),
        'rejected': by_status.get(BookingRequest.Status.REJECTED, 0),
        'new': by_status.get(BookingRequest.Status.NEW, 0),
        'clients': rows.values('client_name').distinct().count(),
        'items': [{'id': str(r.pk), 'title': r.title, 'client_name': r.client_name, 'status': r.status,
                   'status_label': r.get_status_display()} for r in rows[:PREVIEW]],
    }


# ---------- Talent manager ----------


def talent_roster(ws, now):
    roster = queries.roster(ws.agency)
    active_ids = set(queries.active(roster).values_list('pk', flat=True))
    rows = []
    for role in queries.TALENT_ROLES:
        ids = set(roster.filter(role=role).values_list('pk', flat=True))
        rows.append({'role': role, 'label': Role(role).label, 'active': len(ids & active_ids), 'inactive': len(ids - active_ids)})
    return {'total': len(active_ids), 'roles': rows}


def _working_preview(ws, now, roles):
    working = queries.working(ws.agency, now).filter(talent__role__in=roles).select_related('talent', 'talent__published_profile')
    return {
        'count': working.count(),
        'people': [{**talent_brief(a.talent), 'assignment': a.title} for a in working[:PREVIEW]],
    }


def active_models(ws, now):
    roster = queries.active(queries.roster(ws.agency).filter(role=Role.MODEL))
    return {'roster': roster.count(), **_working_preview(ws, now, [Role.MODEL])}


def upcoming_castings(ws, now):
    rows = Casting.objects.filter(agency=ws.agency, starts_at__gt=now, status__in=[Casting.Status.PLANNED, Casting.Status.OPEN])
    return {
        'count': rows.count(),
        'items': [{'id': str(c.pk), 'title': c.title, 'starts_at': c.starts_at, 'location': c.location,
                   'talents': c.talents.count()} for c in rows[:PREVIEW]],
    }


def talent_applications(ws, now):
    rows = TalentApplication.objects.filter(agency=ws.agency)
    by_status = {row['status']: row['n'] for row in rows.values('status').annotate(n=Count('pk'))}
    waiting = rows.filter(status__in=[TalentApplication.Status.NEW, TalentApplication.Status.REVIEWING])
    return {
        'new': by_status.get(TalentApplication.Status.NEW, 0),
        'reviewing': by_status.get(TalentApplication.Status.REVIEWING, 0),
        'accepted': by_status.get(TalentApplication.Status.ACCEPTED, 0),
        'items': [{'id': str(a.pk), 'name': a.name, 'role': a.role, 'role_label': a.get_role_display(),
                   'status': a.status} for a in waiting[:PREVIEW]],
    }


# ---------- Event manager ----------


def _open_events(ws, now):
    return AgencyEvent.objects.filter(agency=ws.agency, ends_at__gt=now).exclude(
        status__in=[AgencyEvent.Status.CANCELLED, AgencyEvent.Status.COMPLETED])


def upcoming_events(ws, now):
    rows = _open_events(ws, now).filter(starts_at__gt=now)
    return {'count': rows.count(), 'items': [_brief_event(e) for e in rows[:PREVIEW]]}


def active_event_projects(ws, now):
    rows = _open_events(ws, now)
    return {
        'count': rows.count(),
        'running': rows.filter(starts_at__lte=now).count(),
        'items': [_brief_event(e) for e in rows.order_by('starts_at')[:PREVIEW]],
    }


def event_calendar(ws, now):
    """Agency events in the current month, by day."""
    local = timezone.localtime(now)
    start = local.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    end = (start + timedelta(days=32)).replace(day=1)
    rows = AgencyEvent.objects.filter(agency=ws.agency, starts_at__lt=end, ends_at__gt=start).exclude(status=AgencyEvent.Status.CANCELLED)
    days = sorted({timezone.localtime(e.starts_at).date().isoformat() for e in rows if e.starts_at >= start})
    return {'month': start.date().isoformat()[:7], 'count': rows.count(), 'days': days,
            'items': [_brief_event(e) for e in rows[:PREVIEW]]}


def event_staffing(ws, now):
    rows = _open_events(ws, now).annotate(staffed=Count('staff', distinct=True))
    under = [e for e in rows if e.staffed < e.staff_needed]
    return {
        'events': len(rows),
        'understaffed': len(under),
        'missing': sum(e.staff_needed - e.staffed for e in under),
        'items': [{**_brief_event(e), 'staffed': e.staffed, 'staff_needed': e.staff_needed} for e in under[:PREVIEW]],
    }


def pending_event_confirmations(ws, now):
    rows = AgencyEvent.objects.filter(agency=ws.agency, status=AgencyEvent.Status.PENDING)
    return {'count': rows.count(), 'items': [_brief_event(e) for e in rows[:PREVIEW]]}


# ---------- Photographer/videomaker coordinator ----------


def creative_roster(ws, now):
    roster = queries.active(queries.roster(ws.agency).filter(role__in=queries.GROUPS['creatives']))
    return {
        'photographers': roster.filter(role=Role.PHOTOGRAPHER).count(),
        'videomakers': roster.filter(role=Role.VIDEOMAKER).count(),
        **_working_preview(ws, now, queries.GROUPS['creatives']),
    }


def active_productions(ws, now):
    rows = Production.objects.filter(agency=ws.agency, status__in=Production.ACTIVE)
    by_status = {row['status']: row['n'] for row in rows.values('status').annotate(n=Count('pk'))}
    return {
        'count': rows.count(),
        'by_status': [{'status': s, 'label': Production.Status(s).label, 'count': by_status.get(s, 0)} for s in Production.ACTIVE],
        'items': [_brief_production(p) for p in rows[:PREVIEW]],
    }


def upcoming_shoots(ws, now):
    rows = Production.objects.filter(agency=ws.agency, shoot_starts_at__gt=now).exclude(
        status__in=[Production.Status.CANCELLED, Production.Status.DELIVERED]).order_by('shoot_starts_at')
    return {'count': rows.count(), 'items': [_brief_production(p) for p in rows[:PREVIEW]]}


def creative_availability(ws, now):
    return availability(ws.agency, now, queries.GROUPS['creatives'])


def pending_production_requests(ws, now):
    rows = Production.objects.filter(agency=ws.agency, status=Production.Status.REQUESTED).order_by('-created_at')
    return {'count': rows.count(), 'items': [_brief_production(p) for p in rows[:PREVIEW]]}


# ---------- Financial manager ----------


def revenue_expenses(ws, now):
    today = timezone.localdate()
    return {'year': today.year, 'year_to_date': finance.year_to_date(ws.agency, today),
            'last_month': finance.previous_month(ws.agency, today)}


def pending_payments(ws, now):
    return finance.open_invoices(ws.agency)


def invoices(ws, now):
    rows = Invoice.objects.filter(agency=ws.agency)
    today = timezone.localdate()
    return {
        'counts': finance.invoice_counts(ws.agency, today),
        'items': [{'id': str(i.pk), 'number': i.number, 'counterparty': i.counterparty, 'amount': f'{i.amount:.2f}',
                   'currency': i.currency, 'status': i.status, 'is_overdue': i.is_overdue(today),
                   'direction': i.direction} for i in rows[:PREVIEW]],
    }


def monthly_financial(ws, now):
    return finance.monthly(ws.agency)


# ---------- Team member (personal) ----------


def my_tasks(ws, now):
    today = timezone.localdate()
    rows = task_rules.mine(ws)
    open_rows = rows.exclude(status=TeamTask.Status.COMPLETED)
    return {
        'todo': open_rows.filter(status=TeamTask.Status.TODO).count(),
        'in_progress': open_rows.filter(status=TeamTask.Status.IN_PROGRESS).count(),
        'overdue': open_rows.filter(due_date__lt=today).count(),
        'completed': rows.filter(status=TeamTask.Status.COMPLETED).count(),
        'items': [_brief_task(t, today) for t in open_rows[:PREVIEW]],
    }


def my_upcoming_jobs(ws, now):
    me = ws.me_members()
    events = AgencyEvent.objects.filter(agency=ws.agency, staff__in=me, ends_at__gt=now).exclude(
        status=AgencyEvent.Status.CANCELLED).distinct()
    productions = Production.objects.filter(agency=ws.agency, team__in=me, status__in=[Production.Status.REQUESTED, *Production.ACTIVE]).distinct()
    items = [{'kind': 'event', **_brief_event(e)} for e in events[:PREVIEW]] + [
        {'kind': 'production', **_brief_production(p)} for p in productions[:PREVIEW]
    ]
    return {'count': events.count() + productions.count(), 'items': items[:PREVIEW]}


def my_schedule(ws, now):
    me = ws.me_members()
    shifts = Shift.objects.filter(member__in=me, ends_at__gt=now, starts_at__lt=now + SOON).select_related('member')
    blocks = AvailabilityBlock.objects.filter(member__in=me, ends_at__gt=now).select_related('member')
    return {
        'on_duty': shifts.filter(starts_at__lte=now).exists(),
        'shifts': [{'id': str(s.pk), 'starts_at': s.starts_at, 'ends_at': s.ends_at, 'note': s.note, 'member': s.member.name}
                   for s in shifts[:PREVIEW]],
        'shift_count': shifts.count(),
        'unavailable': [{'id': str(b.pk), 'starts_at': b.starts_at, 'ends_at': b.ends_at, 'kind': b.kind}
                        for b in blocks[:2]],
    }


def my_notifications(ws, now):
    """Derived from tasks and events (there is no separate notification store)."""
    today = timezone.localdate()
    me = ws.me_members()
    rows = task_rules.mine(ws).exclude(status=TeamTask.Status.COMPLETED)
    items = []
    for t in rows.filter(due_date__lt=today)[:3]:
        items.append({'kind': 'overdue', 'text': f'“{t.title}” is overdue', 'at': t.due_date})
    for t in rows.filter(due_date__gte=today, due_date__lte=today + timedelta(days=2))[:3]:
        items.append({'kind': 'due_soon', 'text': f'“{t.title}” is due soon', 'at': t.due_date})
    for t in rows.filter(created_at__gte=now - timedelta(days=7)).order_by('-created_at')[:3]:
        items.append({'kind': 'assigned', 'text': f'New task: “{t.title}”', 'at': timezone.localtime(t.created_at).date()})
    for e in AgencyEvent.objects.filter(agency=ws.agency, staff__in=me, starts_at__gt=now, starts_at__lte=now + SOON).distinct()[:3]:
        items.append({'kind': 'event', 'text': f'You’re staffed on “{e.title}”', 'at': timezone.localtime(e.starts_at).date()})
    return {'count': len(items), 'items': items[:5]}


def my_recent_activity(ws, now):
    since = now - timedelta(days=14)
    rows = task_rules.mine(ws)
    done = rows.filter(status=TeamTask.Status.COMPLETED, completed_at__gte=since).order_by('-completed_at')
    started = rows.filter(status=TeamTask.Status.IN_PROGRESS, updated_at__gte=since).order_by('-updated_at')
    items = [{'kind': 'completed', 'text': f'Completed “{t.title}”', 'at': t.completed_at} for t in done[:4]] + [
        {'kind': 'progress', 'text': f'Working on “{t.title}” ({t.progress}%)', 'at': t.updated_at} for t in started[:4]
    ]
    items.sort(key=lambda i: i['at'], reverse=True)
    return {'completed_14_days': done.count(), 'items': items[:5]}


# ---------- Registry ----------

ANYONE = ()

CARDS = {
    'agency_overview': (agency_overview, (perms.OVERVIEW,)),
    'financial_overview': (financial_overview, (perms.FINANCE_VIEW,)),
    'agency_performance': (agency_performance, (perms.OVERVIEW,)),
    'team_management': (team_management, (perms.TEAM_VIEW,)),
    'upcoming_schedule': (upcoming_schedule, (perms.OVERVIEW,)),
    'agency_operations': (agency_operations, (perms.OVERVIEW,)),
    'team_overview': (team_overview, (perms.TEAM_VIEW,)),
    'pending_approvals': (pending_approvals, (perms.OVERVIEW,)),
    'active_projects': (active_projects, (perms.OVERVIEW,)),
    'upcoming_deadlines': (upcoming_deadlines, ANYONE),
    'active_bookings': (active_bookings, (perms.BOOKINGS_VIEW,)),
    'pending_booking_requests': (pending_booking_requests, (perms.BOOKINGS_VIEW,)),
    'talent_availability': (talent_availability, (perms.TALENT_VIEW,)),
    'upcoming_jobs': (upcoming_jobs, (perms.BOOKINGS_VIEW,)),
    'client_requests': (client_requests, (perms.BOOKINGS_VIEW,)),
    'talent_roster': (talent_roster, (perms.TALENT_VIEW,)),
    'active_models': (active_models, (perms.TALENT_VIEW,)),
    'upcoming_castings': (upcoming_castings, (perms.CASTINGS_VIEW,)),
    'talent_applications': (talent_applications, (perms.TALENT_VIEW,)),
    'upcoming_events': (upcoming_events, (perms.EVENTS_VIEW,)),
    'active_event_projects': (active_event_projects, (perms.EVENTS_VIEW,)),
    'event_calendar': (event_calendar, (perms.EVENTS_VIEW,)),
    'event_staffing': (event_staffing, (perms.EVENTS_VIEW,)),
    'pending_event_confirmations': (pending_event_confirmations, (perms.EVENTS_VIEW,)),
    'creative_roster': (creative_roster, (perms.TALENT_VIEW, perms.PRODUCTIONS_VIEW)),
    'active_productions': (active_productions, (perms.PRODUCTIONS_VIEW,)),
    'upcoming_shoots': (upcoming_shoots, (perms.PRODUCTIONS_VIEW,)),
    'creative_availability': (creative_availability, (perms.TALENT_VIEW, perms.PRODUCTIONS_VIEW)),
    'pending_production_requests': (pending_production_requests, (perms.PRODUCTIONS_VIEW,)),
    'revenue_expenses': (revenue_expenses, (perms.FINANCE_VIEW,)),
    'pending_payments': (pending_payments, (perms.FINANCE_VIEW,)),
    'invoices': (invoices, (perms.FINANCE_VIEW,)),
    'monthly_financial': (monthly_financial, (perms.FINANCE_VIEW,)),
    'my_tasks': (my_tasks, ANYONE),
    'my_upcoming_jobs': (my_upcoming_jobs, ANYONE),
    'my_schedule': (my_schedule, ANYONE),
    'my_notifications': (my_notifications, ANYONE),
    'my_recent_activity': (my_recent_activity, ANYONE),
}


def build(ws, ids, now=None):
    now = now or timezone.now()
    result = {}
    for card_id in ids:
        entry = CARDS.get(card_id)
        if entry is None:
            result[card_id] = {'error': 'unknown'}
            continue
        fn, needed = entry
        if needed and not ws.has_any(*needed):
            result[card_id] = {'error': 'forbidden'}
            continue
        result[card_id] = fn(ws, now)
    return result
