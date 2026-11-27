"""
API for the shared homepage. Every endpoint needs a signed-in user (the
project-wide default permission); what each one returns is limited by the
queries in `queries.py`.
"""
import hashlib
from datetime import datetime, timedelta

from django.db.models import F, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from accounts.models import Role
from profiles.images import serve_stored_image

from . import queries
from .models import Event, EventCategory, FeedArticle, Job, JobCategory, JobStatus, JobType, NewsArticle, NewsCategory
from .newsfeed import last_successful_sync
from .serializers import (
    EventCardSerializer,
    EventDetailSerializer,
    JobCardSerializer,
    JobDetailSerializer,
    JobWriteSerializer,
    NewsCardSerializer,
    NewsDetailSerializer,
)

# Models look for work; everyone else can offer it.
JOB_POSTER_ROLES = {Role.PHOTOGRAPHER, Role.VIDEOMAKER, Role.AGENCY, Role.CLIENT}

HOME_NEWS = 5
HOME_EVENTS = 6
HOME_JOBS = 6
PAGE_SIZE = 12
MAX_PAGE_SIZE = 48


def can_post_jobs(user):
    return user.role in JOB_POSTER_ROLES and user.onboarding_completed_at is not None


def paginate(request, queryset, serializer_class, context=None):
    try:
        page = max(1, int(request.query_params.get('page', 1)))
        size = min(MAX_PAGE_SIZE, max(1, int(request.query_params.get('size', PAGE_SIZE))))
    except ValueError:
        page, size = 1, PAGE_SIZE
    count = queryset.count()
    items = queryset[(page - 1) * size : page * size]
    return Response({
        'count': count,
        'page': page,
        'has_next': page * size < count,
        'results': serializer_class(items, many=True, context=context or {}).data,
    })


def choices(enum):
    return [{'value': value, 'label': label} for value, label in enum.choices]


@api_view(['GET'])
def home(request):
    now = timezone.now()
    jobs = queries.ranked_jobs(now)
    return Response({
        'news': NewsCardSerializer(queries.published_news(now)[:HOME_NEWS], many=True).data,
        'events': EventCardSerializer(queries.upcoming_events(now)[:HOME_EVENTS], many=True).data,
        'jobs': {'count': jobs.count(), 'results': JobCardSerializer(jobs[:HOME_JOBS], many=True).data},
        'can_post_jobs': can_post_jobs(request.user),
    })


# ---------- News ----------


@api_view(['GET'])
def news_list(request):
    return paginate(request, queries.published_news(timezone.now()), NewsCardSerializer)


@api_view(['GET'])
def news_detail(request, news_id):
    article = get_object_or_404(queries.published_news(timezone.now()), pk=news_id)
    return Response(NewsDetailSerializer(article).data)


@api_view(['GET'])
def news_cover(request, news_id):
    article = get_object_or_404(queries.published_news(timezone.now()), pk=news_id)
    return serve_stored_image(article.cover.name, public=False)


# ---------- Live fashion news ----------

LIVE_NEWS_LIMIT = 24
# Past this, the strip says it's showing saved headlines.
LIVE_NEWS_STALE_AFTER = timedelta(minutes=15)


@api_view(['GET'])
def live_news(request):
    """Headlines the aggregator stored. Reads the database only: visitors never
    reach the publishers, so everyone shares the same fetched data."""
    articles = list(
        FeedArticle.objects.filter(is_hidden=False, source__is_active=True)
        .select_related('source')
        .order_by(F('published_at').desc(nulls_last=True), '-fetched_at')[:LIVE_NEWS_LIMIT]
    )
    refreshed_at = last_successful_sync()
    stale = refreshed_at is None or timezone.now() - refreshed_at > LIVE_NEWS_STALE_AFTER
    payload = {
        'articles': [
            {
                'id': a.pk,
                'title': a.title,
                'url': a.url,
                'source': a.source.name,
                # Shown on the news cards; https only so pages never mix content.
                'image_url': a.image_url if a.image_url.startswith('https://') else '',
                # Publisher's time; may be missing in the feed.
                'published_at': a.published_at,
            }
            for a in articles
        ],
        # Our last successful sync — not the articles' publication time.
        'refreshed_at': refreshed_at,
        'stale': stale,
    }
    # Unchanged since the browser's last copy: answer 304 with no body.
    etag = '"' + hashlib.sha256(
        f"{[a.pk for a in articles]}|{refreshed_at}|{stale}".encode()
    ).hexdigest()[:32] + '"'
    if request.headers.get('If-None-Match') == etag:
        response = Response(status=status.HTTP_304_NOT_MODIFIED)
    else:
        response = Response(payload)
    response['ETag'] = etag
    response['Cache-Control'] = 'private, no-cache'
    return response


