"""
Hiring API: applying to jobs and negotiating (professionals), choosing
candidates (whoever posted the job), and the client's Find & Hire flow and
Work & Payments overview.

The rules themselves are in negotiation.py; these views check who may call
them and shape the answers.
"""
from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, Q
from django.db.models.functions import TruncMonth
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers as drf
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from accounts.models import Role
from agency import queries as agency_queries
from agency.models import Assignment
from community.models import BudgetUnit, Currency, Job, JobCategory, JobStatus, JobType
from community.serializers import JobWriteSerializer
from community.views import choices, paginate
from profiles.models import Specialization

from . import negotiation
from .models import Application
from .serializers import application_data, professional_brief

User = get_user_model()

# Find & Hire: the three professional groups.
GROUPS = {
    'models': {'label': 'Models & Talents', 'roles': [Role.MODEL]},
    'creatives': {'label': 'Photographers & Videomakers', 'roles': [Role.PHOTOGRAPHER, Role.VIDEOMAKER]},
    # Production staff are photographers and videomakers who work events and productions.
    'events': {
        'label': 'Event & Production Staff', 'roles': [Role.PHOTOGRAPHER, Role.VIDEOMAKER],
        'specializations': ['events', 'behind-the-scenes'],
    },
}
ROLE_CATEGORY = {Role.MODEL: JobCategory.MODEL, Role.PHOTOGRAPHER: JobCategory.PHOTOGRAPHER, Role.VIDEOMAKER: JobCategory.VIDEOMAKER}
MAX_SELECTED = 20


def _client(request):
    user = request.user
    if user.role != Role.CLIENT or user.onboarding_completed_at is None:
        raise PermissionDenied('Find & Hire and Work & Payments are for client accounts.')
    return user


def _related(qs):
    return qs.select_related('job', 'job__posted_by', 'professional', 'professional__published_profile').prefetch_related('events')


# ---------- Applying and negotiating ----------


@api_view(['POST'])
def apply(request, job_id):
    """{action: 'accept' | 'negotiate', price?, note?}"""
    job = get_object_or_404(Job, pk=job_id)
    app = negotiation.apply(job, request.user, request.data.get('action'), request.data.get('price'), request.data.get('note'))
    return Response(application_data(_related(Application.objects).get(pk=app.pk), request.user), status=status.HTTP_201_CREATED)


@api_view(['GET'])
def job_applications(request, job_id):
    """The poster's candidates for one job, with their negotiation state."""
    job = get_object_or_404(Job, pk=job_id)
    if job.posted_by_id != request.user.pk:
        raise PermissionDenied('Only the person who posted this job sees its candidates.')
    apps = _related(job.applications.all())
    return Response({
        'job': {
            'id': str(job.pk), 'title': job.title, 'pricing': job.pricing, 'positions': job.positions,
            'currency': job.currency, 'budget_amount': job.budget_amount, 'budget_unit': job.budget_unit,
            'status': job.status, 'is_private': job.is_private,
        },
        'results': [application_data(a, request.user) for a in apps],
    })


@api_view(['GET'])
def my_applications(request):
    """The professional's own applications; `?open=1` only those still in play."""
    apps = Application.objects.filter(professional=request.user)
    if request.query_params.get('open'):
        apps = apps.filter(status__in=Application.OPEN)
    return Response([application_data(a, request.user) for a in _related(apps)[:100]])


def _participant_app(request, app_id):
    app = get_object_or_404(_related(Application.objects), pk=app_id)
    if request.user.pk not in (app.professional_id, app.job.posted_by_id):
        raise PermissionDenied('This application is not yours.')
    return app


@api_view(['GET'])
def application_detail(request, app_id):
    return Response(application_data(_participant_app(request, app_id), request.user))


@api_view(['POST'])
def respond(request, app_id):
    """The professional: {action: accept | negotiate | decline, price?, note?}"""
    _participant_app(request, app_id)
    negotiation.respond(app_id, request.user, request.data.get('action'), request.data.get('price'), request.data.get('note'))
    return Response(application_data(_related(Application.objects).get(pk=app_id), request.user))


@api_view(['POST'])
def decide(request, app_id):
    """The poster: {action: accept_price | counter | waitlist | hire | reject, price?, note?}"""
    _participant_app(request, app_id)
    negotiation.decide(app_id, request.user, request.data.get('action'), request.data.get('price'), request.data.get('note'))
    return Response(application_data(_related(Application.objects).get(pk=app_id), request.user))


