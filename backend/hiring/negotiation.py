"""
The negotiation and selection rules, enforced here (never only in the UI).

    Poster publishes (or invites) → professional accepts or requests a price
    → poster accepts, counteroffers (at most 2 per candidate) or turns down
    → after the 2nd counteroffer the professional can only accept or decline
    → an agreed price waits for the poster: hire, waiting list, or not selected.

Urgent jobs have a fixed price: no requests, no counteroffers.
Every function locks the application row, so double clicks and simultaneous
actions can't both win, and records an ApplicationEvent.
"""
from datetime import datetime, time, timedelta
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from accounts.models import Role
from agency.models import Assignment
from community.models import Job, JobCategory, JobStatus

from . import notify
from .models import Application, ApplicationEvent

S = Application.Status
A = ApplicationEvent.Action
CLIENT = ApplicationEvent.Actor.CLIENT
PRO = ApplicationEvent.Actor.PROFESSIONAL

# Who may apply to which kind of job. Agencies may respond to any job.
ELIGIBLE_ROLES = {
    JobCategory.MODEL: {Role.MODEL, Role.AGENCY},
    JobCategory.PHOTOGRAPHER: {Role.PHOTOGRAPHER, Role.AGENCY},
    JobCategory.VIDEOMAKER: {Role.VIDEOMAKER, Role.AGENCY},
    JobCategory.OTHER: {Role.MODEL, Role.PHOTOGRAPHER, Role.VIDEOMAKER, Role.AGENCY},
}

MAX_NOTE = 300


def _fail(message):
    raise ValidationError({'detail': message})


def parse_price(raw):
    try:
        value = Decimal(str(raw)).quantize(Decimal('0.01'))
    except (InvalidOperation, ValueError, TypeError):
        raise ValidationError({'price': 'Enter a price, e.g. 450 or 450.00.'})
    if value <= 0 or value >= Decimal('100000000'):
        raise ValidationError({'price': 'Enter a price above zero.'})
    return value


def _note(raw):
    note = str(raw or '').strip()
    if len(note) > MAX_NOTE:
        raise ValidationError({'note': f'Keep the justification under {MAX_NOTE} characters.'})
    return note


def _offered_price(job):
    """The price a professional can simply accept, if the job shows one."""
    if job.budget_amount is None or not (job.show_budget or job.is_urgent):
        return None
    return job.budget_amount


def can_apply(job, user, now=None):
    """None if the user may apply, else the reason they can't."""
    now = now or timezone.now()
    if user.pk == job.posted_by_id:
        return 'You posted this job.'
    if user.role not in ELIGIBLE_ROLES.get(job.category, set()):
        return f'This job is for a {job.get_category_display().lower()}.'
    if user.onboarding_completed_at is None:
        return 'Finish your registration to apply.'
    if job.is_private:
        return 'This job is by invitation only.'
    if job.status != JobStatus.OPEN or job.deadline <= now:
        return 'Applications for this job are closed.'
    return None


# Once a job is closed, cancelled or full, its negotiations stop: only
# "decline" (professional) and "reject" (poster) remain.
INACTIVE = (JobStatus.CANCELLED, JobStatus.CLOSED, JobStatus.DRAFT, JobStatus.FILLED)


def _require_active(job, action):
    if job.status in INACTIVE and action not in ('decline', 'reject'):
        _fail('This job is no longer active, so its negotiations are closed.')


def _event(app, actor, action, amount=None, note='', round_=0):
    ApplicationEvent.objects.create(
        application=app, actor=actor, action=action, amount=amount, note=note, round=round_, status_after=app.status
    )


def _locked(app_id):
    return Application.objects.select_for_update().select_related('job', 'job__posted_by', 'professional').get(pk=app_id)


# ---------- The professional's side ----------