# ---------- Events ----------


@api_view(['GET'])
def event_list(request):
    now = timezone.now()
    events = queries.past_events(now) if request.query_params.get('when') == 'past' else queries.upcoming_events(now)
    if category := request.query_params.get('category'):
        events = events.filter(category=category)
    return paginate(request, events, EventCardSerializer)


CALENDAR_MAX_RANGE = timedelta(days=120)
CALENDAR_MAX_EVENTS = 300


@api_view(['GET'])
def event_calendar(request):
    """Upcoming (or still running) events overlapping [from, to), for the
    homepage calendar. Both bounds are ISO 8601 instants with a time zone, so
    the browser asks for its own local month."""
    try:
        start = datetime.fromisoformat(request.query_params['from'])
        end = datetime.fromisoformat(request.query_params['to'])
    except (KeyError, ValueError):
        raise ValidationError({'detail': 'Give `from` and `to` as ISO 8601 date-times.'})
    if start.tzinfo is None or end.tzinfo is None or not start < end <= start + CALENDAR_MAX_RANGE:
        raise ValidationError({'detail': 'Use time-zone-aware bounds, at most 120 days apart.'})
    events = queries.upcoming_events(timezone.now()).filter(starts_at__lt=end, finishes_at__gte=start)
    return Response({'results': EventCardSerializer(events[:CALENDAR_MAX_EVENTS], many=True).data})


@api_view(['GET'])
def event_detail(request, event_id):
    # Past events stay reachable from the archive.
    event = get_object_or_404(Event, pk=event_id, is_published=True)
    return Response(EventDetailSerializer(event).data)


@api_view(['GET'])
def event_image(request, event_id):
    event = get_object_or_404(Event, pk=event_id, is_published=True)
    return serve_stored_image(event.image.name, public=False)


@api_view(['GET'])
def content_options(request):
    return Response({
        'news_categories': choices(NewsCategory),
        'event_categories': choices(EventCategory),
        'job_categories': choices(JobCategory),
        'job_types': choices(JobType),
        'can_post_jobs': can_post_jobs(request.user),
    })


# ---------- HIRE WORK ----------


@api_view(['GET', 'POST'])
def job_list(request):
    if request.method == 'POST':
        if not can_post_jobs(request.user):
            raise PermissionDenied('Only photographers, videomakers, agencies and clients can post jobs.')
        serializer = JobWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        job = serializer.save(posted_by=request.user)
        return Response(JobDetailSerializer(job, context={'request': request}).data, status=status.HTTP_201_CREATED)

    now = timezone.now()
    jobs = queries.filter_jobs(queries.ranked_jobs(now), request.query_params, now)
    return paginate(request, jobs, JobCardSerializer)


@api_view(['GET'])
def my_jobs(request):
    jobs = queries.with_priority(Job.objects.filter(posted_by=request.user), timezone.now()).order_by('-created_at')
    return paginate(request, jobs, JobDetailSerializer, {'request': request})


@api_view(['GET', 'PATCH'])
def job_detail(request, job_id):
    now = timezone.now()
    # Others only see open jobs; the author also sees drafts and closed ones.
    # Invited professionals and applicants also keep seeing the job they're part of.
    visible = queries.with_priority(Job.objects.all(), now).filter(
        Q(pk__in=queries.open_jobs(now).values('pk'))
        | Q(posted_by=request.user)
        | Q(applications__professional=request.user)
    ).distinct()
    job = get_object_or_404(visible, pk=job_id)

    if request.method == 'PATCH':
        if job.posted_by_id != request.user.pk:
            raise PermissionDenied('Only the author can change this job.')
        serializer = JobWriteSerializer(job, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        job = get_object_or_404(queries.with_priority(Job.objects.all(), now), pk=job.pk)

    return Response(JobDetailSerializer(job, context={'request': request}).data)
