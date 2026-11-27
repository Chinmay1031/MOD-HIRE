"""
Agency management API: the role workspaces, their dashboards, and every
agency record (bookings, talent, events, productions, finance, team, tasks).

Every endpoint starts with `workspace(request)` (permissions.py) and checks
the permission it needs; every query starts from `ws.agency`. Access is
enforced here, whatever the interface shows. Booked talent answer their
offers through the two `bookings/` endpoints.
"""
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.contrib.auth import login, password_validation
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncMonth
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from accounts.models import Role
from accounts.throttles import VerificationThrottle
from accounts.views import account_summary
from community.models import Currency
from community.views import choices, paginate
from profiles.models import AgencyInvitation

from . import access, cards, finance, queries
from . import permissions as perms
from . import tasks as task_rules
from .models import (
    AgencyEvent,
    AgencyRole,
    Assignment,
    AvailabilityBlock,
    BookingRequest,
    Casting,
    Expense,
    Invoice,
    Production,
    Shift,
    TalentApplication,
    TeamMember,
    TeamTask,
)
from .permissions import workspace
from .serializers import (
    AgencyEventSerializer,
    AssignmentSerializer,
    AssignmentUpdateSerializer,
    AvailabilityBlockSerializer,
    BookingRequestSerializer,
    CastingSerializer,
    ExpenseSerializer,
    InvoiceSerializer,
    MemberBriefSerializer,
    ProductionSerializer,
    ShiftSerializer,
    TalentApplicationSerializer,
    TalentCardSerializer,
    TalentOfferSerializer,
    TeamMemberSerializer,
    TeamTaskSerializer,
    display_name,
    talent_brief,
)

# How many names a dashboard card lists before "+X more".
CARD_PREVIEW = 3
MAX_SUMMARY_MONTHS = 24


def _ctx(ws, **extra):
    return {'agency': ws.agency, 'workspace': ws, **extra}


def _group(request, allow_all=False):
    group = request.query_params.get('group', 'all' if allow_all else 'models')
    if group == 'all' and allow_all:
        return queries.TALENT_ROLES
    if group not in queries.GROUPS:
        raise ValidationError({'group': 'Unknown group.'})
    return queries.GROUPS[group]


def _working_preview(assignments):
    rows = list(assignments.select_related('talent', 'talent__published_profile')[:CARD_PREVIEW])
    return {
        'count': assignments.count(),
        'people': [{**talent_brief(a.talent), 'assignment': a.title} for a in rows],
    }


# ---------- Workspace: who am I here, and as which role ----------


def _role_choice(role):
    return {'value': role, 'label': AgencyRole(role).label}


def workspace_payload(ws):
    profile = getattr(ws.agency, 'agencyprofile', None)
    return {
        'agency': {'id': str(ws.agency.pk), 'name': (profile.agency_name if profile else '') or display_name(ws.agency)},
        'is_owner_account': ws.is_owner_account,
        'member': None if ws.member is None else {'id': str(ws.member.pk), 'name': ws.member.name},
        'roles': [_role_choice(r) for r in ws.roles],
        'active_role': ws.active_roles[0],
        'active_roles': [_role_choice(r) for r in ws.active_roles],
        'preview_role': ws.preview_role,
        'can_preview': ws.can_preview,
        'preview_roles': [_role_choice(r) for r in AgencyRole.values] if ws.can_preview else [],
        'permissions': sorted(ws.permissions),
    }


@api_view(['GET'])
def workspace_view(request):
    return Response(workspace_payload(workspace(request)))


@api_view(['POST'])
def workspace_preview(request):
    """{role: <agency role> | null}. Only for people allowed to preview; the
    previewed permissions never exceed their own."""
    ws = workspace(request)
    if not ws.can_preview:
        raise PermissionDenied('Role preview is not available for your account.')
    role = request.data.get('role') or None
    if role is not None and role not in AgencyRole.values:
        raise ValidationError({'role': 'Unknown role.'})
    if role is None or role in ws.roles:
        request.session.pop(perms.PREVIEW_SESSION_KEY, None)
    else:
        request.session[perms.PREVIEW_SESSION_KEY] = role
    request._agency_workspace = None
    return Response(workspace_payload(workspace(request)))


@api_view(['GET'])
def dashboard(request):
    """?cards=a,b,c — the data for those dashboard cards (see cards.py)."""
    ws = workspace(request)
    ids = [c for c in request.query_params.get('cards', '').split(',') if c][:12]
    return Response({'cards': cards.build(ws, ids)})