# ---------- Find & Hire (clients) ----------


@api_view(['GET'])
def hire_options(request):
    _client(request)
    specs = defaultdict(list)
    for s in Specialization.objects.filter(is_active=True, role__in=[Role.MODEL, Role.PHOTOGRAPHER, Role.VIDEOMAKER]):
        specs[s.role].append({'value': s.slug, 'label': s.label, 'role': s.role})
    groups = []
    for key, g in GROUPS.items():
        options = [spec for role in g['roles'] for spec in specs[role]]
        if 'specializations' in g:
            options = [o for o in options if o['value'] in g['specializations']]
        groups.append({
            'key': key, 'label': g['label'],
            'roles': [{'value': r, 'label': Role(r).label} for r in g['roles']],
            'specializations': options,
        })
    return Response({
        'groups': groups,
        'job_types': choices(JobType),
        'currencies': choices(Currency),
        'budget_units': choices(BudgetUnit),
    })


class _ProfessionalCard(drf.BaseSerializer):
    def to_representation(self, user):
        return {**professional_brief(user), 'role_label': Role(user.role).label, 'country': _country(user)}


def _country(user):
    data = getattr(getattr(user, 'published_profile', None), 'public_data', None) or {}
    return data.get('country', '')


def _spec_filter(slugs):
    return (
        Q(modelprofile__specializations__slug__in=slugs)
        | Q(photographerprofile__specializations__slug__in=slugs)
        | Q(videomakerprofile__specializations__slug__in=slugs)
    )


@api_view(['GET'])
def professionals(request):
    """Published professionals in one group: ?group=&specialization=&role=&q=&city="""
    _client(request)
    group = GROUPS.get(request.query_params.get('group', ''))
    if group is None:
        raise ValidationError({'group': 'Choose models, creatives or events.'})
    roles = group['roles']
    role = request.query_params.get('role')
    if role:
        if role not in roles:
            raise ValidationError({'role': 'Not in this group.'})
        roles = [role]
    users = agency_queries.published(agency_queries.active(User.objects.filter(role__in=roles)))
    if 'specializations' in group:
        users = users.filter(_spec_filter(group['specializations']))
    spec = request.query_params.get('specialization')
    if spec:
        users = users.filter(_spec_filter([spec]))
    text = request.query_params.get('q', '').strip()
    if text:
        users = users.filter(Q(display_name__icontains=text) | Q(first_name__icontains=text))
    city = request.query_params.get('city', '').strip()
    if city:
        users = users.filter(agency_queries.city_filter(city))
    users = users.select_related('published_profile').distinct().order_by('display_name', 'first_name')
    return paginate(request, users, _ProfessionalCard)


@api_view(['POST'])
def hire_request(request):
    """Step 7 of Find & Hire: a private job, and an invitation to each selected professional.

    Body: the job's fields (as for posting a job) plus `professional_ids` and `group`.
    """
    client = _client(request)
    ids = request.data.get('professional_ids') or []
    if not isinstance(ids, list) or not ids:
        raise ValidationError({'professional_ids': 'Select at least one professional.'})
    if len(ids) > MAX_SELECTED:
        raise ValidationError({'professional_ids': f'Select at most {MAX_SELECTED} professionals.'})
    group = GROUPS.get(request.data.get('group', ''))
    if group is None:
        raise ValidationError({'group': 'Choose a category.'})
    pool = agency_queries.published(agency_queries.active(User.objects.filter(role__in=group['roles'])))
    chosen = list(pool.filter(pk__in=ids).distinct())
    if len(chosen) != len(set(map(str, ids))):
        raise ValidationError({'professional_ids': 'Some selected professionals are no longer available.'})
    # The job is for whoever was selected: one kind of professional, or "other" when mixed.
    kinds = {ROLE_CATEGORY[u.role] for u in chosen}
    data = {
        **{k: v for k, v in request.data.items() if k not in ('professional_ids', 'group')},
        'status': JobStatus.OPEN,
        'category': kinds.pop() if len(kinds) == 1 else JobCategory.OTHER,
    }
    data.setdefault('positions', len(chosen))
    serializer = JobWriteSerializer(data=data)
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        job = serializer.save(posted_by=client, is_private=True)
        negotiation.invite(job, chosen)
    return Response({'job_id': str(job.pk), 'invited': len(chosen)}, status=status.HTTP_201_CREATED)


# ---------- Work & Payments (clients) ----------

ZERO = Decimal('0')


def _fmt(v):
    return f'{(v or ZERO):.2f}'


