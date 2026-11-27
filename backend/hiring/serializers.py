from django.db.models import Count
from django.utils import timezone
from rest_framework import serializers

from agency.serializers import display_name, profile_photo
from dashboard import drafts

from . import negotiation
from .models import Application, ApplicationEvent

S = Application.Status


def status_label(app):
    """The status as the people involved read it."""
    job = app.job
    if app.status == S.INVITED:
        return 'Invited — awaiting professional response'
    if app.status == S.REQUESTED:
        return 'Negotiation requested — awaiting client'
    if app.status == S.COUNTERED:
        if app.client_counteroffers >= Application.MAX_CLIENT_COUNTEROFFERS:
            return 'Client final counteroffer — Round 2'
        return 'Client counteroffer — Round 1'
    if app.status == S.AGREED:
        if job.is_urgent:
            return 'Applied at fixed price — awaiting client selection'
        return 'Price agreed — awaiting client selection'
    return app.get_status_display()


def awaiting(app):
    if app.status in (S.INVITED, S.COUNTERED):
        return 'professional'
    if app.status in (S.REQUESTED, S.AGREED, S.WAITLISTED):
        return 'client'
    return None


def professional_brief(user):
    profile = drafts.profile_of(user) if user.role in drafts.DASHBOARD_ROLES else None
    published = profile is not None and profile.is_published and hasattr(user, 'published_profile')
    data = user.published_profile.public_data if published else {}
    return {
        'id': str(user.pk),
        'name': _name(user),
        'role': user.role,
        'photo': profile_photo(user) if profile is not None else None,
        'city': data.get('city') or (profile.city if profile else ''),
        'specializations': data.get('specializations', []),
        'availability_label': data.get('availability_label', ''),
        'is_published': published,
    }


def _name(user):
    if user.role == 'agency':
        profile = getattr(user, 'agencyprofile', None)
        return (profile.agency_name if profile else '') or display_name(user)
    return display_name(user)


def job_brief(job):
    return {
        'id': str(job.pk), 'title': job.title, 'brand_name': job.brand_name, 'currency': job.currency,
        'budget_unit': job.budget_unit, 'budget_unit_label': job.get_budget_unit_display(), 'pricing': job.pricing,
        'shoot_starts_at': job.shoot_starts_at, 'shoot_date': job.shoot_date, 'city': job.city, 'country': job.country,
        'status': job.status, 'positions': job.positions, 'is_private': job.is_private,
    }


class EventSerializer(serializers.ModelSerializer):
    action_label = serializers.CharField(source='get_action_display')

    class Meta:
        model = ApplicationEvent
        fields = ['actor', 'action', 'action_label', 'amount', 'round', 'note', 'status_after', 'created_at']


def application_data(app, user, with_events=True):
    """One application as `user` (the professional or the poster) sees it."""
    is_poster = user.pk == app.job.posted_by_id
    data = {
        'id': str(app.id),
        'job': job_brief(app.job),
        'professional': professional_brief(app.professional),
        'status': app.status,
        'status_label': status_label(app),
        'awaiting': awaiting(app),
        'is_final_offer': app.status == S.COUNTERED and app.client_counteroffers >= Application.MAX_CLIENT_COUNTEROFFERS,
        # The price the professional can simply accept (hidden budgets stay hidden from them).
        'initial_price': _money(app.initial_price) if is_poster or app.job.show_budget or app.job.is_urgent else None,
        'requested_price': _money(_first_request(app)),
        'current_price': _money(app.current_price),
        'agreed_price': _money(app.agreed_price),
        'client_counteroffers': app.client_counteroffers,
        'max_counteroffers': Application.MAX_CLIENT_COUNTEROFFERS,
        'actions': negotiation.actions_for(app, user),
        'booking_id': str(app.assignment_id) if app.assignment_id else None,
        'created_at': app.created_at,
        'updated_at': app.updated_at,
    }
    if with_events:
        data['events'] = EventSerializer(app.events.all(), many=True).data
    return data


def _money(value):
    """Prices travel as strings with two decimals, like every amount in the API."""
    return None if value is None else f'{value:.2f}'


def _first_request(app):
    for event in app.events.all():
        if event.action == ApplicationEvent.Action.REQUESTED:
            return event.amount
    return None


def job_extras(job, user):
    """Added to a job's detail: who can apply, the viewer's application, the poster's candidate counts."""
    if user is None or not user.is_authenticated:
        return {}
    extras = {'is_urgent': job.is_urgent}
    if job.posted_by_id == user.pk:
        counts = dict(job.applications.values_list('status').annotate(n=Count('pk')))
        extras['candidates'] = {
            'total': sum(counts.values()),
            'awaiting_you': counts.get(S.REQUESTED, 0) + counts.get(S.AGREED, 0),
            'hired': counts.get(S.HIRED, 0),
            'waitlisted': counts.get(S.WAITLISTED, 0),
        }
        return extras
    mine = job.applications.filter(professional=user).select_related('job').first()
    extras['my_application'] = application_data(mine, user) if mine else None
    extras['apply_blocked'] = None if mine else negotiation.can_apply(job, user, timezone.now())
    return extras