@api_view(['GET'])
def options(request):
    workspace(request)
    return Response({
        'team_roles': choices(AgencyRole),
        'grantable_permissions': sorted(perms.GRANTABLE),
        'contract_statuses': choices(Assignment.Contract),
        'payment_statuses': choices(Assignment.Payment),
        'currencies': choices(Currency),
        'task_priorities': choices(TeamTask.Priority),
        'task_statuses': choices(TeamTask.Status),
        'request_statuses': choices(BookingRequest.Status),
        'request_groups': choices(BookingRequest.Group),
        'casting_statuses': choices(Casting.Status),
        'application_statuses': choices(TalentApplication.Status),
        'application_roles': choices(TalentApplication.Kind),
        'event_statuses': choices(AgencyEvent.Status),
        'production_kinds': choices(Production.Kind),
        'production_statuses': choices(Production.Status),
        'availability_kinds': choices(AvailabilityBlock.Kind),
        'invoice_directions': choices(Invoice.Direction),
        'invoice_statuses': choices(Invoice.Status),
        'expense_categories': choices(Expense.Category),
    })


@api_view(['GET'])
def people(request):
    """Team members work can be assigned to: names and roles only."""
    ws = workspace(request)
    ws.require_any(perms.TASKS_ASSIGN, perms.TEAM_VIEW, perms.EVENTS_MANAGE, perms.PRODUCTIONS_MANAGE)
    members = TeamMember.objects.filter(agency=ws.agency, is_active=True)
    return Response(MemberBriefSerializer(members, many=True).data)


# ---------- Overview (existing pages) ----------


@api_view(['GET'])
def overview(request):
    """The original four agency cards (kept for compatibility)."""
    ws = workspace(request)
    ws.require(perms.OVERVIEW)
    agency = ws.agency
    now = timezone.now()
    roster = queries.active(queries.roster(agency))
    working = queries.working(agency, now)
    duty = queries.on_duty(agency, now)
    return Response({
        'roster': {
            'models': roster.filter(role=Role.MODEL).count(),
            'creatives': roster.filter(role__in=queries.GROUPS['creatives']).count(),
        },
        'working_models': _working_preview(working.filter(talent__role=Role.MODEL)),
        'working_creatives': _working_preview(working.filter(talent__role__in=queries.GROUPS['creatives'])),
        'team': {
            'on_duty': duty.count(),
            'people': [{'id': str(m.pk), 'name': m.name} for m in duty[:4]],
        },
        'balance': None,
    })


def _date_param(request, name, default):
    raw = request.query_params.get(name)
    if not raw:
        return default
    try:
        return date.fromisoformat(raw)
    except ValueError:
        raise ValidationError({name: 'Use the format YYYY-MM-DD.'})