def apply(job, user, action, price=None, note=''):
    """`accept` the offered price (sent back as `price`, so a price that changed
    meanwhile is never accepted unseen), or `negotiate` with one's own."""
    note = _note(note)
    with transaction.atomic():
        job = Job.objects.select_for_update().get(pk=job.pk)  # re-read under the lock
        reason = can_apply(job, user)
        if reason:
            raise PermissionDenied(reason)
        offered = _offered_price(job)
        if Application.objects.filter(job=job, professional=user).exists():
            _fail('You have already applied to this job.')
        app = Application(job=job, professional=user, initial_price=job.budget_amount)
        if action == 'accept':
            if offered is None:
                _fail('This job has no published price to accept; propose yours instead.')
            if price is None or parse_price(price) != offered:
                _fail('The price of this job has changed. Check the new price before accepting.')
            app.status, app.current_price, app.agreed_price = S.AGREED, offered, offered
            app.save()
            _event(app, PRO, A.APPLIED, offered, note)
        elif action == 'negotiate':
            if job.is_urgent:
                _fail('This is an urgent job with a fixed price: it can’t be negotiated.')
            amount = parse_price(price)
            app.status, app.current_price = S.REQUESTED, amount
            app.save()
            _event(app, PRO, A.REQUESTED, amount, note)
        else:
            raise ValidationError({'action': 'Choose accept or negotiate.'})
    notify.to_poster(app)
    return app


def respond(app_id, user, action, price=None, note=''):
    """The professional answers an invitation or a counteroffer."""
    note = _note(note)
    with transaction.atomic():
        app = _locked(app_id)
        if app.professional_id != user.pk:
            raise PermissionDenied('This is not your application.')
        job = app.job
        _require_active(job, action)
        if app.status == S.INVITED:
            if action == 'accept':
                # The price in the invitation, whatever the job says now.
                offered = app.current_price
                if offered is None:
                    _fail('No price was offered; propose yours instead.')
                app.status, app.agreed_price = S.AGREED, offered
                _save(app, PRO, A.ACCEPTED, offered, note)
            elif action == 'negotiate':
                _request(app, price, note)
            elif action == 'decline':
                app.status = S.DECLINED
                _save(app, PRO, A.DECLINED, None, note)
            else:
                raise ValidationError({'action': 'Choose accept, negotiate or decline.'})
        elif app.status == S.COUNTERED:
            if action == 'accept':
                app.status, app.agreed_price = S.AGREED, app.current_price
                _save(app, PRO, A.ACCEPTED, app.current_price, note)
            elif action == 'decline':
                app.status = S.DECLINED
                _save(app, PRO, A.DECLINED, app.current_price, note)
            elif action == 'negotiate':
                if app.client_counteroffers >= Application.MAX_CLIENT_COUNTEROFFERS:
                    _fail('This was the final offer: you can accept or decline it, but not negotiate further.')
                _request(app, price, note)
            else:
                raise ValidationError({'action': 'Choose accept, negotiate or decline.'})
        else:
            _fail('There is nothing for you to answer on this application right now.')
    notify.to_poster(app)
    return app


def _request(app, price, note):
    if app.job.is_urgent:
        _fail('This is an urgent job with a fixed price: it can’t be negotiated.')
    amount = parse_price(price)
    app.status, app.current_price = S.REQUESTED, amount
    _save(app, PRO, A.REQUESTED, amount, note)


def _save(app, actor, action, amount, note, round_=0):
    app.save()
    _event(app, actor, action, amount, note, round_)


# ---------- The poster's side ----------


def decide(app_id, user, action, price=None, note=''):
    """accept_price | counter | waitlist | hire | reject — only by the job's poster."""
    note = _note(note)
    with transaction.atomic():
        app = _locked(app_id)
        if app.job.posted_by_id != user.pk:
            raise PermissionDenied('Only the person who posted this job decides on its candidates.')
        if action != 'hire':  # hiring reports its own, more specific reasons
            _require_active(app.job, action)
        if action == 'accept_price':
            if app.status != S.REQUESTED:
                _fail('There is no requested price to accept.')
            app.status, app.agreed_price = S.AGREED, app.current_price
            _save(app, CLIENT, A.ACCEPTED, app.current_price, note)
        elif action == 'counter':
            if app.job.is_urgent:
                _fail('Urgent jobs have a fixed price: no counteroffers.')
            if app.status != S.REQUESTED:
                _fail('You can only counter a price the professional requested.')
            if app.client_counteroffers >= Application.MAX_CLIENT_COUNTEROFFERS:
                _fail('You have already made your two counteroffers to this candidate.')
            amount = parse_price(price)
            app.client_counteroffers += 1
            app.status, app.current_price = S.COUNTERED, amount
            _save(app, CLIENT, A.COUNTERED, amount, note, app.client_counteroffers)
        elif action == 'waitlist':
            if app.status != S.AGREED:
                _fail('Only a candidate with an agreed price can go on the waiting list.')
            app.status = S.WAITLISTED
            _save(app, CLIENT, A.WAITLISTED, app.agreed_price, note)
        elif action == 'hire':
            _hire(app, note)
        elif action == 'reject':
            if app.status not in (S.INVITED, S.REQUESTED, S.COUNTERED, S.AGREED, S.WAITLISTED):
                _fail('This candidate can no longer be turned down.')
            app.status = S.NOT_SELECTED
            _save(app, CLIENT, A.NOT_SELECTED, None, note)
        else:
            raise ValidationError({'action': 'Unknown action.'})
    notify.to_professional(app)
    return app