@api_view(['GET'])
def work_overview(request):
    """Payments, statistics and the archive of people the client has hired."""
    client = _client(request)
    now = timezone.now()
    bookings = (
        Assignment.objects.filter(agency=client, status=Assignment.Status.ACCEPTED)
        .select_related('talent', 'talent__published_profile', 'job')
        .order_by('-starts_at')
    )
    rows = list(bookings)

    totals = defaultdict(lambda: {'paid': ZERO, 'pending': ZERO, 'paid_count': 0, 'pending_count': 0})
    for b in rows:
        if b.fee_amount is None:
            continue
        t = totals[b.currency]
        if b.payment_status == Assignment.Payment.PAID:
            t['paid'] += b.fee_amount
            t['paid_count'] += 1
        else:
            t['pending'] += b.fee_amount
            t['pending_count'] += 1

    def booking(b):
        return {
            'id': str(b.pk), 'title': b.title, 'job_id': str(b.job_id) if b.job_id else None,
            'professional': {**professional_brief(b.talent), 'role_label': Role(b.talent.role).label},
            'starts_at': b.starts_at, 'ends_at': b.ends_at, 'amount': None if b.fee_amount is None else _fmt(b.fee_amount),
            'currency': b.currency, 'payment_status': b.payment_status, 'paid_at': b.paid_at,
            'state': 'completed' if b.ends_at <= now else 'running' if b.starts_at <= now else 'upcoming',
        }

    completed = [b for b in rows if b.ends_at <= now]
    first = (now - timedelta(days=330)).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    monthly_hires = {
        r['m'].strftime('%Y-%m'): r['n']
        for r in bookings.filter(starts_at__gte=first).annotate(m=TruncMonth('starts_at')).values('m').annotate(n=Count('pk'))
    }
    main_currency = max(totals, key=lambda c: totals[c]['paid'] + totals[c]['pending']) if totals else 'EUR'
    spend = defaultdict(lambda: ZERO)
    for b in rows:
        if b.payment_status == Assignment.Payment.PAID and b.paid_at and b.currency == main_currency and b.fee_amount:
            if b.paid_at >= first:
                spend[timezone.localtime(b.paid_at).strftime('%Y-%m')] += b.fee_amount
    months, cursor = [], first.date()
    for _ in range(12):
        key = cursor.strftime('%Y-%m')
        months.append({'month': key, 'hires': monthly_hires.get(key, 0), 'spent': _fmt(spend.get(key))})
        cursor = (cursor.replace(day=28) + timedelta(days=4)).replace(day=1)

    archive = {}
    for b in rows:
        entry = archive.setdefault(b.talent_id, {
            'professional': {**professional_brief(b.talent), 'role_label': Role(b.talent.role).label},
            'collaborations': 0, 'last_date': None, 'projects': [],
        })
        entry['collaborations'] += 1
        if entry['last_date'] is None or b.starts_at > entry['last_date']:
            entry['last_date'] = b.starts_at
        if b.title not in entry['projects']:
            entry['projects'].append(b.title)

    return Response({
        'payments': {
            'totals': [{'currency': c, 'paid': _fmt(t['paid']), 'pending': _fmt(t['pending']),
                        'paid_count': t['paid_count'], 'pending_count': t['pending_count']} for c, t in sorted(totals.items())],
            'history': [booking(b) for b in rows if b.fee_amount is not None][:100],
        },
        'stats': {
            'completed_jobs': len({b.job_id or b.pk for b in completed}),
            'completed_bookings': len(completed),
            'professionals_hired': len(archive),
            'currency': main_currency,
            'months': months,
        },
        'archive': sorted(archive.values(), key=lambda e: e['last_date'], reverse=True),
    })


@api_view(['POST'])
def record_payment(request, booking_id):
    """{paid: true | false}: the client records that they paid (or not yet) for a booking."""
    client = _client(request)
    booking = get_object_or_404(Assignment, pk=booking_id, agency=client, status=Assignment.Status.ACCEPTED)
    paid = request.data.get('paid')
    if not isinstance(paid, bool):
        raise ValidationError({'paid': 'Send true or false.'})
    booking.payment_status = Assignment.Payment.PAID if paid else Assignment.Payment.UNPAID
    booking.paid_at = timezone.now() if paid else None
    booking.save(update_fields=['payment_status', 'paid_at'])
    return Response({'id': str(booking.pk), 'payment_status': booking.payment_status, 'paid_at': booking.paid_at})