@api_view(['GET'])
def summary(request):
    """Agency overview for a date range, optionally for one talent group."""
    ws = workspace(request)
    ws.require(perms.OVERVIEW)
    agency = ws.agency
    now = timezone.now()
    today = timezone.localdate()
    start = _date_param(request, 'from', (today.replace(day=1) - timedelta(days=150)).replace(day=1))
    end = _date_param(request, 'to', today)
    if end < start:
        raise ValidationError({'to': 'The end date must be after the start date.'})
    if (end.year - start.year) * 12 + end.month - start.month >= MAX_SUMMARY_MONTHS:
        raise ValidationError({'from': f'Choose a range of at most {MAX_SUMMARY_MONTHS} months.'})
    tz = timezone.get_current_timezone()
    range_start = datetime.combine(start, time.min, tz)
    range_end = datetime.combine(end + timedelta(days=1), time.min, tz)

    roles = _group(request, allow_all=True)
    booked = queries.booked(agency).filter(talent__role__in=roles)
    in_range = booked.filter(starts_at__lt=range_end, ends_at__gt=range_start)
    completed = queries.completed(agency, now).filter(talent__role__in=roles, ends_at__gte=range_start, ends_at__lt=range_end)

    roster = queries.roster(agency)
    active_ids = set(queries.active(roster).values_list('pk', flat=True))
    roster_rows = []
    for role in roles:
        members = list(roster.filter(role=role).values_list('pk', flat=True))
        roster_rows.append({
            'role': role,
            'label': Role(role).label,
            'active': sum(1 for pk in members if pk in active_ids),
            'inactive': sum(1 for pk in members if pk not in active_ids),
        })

    # Booking fees are financial data: only shown with finance access.
    fees = {}
    show_fees = ws.has(perms.FINANCE_VIEW)
    if show_fees:
        for row in in_range.exclude(fee_amount=None).values('currency', 'payment_status').annotate(total=Sum('fee_amount')):
            entry = fees.setdefault(row['currency'], {'currency': row['currency'], 'paid': Decimal(0), 'outstanding': Decimal(0)})
            entry['paid' if row['payment_status'] == Assignment.Payment.PAID else 'outstanding'] += row['total']

    per_month = {
        row['month'].strftime('%Y-%m'): row['n']
        for row in completed.annotate(month=TruncMonth('ends_at')).values('month').annotate(n=Count('pk'))
    }
    months, cursor = [], start.replace(day=1)
    while cursor <= end:
        key = cursor.strftime('%Y-%m')
        months.append({'month': key, 'completed': per_month.get(key, 0)})
        cursor = (cursor + timedelta(days=32)).replace(day=1)

    related = ('talent', 'talent__published_profile')

    def bookings(rows):
        data = AssignmentSerializer(rows, many=True).data
        if not show_fees:  # fees and payment status are financial data
            for row in data:
                row['fee_amount'] = None
                row['payment_status'] = ''
        return data

    payments = in_range.exclude(fee_amount=None).select_related(*related).order_by('-starts_at')[:50] if show_fees else []
    return Response({
        'range': {'from': start, 'to': end},
        'roster': roster_rows,
        'assignments': {
            'working': queries.working(agency, now).filter(talent__role__in=roles).count(),
            'upcoming': queries.upcoming(agency, now).filter(talent__role__in=roles).count(),
            'completed': completed.count(),
            'open_offers': queries.offers(agency).filter(status=Assignment.Status.OFFERED, talent__role__in=roles).count(),
        },
        'fees': [{**f, 'paid': f'{f["paid"]:.2f}', 'outstanding': f'{f["outstanding"]:.2f}'} for f in fees.values()],
        'monthly': months,
        'current': bookings(queries.working(agency, now).filter(talent__role__in=roles).select_related(*related)),
        'recent': bookings(completed.select_related(*related).order_by('-ends_at')[:5]),
        'payments': AssignmentSerializer(payments, many=True).data,
        'team': {
            'size': TeamMember.objects.filter(agency=agency).count(),
            'active': TeamMember.objects.filter(agency=agency, is_active=True).count(),
            'on_duty': queries.on_duty(agency, now).count(),
        },
        'balance': None,
    })


# ---------- Talent directory and bookings ----------


def _group_permissions(roles):
    """Models are the talent side; photographers/videomakers also production's."""
    if set(roles) <= set(queries.GROUPS['creatives']):
        return (perms.TALENT_VIEW, perms.BOOKINGS_VIEW, perms.PRODUCTIONS_VIEW)
    return (perms.TALENT_VIEW, perms.BOOKINGS_VIEW)


@api_view(['GET'])
def talent(request):
    """The hiring directory for one group: published talent plus the agency's roster."""
    ws = workspace(request)
    roles = _group(request)
    ws.require_any(*_group_permissions(roles))
    agency = ws.agency
    now = timezone.now()
    users = queries.hireable(agency, roles).select_related('published_profile')
    q = request.query_params.get('q', '').strip()
    if q:
        users = users.filter(Q(display_name__icontains=q) | Q(first_name__icontains=q))
    city = request.query_params.get('city', '').strip()
    if city:
        users = users.filter(queries.city_filter(city))
    roster_ids = set(queries.roster(agency).values_list('pk', flat=True))
    working = {a.talent_id: a for a in queries.working(agency, now)}
    scope = request.query_params.get('scope', '')
    if scope == 'roster':
        users = users.filter(pk__in=roster_ids)
    elif scope == 'available':
        users = users.exclude(pk__in=working.keys())
    users = users.distinct().order_by('display_name', 'first_name')
    return paginate(request, users, TalentCardSerializer, {'roster_ids': roster_ids, 'working': working})


def _can_book(ws, talent_role):
    if ws.has(perms.BOOKINGS_MANAGE):
        return True
    return talent_role in queries.GROUPS['creatives'] and ws.has(perms.PRODUCTIONS_MANAGE)