def booking_window(job):
    """When the booking runs: the shoot times, or the shoot day."""
    if job.shoot_starts_at:
        ends = job.shoot_ends_at or job.shoot_starts_at + timedelta(hours=8)
        return job.shoot_starts_at, ends
    if job.shoot_date:
        tz = timezone.get_current_timezone()
        start = datetime.combine(job.shoot_date, time.min, tz)
        return start, start + timedelta(days=1)
    return None, None


def _hire(app, note):
    """Confirm the candidate: rechecks the job, its capacity and the dates."""
    if app.status not in (S.AGREED, S.WAITLISTED):
        _fail('Agree on a price with this candidate before hiring them.')
    job = Job.objects.select_for_update().get(pk=app.job_id)
    if job.status in (JobStatus.CANCELLED, JobStatus.DRAFT):
        _fail('This job is not active any more.')
    hired = Application.objects.filter(job=job, status=S.HIRED).count()
    if hired >= job.positions:
        _fail(f'This job is for {job.positions} {"person" if job.positions == 1 else "people"} and they are all hired.')
    starts, ends = booking_window(job)
    if starts is None:
        _fail('Add the shoot date to the job before hiring.')
    if ends <= timezone.now():
        _fail('This job’s shoot has already finished.')
    if not app.professional.is_active:
        _fail('This professional’s account is no longer active.')
    poster = job.posted_by
    app.assignment = Assignment.objects.create(
        agency=poster, talent=app.professional, job=job, title=job.title,
        client_name=job.brand_name or poster.display_name or poster.first_name,
        city=job.city, country=job.country, starts_at=starts, ends_at=ends,
        fee_amount=app.agreed_price, currency=job.currency,
        # The professional already agreed to this price: the booking is confirmed.
        status=Assignment.Status.ACCEPTED, responded_at=timezone.now(),
        notes=f'Agreed price {app.agreed_price} {job.currency} {job.get_budget_unit_display()}.',
    )
    app.status = S.HIRED
    _save(app, CLIENT, A.HIRED, app.agreed_price, note)
    if hired + 1 >= job.positions and job.status == JobStatus.OPEN:
        job.status = JobStatus.FILLED
        job.save(update_fields=['status', 'updated_at'])


# ---------- Find & Hire: invitations ----------


def invite(job, professionals):
    """Invite professionals to a (private) job at its price."""
    apps = []
    # A hidden budget stays the poster's: the invitation carries no price then.
    offered = _offered_price(job)
    for user in professionals:
        app = Application.objects.create(
            job=job, professional=user, status=S.INVITED, initial_price=job.budget_amount, current_price=offered,
        )
        _event(app, CLIENT, A.INVITED, offered)
        apps.append(app)
    for app in apps:
        transaction.on_commit(lambda app=app: notify.to_professional(app))
    return apps


def actions_for(app, user):
    """What `user` can do on this application now (drives the interface)."""
    job = app.job
    if user.pk == app.professional_id:
        if app.status == S.INVITED:
            acts = ['decline']
            if app.current_price is not None:
                acts.insert(0, 'accept')
            if not job.is_urgent:
                acts.insert(-1, 'negotiate')
            return acts
        if app.status == S.COUNTERED:
            final = app.client_counteroffers >= Application.MAX_CLIENT_COUNTEROFFERS
            return ['accept', 'decline'] if final or job.is_urgent else ['accept', 'negotiate', 'decline']
        return []
    if user.pk == job.posted_by_id:
        if app.status == S.REQUESTED:
            acts = ['accept_price']
            if not job.is_urgent and app.client_counteroffers < Application.MAX_CLIENT_COUNTEROFFERS:
                acts.append('counter')
            return acts + ['reject']
        if app.status == S.AGREED:
            return ['hire', 'waitlist', 'reject']
        if app.status == S.WAITLISTED:
            return ['hire', 'reject']
        if app.status in (S.INVITED, S.COUNTERED):
            return ['reject']
    return []
