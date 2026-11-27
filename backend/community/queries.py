"""
What the homepage may show, and in which order. Everything is decided here,
on the server clock (UTC), so every user and device gets the same result.

HIRE WORK ranking:  CLOSING SOON → PROMOTED → everything else.
  1. Closing soon: the deadline is within CLOSING_SOON; nearest deadline first.
  2. Promoted: a boost with a confirmed payment whose window includes now.
  3. Standard: newest first.
A job gets one priority (the highest that applies) and appears once: boosts
are checked with EXISTS, not joined, so several boosts never duplicate a row.
"""
from datetime import timedelta

from django.db.models import Case, Exists, F, IntegerField, OuterRef, Q, When
from django.db.models.functions import Coalesce

from .models import Event, Job, JobBoost, JobStatus, NewsArticle, PaymentStatus

CLOSING_SOON = timedelta(hours=72)

PRIORITY_CLOSING_SOON = 0
PRIORITY_PROMOTED = 1
PRIORITY_STANDARD = 2


def published_news(now):
    return NewsArticle.objects.filter(is_published=True, published_at__lte=now).order_by('-published_at')


def upcoming_events(now):
    """Published events that haven't finished yet, nearest first."""
    return (
        Event.objects.filter(is_published=True)
        .annotate(finishes_at=Coalesce('ends_at', 'starts_at'))
        .filter(finishes_at__gte=now)
        .order_by('starts_at')
    )


def past_events(now):
    return (
        Event.objects.filter(is_published=True)
        .annotate(finishes_at=Coalesce('ends_at', 'starts_at'))
        .filter(finishes_at__lt=now)
        .order_by('-starts_at')
    )


def active_boosts(now):
    return JobBoost.objects.filter(
        job=OuterRef('pk'), payment_status=PaymentStatus.CONFIRMED, starts_at__lte=now, ends_at__gt=now
    )


def open_jobs(now):
    """Published and still accepting applications."""
    # Private jobs ("Find & Hire" requests) are only for the invited professionals.
    return Job.objects.filter(status=JobStatus.OPEN, published_at__lte=now, deadline__gt=now, is_private=False)


def with_priority(jobs, now):
    return jobs.annotate(
        is_promoted=Exists(active_boosts(now)),
        priority=Case(
            When(deadline__lte=now + CLOSING_SOON, then=PRIORITY_CLOSING_SOON),
            When(is_promoted=True, then=PRIORITY_PROMOTED),
            default=PRIORITY_STANDARD,
            output_field=IntegerField(),
        ),
    )


def ranked_jobs(now):
    return with_priority(open_jobs(now), now).order_by(
        'priority',
        # Only closing-soon jobs sort by deadline; the rest by newest.
        Case(When(priority=PRIORITY_CLOSING_SOON, then=F('deadline'))).asc(nulls_last=True),
        '-published_at',
        'pk',
    )


# The "deadline" filter's listing types.
LAST_MINUTE = timedelta(hours=24)  # applications close within 24 h
NEW_WITHIN = timedelta(hours=24)  # published in the last 24 h


def filter_jobs(jobs, params, now):
    """Applies the HIRE WORK filters; unknown values are ignored."""
    if category := params.get('category'):
        jobs = jobs.filter(category=category)
    if job_type := params.get('job_type'):
        jobs = jobs.filter(job_type=job_type)
    if location := params.get('location', '').strip():
        if location.lower() == 'remote':
            jobs = jobs.filter(is_remote=True)
        else:
            jobs = jobs.filter(Q(city__icontains=location) | Q(country__iexact=location))
    listing = params.get('deadline', '')
    if listing == 'last_minute':
        jobs = jobs.filter(deadline__lte=now + LAST_MINUTE)
    elif listing == 'new':
        jobs = jobs.filter(published_at__gte=now - NEW_WITHIN)
    # 'important' (premium members) isn't built yet; 'normal' or nothing = every open job.
    try:
        min_budget = float(params.get('min_budget', ''))
    except ValueError:
        min_budget = None
    if min_budget is not None and min_budget > 0:
        jobs = jobs.filter(show_budget=True, budget_amount__gte=min_budget)
    return jobs