@api_view(['GET', 'POST'])
def assignments(request):
    ws = workspace(request)
    agency = ws.agency
    if request.method == 'POST':
        ws.require_any(perms.BOOKINGS_MANAGE, perms.PRODUCTIONS_MANAGE)
        serializer = AssignmentSerializer(data=request.data, context=_ctx(ws, request=request))
        serializer.is_valid(raise_exception=True)
        if not _can_book(ws, serializer.validated_data['talent_id'].role):
            raise PermissionDenied('Your role can’t book this talent.')
        # TODO(notifications): tell the talent. Until then they see it on their homepage.
        serializer.save(agency=agency)
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    ws.require_any(perms.BOOKINGS_VIEW, perms.PRODUCTIONS_VIEW)
    state = request.query_params.get('state', 'working')
    if state not in queries.ASSIGNMENT_STATES:
        raise ValidationError({'state': 'Unknown state.'})
    roles = _group(request, allow_all=True)
    if not ws.has(perms.BOOKINGS_VIEW):
        roles = [r for r in roles if r in queries.GROUPS['creatives']]
    rows = queries.ASSIGNMENT_STATES[state](agency, timezone.now()).filter(talent__role__in=roles)
    production = request.query_params.get('production')
    if production:
        rows = rows.filter(production_id=production)
    return paginate(request, rows.select_related('talent', 'talent__published_profile'), AssignmentSerializer)


@api_view(['PATCH'])
def assignment_detail(request, assignment_id):
    ws = workspace(request)
    assignment = get_object_or_404(Assignment, pk=assignment_id, agency=ws.agency)
    fields = set(request.data)
    if fields & {'status', 'contract_status', 'notes'} and not _can_book(ws, assignment.talent.role):
        raise PermissionDenied('Your role can’t change this booking.')
    if 'payment_status' in fields:
        ws.require_any(perms.FINANCE_MANAGE, perms.BOOKINGS_MANAGE)
    serializer = AssignmentUpdateSerializer(assignment, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(AssignmentSerializer(assignment).data)


# ---------- The talent's side ----------


@api_view(['GET'])
def my_bookings(request):
    """Offers waiting for an answer, and accepted bookings that haven't ended."""
    mine = Assignment.objects.filter(talent=request.user).select_related('agency', 'agency__agencyprofile')
    now = timezone.now()
    return Response({
        'offers': TalentOfferSerializer(mine.filter(status=Assignment.Status.OFFERED, ends_at__gt=now), many=True).data,
        'booked': TalentOfferSerializer(mine.filter(status=Assignment.Status.ACCEPTED, ends_at__gt=now), many=True).data,
    })


@api_view(['POST'])
def respond_to_booking(request, assignment_id):
    accept = request.data.get('accept')
    if not isinstance(accept, bool):
        raise ValidationError({'accept': 'Send true to accept or false to decline.'})
    # Locked, so a double click or a cancellation at the same moment can't both win.
    with transaction.atomic():
        assignment = get_object_or_404(Assignment.objects.select_for_update(), pk=assignment_id, talent=request.user)
        if assignment.status != Assignment.Status.OFFERED:
            raise ValidationError({'detail': 'This offer is no longer open.'})
        if assignment.ends_at <= timezone.now():
            raise ValidationError({'detail': 'This offer has expired.'})
        assignment.status = Assignment.Status.ACCEPTED if accept else Assignment.Status.DECLINED
        assignment.responded_at = timezone.now()
        assignment.save(update_fields=['status', 'responded_at'])
    return Response(TalentOfferSerializer(assignment).data)


# ---------- Generic record endpoints ----------


def _records(model, serializer_class, view_perms, manage_perms, filters=None):
    """List/create and detail views for one agency-owned model."""

    @api_view(['GET', 'POST'])
    def collection(request):
        ws = workspace(request)
        if request.method == 'POST':
            ws.require_any(*manage_perms)
            serializer = serializer_class(data=request.data, context=_ctx(ws))
            serializer.is_valid(raise_exception=True)
            serializer.save(agency=ws.agency)
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        ws.require_any(*view_perms)
        rows = model.objects.filter(agency=ws.agency)
        if filters:
            rows = filters(request, rows)
        return paginate(request, rows, serializer_class, _ctx(ws))

    @api_view(['GET', 'PATCH', 'DELETE'])
    def detail(request, pk):
        ws = workspace(request)
        obj = get_object_or_404(model, pk=pk, agency=ws.agency)
        if request.method == 'GET':
            ws.require_any(*view_perms)
            return Response(serializer_class(obj, context=_ctx(ws)).data)
        ws.require_any(*manage_perms)
        if request.method == 'DELETE':
            obj.delete()
            return Response(status=status.HTTP_204_NO_CONTENT)
        serializer = serializer_class(obj, data=request.data, partial=True, context=_ctx(ws))
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    return collection, detail


def _status_filter(request, rows):
    value = request.query_params.get('status')
    return rows.filter(status=value) if value else rows


def _upcoming_filter(request, rows):
    rows = _status_filter(request, rows)
    when = request.query_params.get('when')
    now = timezone.now()
    if when == 'upcoming':
        rows = rows.filter(ends_at__gt=now)
    elif when == 'past':
        rows = rows.filter(ends_at__lte=now).order_by('-starts_at')
    return rows


booking_requests, booking_request_detail = _records(
    BookingRequest, BookingRequestSerializer, (perms.BOOKINGS_VIEW,), (perms.BOOKINGS_MANAGE,), _status_filter
)
castings, casting_detail = _records(
    Casting, CastingSerializer, (perms.CASTINGS_VIEW,), (perms.CASTINGS_MANAGE,), _status_filter
)
applications, application_detail = _records(
    TalentApplication, TalentApplicationSerializer, (perms.TALENT_VIEW,), (perms.TALENT_MANAGE,), _status_filter
)
agency_events, agency_event_detail = _records(
    AgencyEvent, AgencyEventSerializer, (perms.EVENTS_VIEW,), (perms.EVENTS_MANAGE,), _upcoming_filter
)
productions, production_detail = _records(
    Production, ProductionSerializer, (perms.PRODUCTIONS_VIEW,), (perms.PRODUCTIONS_MANAGE,), _status_filter
)
invoices, invoice_detail = _records(
    Invoice, InvoiceSerializer, (perms.FINANCE_VIEW,), (perms.FINANCE_MANAGE,),
    lambda request, rows: _status_filter(request, rows).filter(
        **({'direction': request.query_params['direction']} if request.query_params.get('direction') else {})
    ),
)
expenses, expense_detail = _records(Expense, ExpenseSerializer, (perms.FINANCE_VIEW,), (perms.FINANCE_MANAGE,))


@api_view(['POST'])
def decide_booking_request(request, pk):
    """{decision: 'confirm' | 'reject', talent_id?, fee_amount?}. Confirming with a
    talent sends them a booking offer for the requested dates."""
    ws = workspace(request)
    ws.require(perms.BOOKINGS_MANAGE)
    with transaction.atomic():
        req = get_object_or_404(BookingRequest.objects.select_for_update(), pk=pk, agency=ws.agency)
        if req.status != BookingRequest.Status.NEW:
            raise ValidationError({'detail': 'This request has already been answered.'})
        decision = request.data.get('decision')
        if decision not in ('confirm', 'reject'):
            raise ValidationError({'decision': 'Send confirm or reject.'})
        if decision == 'confirm' and request.data.get('talent_id'):
            offer = AssignmentSerializer(
                data={
                    'talent_id': request.data['talent_id'], 'title': req.title, 'client_name': req.client_name,
                    'city': req.city, 'country': req.country, 'starts_at': req.starts_at, 'ends_at': req.ends_at,
                    'fee_amount': request.data.get('fee_amount') or None, 'currency': req.currency, 'notes': req.notes,
                },
                context=_ctx(ws, request=request),
            )
            offer.is_valid(raise_exception=True)
            req.assignment = offer.save(agency=ws.agency)
        req.status = BookingRequest.Status.CONFIRMED if decision == 'confirm' else BookingRequest.Status.REJECTED
        req.decided_at = timezone.now()
        req.save(update_fields=['status', 'decided_at', 'assignment'])
    return Response(BookingRequestSerializer(req, context=_ctx(ws)).data)


@api_view(['POST'])
def decide_application(request, pk):
    """{decision: 'review' | 'accept' | 'reject'}. Accepting invites the person
    to the agency's roster (they confirm it from their own account)."""
    ws = workspace(request)
    ws.require(perms.TALENT_MANAGE)
    application = get_object_or_404(TalentApplication, pk=pk, agency=ws.agency)
    decision = request.data.get('decision')
    new_status = {
        'review': TalentApplication.Status.REVIEWING,
        'accept': TalentApplication.Status.ACCEPTED,
        'reject': TalentApplication.Status.REJECTED,
    }.get(decision)
    if new_status is None:
        raise ValidationError({'decision': 'Send review, accept or reject.'})
    if application.status in (TalentApplication.Status.ACCEPTED, TalentApplication.Status.REJECTED):
        raise ValidationError({'detail': 'This application has already been decided.'})
    invited = False
    if new_status == TalentApplication.Status.ACCEPTED:
        open_invite = AgencyInvitation.objects.filter(
            agency=ws.agency, email__iexact=application.email,
            status__in=[AgencyInvitation.Status.PENDING, AgencyInvitation.Status.ACCEPTED],
        )
        if not open_invite.exists():
            AgencyInvitation.objects.create(agency=ws.agency, email=application.email.lower(), invited_role=application.role)
            invited = True
    application.status = new_status
    application.decided_at = timezone.now() if new_status != TalentApplication.Status.REVIEWING else None
    application.save(update_fields=['status', 'decided_at'])
    return Response({**TalentApplicationSerializer(application, context=_ctx(ws)).data, 'invited': invited})


# ---------- Availability ----------


@api_view(['GET', 'POST'])
def availability(request):
    """Talent blocks need talent access; members may always manage their own."""
    ws = workspace(request)
    if request.method == 'POST':
        serializer = AvailabilityBlockSerializer(data=request.data, context=_ctx(ws))
        serializer.is_valid(raise_exception=True)
        _require_availability_manage(ws, serializer.validated_data.get('talent'), serializer.validated_data.get('member'))
        serializer.save(agency=ws.agency)
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    now = timezone.now()
    rows = AvailabilityBlock.objects.filter(agency=ws.agency, ends_at__gt=now).select_related('talent', 'member')
    visible = Q(member__in=ws.me_members())
    if ws.has_any(perms.TALENT_VIEW, perms.PRODUCTIONS_VIEW, perms.BOOKINGS_VIEW):
        visible |= Q(talent__isnull=False)
    if ws.has(perms.TEAM_VIEW):
        visible |= Q(member__isnull=False)
    rows = rows.filter(visible)
    who = request.query_params.get('who')
    if who == 'talent':
        rows = rows.filter(talent__isnull=False)
    elif who == 'members':
        rows = rows.filter(member__isnull=False)
    elif who == 'me':
        rows = rows.filter(member__in=ws.me_members())
    return Response(AvailabilityBlockSerializer(rows[:200], many=True, context=_ctx(ws)).data)


def _require_availability_manage(ws, talent_user, member):
    if talent_user is not None:
        ws.require_any(perms.TALENT_MANAGE, perms.BOOKINGS_MANAGE, perms.PRODUCTIONS_MANAGE)
    elif member is not None:
        own = ws.member is not None and member.pk == ws.member.pk and not ws.preview_role
        if not own:
            ws.require(perms.TEAM_MANAGE)


@api_view(['DELETE'])
def availability_detail(request, pk):
    ws = workspace(request)
    block = get_object_or_404(AvailabilityBlock, pk=pk, agency=ws.agency)
    _require_availability_manage(ws, block.talent, block.member)
    block.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


# ---------- Finance ----------


@api_view(['GET'])
def finance_overview(request):
    ws = workspace(request)
    ws.require(perms.FINANCE_VIEW)
    today = timezone.localdate()
    return Response({
        'this_month': finance.this_month(ws.agency, today),
        'last_month': finance.previous_month(ws.agency, today),
        'year_to_date': finance.year_to_date(ws.agency, today),
        'net_recorded': finance.net_recorded(ws.agency),
        'open': finance.open_invoices(ws.agency, today),
        'counts': finance.invoice_counts(ws.agency, today),
        'monthly': finance.monthly(ws.agency, months=12, today=today),
    })


# ---------- Team ----------


def _team_context(ws):
    return _ctx(ws, on_duty=set(queries.on_duty(ws.agency, timezone.now()).values_list('pk', flat=True)))


def _member_permissions(member):
    return perms.permissions_for_roles(member.roles, member.granted_permissions)


def _require_no_more_access(ws, member):
    if not _member_permissions(member) <= ws.permissions:
        raise PermissionDenied('This person has access you don’t have, so only someone with more access can change them.')


def _require_can_manage_member(ws, member):
    ws.require(perms.TEAM_MANAGE)
    if ws.member is not None and member.pk == ws.member.pk:
        raise PermissionDenied('You can’t change your own role or access.')
    _require_no_more_access(ws, member)


@api_view(['GET', 'POST'])
def team(request):
    ws = workspace(request)
    if request.method == 'POST':
        ws.require(perms.TEAM_MANAGE)
        serializer = TeamMemberSerializer(data=request.data, context=_team_context(ws))
        serializer.is_valid(raise_exception=True)
        serializer.save(agency=ws.agency)
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    ws.require(perms.TEAM_VIEW)
    agency = ws.agency
    profile = getattr(agency, 'agencyprofile', None)
    open_tasks = Count('tasks', filter=~Q(tasks__status=TeamTask.Status.COMPLETED))
    members = TeamMember.objects.filter(agency=agency).select_related('user').annotate(open_tasks=open_tasks)
    return Response({
        'company': {
            'name': (profile.agency_name if profile else '') or display_name(agency),
            'type': profile.get_agency_type_display() if profile and profile.agency_type else '',
            'city': profile.city if profile else '',
            'country': profile.country if profile else '',
            'website': profile.website if profile else '',
            'verification_status': profile.verification_status if profile else '',
        },
        'members': TeamMemberSerializer(members, many=True, context=_team_context(ws)).data,
    })


@api_view(['PATCH', 'DELETE'])
def team_member(request, member_id):
    ws = workspace(request)
    member = get_object_or_404(TeamMember.objects.select_related('user'), pk=member_id, agency=ws.agency)
    _require_can_manage_member(ws, member)
    if request.method == 'DELETE':
        with transaction.atomic():
            access.revoke(member)
            member.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    serializer = TeamMemberSerializer(member, data=request.data, partial=True, context=_team_context(ws))
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        serializer.save()
        access.set_active(member, member.is_active)
    return Response(serializer.data)


@api_view(['POST'])
def team_member_invite(request, member_id):
    """Give the member their own sign-in (emails a link to set a password)."""
    ws = workspace(request)
    ws.require(perms.TEAM_ACCESS)
    member = get_object_or_404(TeamMember.objects.select_related('user', 'agency'), pk=member_id, agency=ws.agency)
    _require_can_manage_member(ws, member)
    try:
        access.invite(member)
    except access.InviteError as exc:
        raise ValidationError({'detail': str(exc)})
    return Response(TeamMemberSerializer(member, context=_team_context(ws)).data)


@api_view(['POST'])
def team_member_revoke(request, member_id):
    ws = workspace(request)
    ws.require(perms.TEAM_ACCESS)
    member = get_object_or_404(TeamMember.objects.select_related('user'), pk=member_id, agency=ws.agency)
    _require_can_manage_member(ws, member)
    access.revoke(member)
    return Response(TeamMemberSerializer(member, context=_team_context(ws)).data)


@api_view(['GET', 'POST'])
def shifts(request):
    """Shifts running now or starting in the next 14 days."""
    ws = workspace(request)
    if request.method == 'POST':
        ws.require(perms.TEAM_MANAGE)
        serializer = ShiftSerializer(data=request.data, context=_ctx(ws, request=request))
        serializer.is_valid(raise_exception=True)
        _require_no_more_access(ws, TeamMember.objects.get(pk=serializer.validated_data['member_id']))
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    now = timezone.now()
    rows = Shift.objects.filter(member__agency=ws.agency, ends_at__gt=now, starts_at__lt=now + timedelta(days=14))
    if not ws.has(perms.TEAM_VIEW):
        rows = rows.filter(member__in=ws.me_members())
    return Response(ShiftSerializer(rows, many=True).data)


@api_view(['DELETE'])
def shift_detail(request, shift_id):
    ws = workspace(request)
    ws.require(perms.TEAM_MANAGE)
    shift = get_object_or_404(Shift.objects.select_related('member'), pk=shift_id, member__agency=ws.agency)
    _require_no_more_access(ws, shift.member)
    shift.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


# ---------- Tasks: one system, filtered per role ----------

TASK_RELATED = ('member', 'created_by', 'related_assignment', 'related_event', 'related_production',
                'related_casting', 'related_talent')


@api_view(['GET', 'POST'])
def tasks(request):
    """GET ?scope=mine|all (all = everything this workspace may see), ?status=
    todo|in_progress|completed|overdue|open. POST creates a task."""
    ws = workspace(request)
    if request.method == 'POST':
        serializer = TeamTaskSerializer(data=request.data, context=_ctx(ws))
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        extra = {'created_by': None if ws.preview_role else ws.member}
        # With tasks.assign, work can go to anyone or any role: giving someone a
        # task doesn't give them any access. Without it, only to oneself.
        if not ws.has(perms.TASKS_ASSIGN):
            for_others = bool(data.get('shared_with')) or (
                bool(data.get('assigned_role')) and data['assigned_role'] not in ws.active_roles
            )
            if for_others:
                raise PermissionDenied('Your role can only create tasks for yourself.')
            if data.get('member') is not None and (ws.member is None or data['member'].pk != ws.member.pk):
                raise PermissionDenied('Your role can only create tasks for yourself.')
            if ws.member is not None and not ws.preview_role:
                extra['member'] = ws.member
                extra['assigned_role'] = ''  # not every holder of the role
            else:
                extra['assigned_role'] = ws.active_roles[0]
        task = serializer.save(agency=ws.agency, **extra)
        return Response(TeamTaskSerializer(task, context=_ctx(ws)).data, status=status.HTTP_201_CREATED)
    scope = request.query_params.get('scope', 'mine')
    rows = task_rules.mine(ws) if scope == 'mine' else task_rules.visible(ws)
    rows = task_rules.with_status(rows, request.query_params.get('status', ''))
    priority = request.query_params.get('priority')
    if priority:
        rows = rows.filter(priority=priority)
    return paginate(
        request, rows.select_related(*TASK_RELATED).prefetch_related('shared_with'), TeamTaskSerializer, _ctx(ws)
    )


# Fields anyone who can see a task may change: its progress.
TASK_PROGRESS_FIELDS = {'status', 'progress'}


@api_view(['GET', 'PATCH', 'DELETE'])
def task_detail(request, task_id):
    ws = workspace(request)
    task = get_object_or_404(task_rules.visible(ws).select_related(*TASK_RELATED), pk=task_id)
    if request.method == 'GET':
        return Response(TeamTaskSerializer(task, context=_ctx(ws)).data)
    if request.method == 'DELETE':
        if not task_rules.can_edit(ws, task):
            raise PermissionDenied('Only the person who created this task, or a manager, can delete it.')
        task.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    if not set(request.data) <= TASK_PROGRESS_FIELDS and not task_rules.can_edit(ws, task):
        raise PermissionDenied('You can update the progress of this task, but not change it.')
    if not ws.has(perms.TASKS_ASSIGN) and set(request.data) & {'member_id', 'assigned_role', 'shared_with_ids'}:
        raise PermissionDenied('Your role can’t reassign tasks.')
    serializer = TeamTaskSerializer(task, data=request.data, partial=True, context=_ctx(ws))
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)


# ---------- The signed-in team member's own account ----------


@api_view(['GET'])
def me(request):
    ws = workspace(request)
    member = ws.member
    return Response({
        'workspace': workspace_payload(ws),
        'member': None if member is None else {
            'id': str(member.pk), 'name': member.name, 'email': member.email, 'department': member.department,
            'roles': [_role_choice(r) for r in member.roles],
            'granted_permissions': member.granted_permissions,
        },
    })


@api_view(['POST'])
def change_password(request):
    """For team members (the agency account changes its password elsewhere)."""
    ws = workspace(request)
    if ws.member is None:
        raise PermissionDenied('Only team members change their password here.')
    user = request.user
    if not user.check_password(request.data.get('current_password', '')):
        raise ValidationError({'current_password': 'Your current password is incorrect.'})
    new = request.data.get('new_password', '')
    try:
        password_validation.validate_password(new, user)
    except DjangoValidationError as exc:
        raise ValidationError({'new_password': list(exc.messages)})
    user.set_password(new)
    user.save(update_fields=['password'])
    login(request, user)  # keep this session; other sessions end with the old password
    return Response(status=status.HTTP_204_NO_CONTENT)


# ---------- Accepting a team invitation (signed out) ----------


@api_view(['GET', 'POST'])
@permission_classes([AllowAny])
@throttle_classes([VerificationThrottle])
def join(request):
    """GET ?token= shows who the invitation is for; POST {token, password} sets
    the password and signs the member in."""
    token = request.query_params.get('token', '') if request.method == 'GET' else request.data.get('token', '')
    try:
        member = access.read_token(str(token))
    except access.InviteError as exc:
        return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    if request.method == 'GET':
        return Response({
            'agency_name': access.agency_name(member.agency),
            'name': member.name,
            'email': member.user.email,
            'roles': [_role_choice(r) for r in member.roles],
        })
    password = request.data.get('password', '')
    try:
        password_validation.validate_password(password, member.user)
    except DjangoValidationError as exc:
        raise ValidationError({'password': list(exc.messages)})
    user = access.accept(member, password)
    login(request, user, backend='django.contrib.auth.backends.ModelBackend')
    return Response(account_summary(user))
