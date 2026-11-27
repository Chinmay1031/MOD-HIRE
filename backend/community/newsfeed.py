"""
Live fashion news: a scheduled aggregator that reads the RSS/Atom feeds staff
configured (NewsSource), keeps headlines and links in the database, and never
copies article text.

    Publications → sync() every ~3 min → FeedArticle rows → /api/news/live/ → homepage strip

`sync()` is run by `manage.py sync_news` (cron) or `manage.py run_news_worker`
(a loop for hosts without cron). Visitors only ever read the database, so any
number of them share one set of external requests.

Politeness: conditional requests (ETag / Last-Modified), a minimum interval
per source, Retry-After on 429, exponential back-off after failures, a size
cap and short timeouts. A failing source keeps its earlier headlines.
"""
import html
import logging
import re
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone as dt_timezone
from email.utils import parsedate_to_datetime
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from xml.etree import ElementTree

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from .models import FeedArticle, NewsSource, NewsSyncLock, NewsSyncRun, SyncStatus

log = logging.getLogger(__name__)

USER_AGENT = 'HIRE.MOD news aggregator (headlines and links only)'
TIMEOUT_SECONDS = 10
MAX_FEED_BYTES = 2 * 1024 * 1024
ATTEMPTS = 2  # one retry for timeouts and 5xx
MAX_BACKOFF = timedelta(hours=1)
LOCK_LEASE = timedelta(minutes=5)  # a crashed run frees the lock after this
KEEP_ARTICLES = timedelta(days=30)
KEEP_RUNS = 1000
MAX_ITEMS_PER_FEED = 50

TRACKING_PARAMS = re.compile(r'^(utm_\w+|fbclid|gclid|mc_cid|mc_eid|ref|cmpid|smid|_ga)$', re.I)
TAGS = re.compile(r'<[^>]+>')


class FetchError(Exception):
    def __init__(self, message, retry_after=None):
        super().__init__(message)
        self.retry_after = retry_after


@dataclass
class FetchResult:
    status: int  # 200 or 304
    body: bytes = b''
    etag: str = ''
    last_modified: str = ''


@dataclass
class Item:
    title: str
    url: str
    published_at: datetime | None
    image_url: str = ''


# ---------- Fetching ----------


def http_fetch(source: NewsSource) -> FetchResult:
    """One conditional GET. Raises FetchError for anything but 200/304."""
    headers = {'User-Agent': USER_AGENT, 'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml'}
    if source.etag:
        headers['If-None-Match'] = source.etag
    if source.last_modified:
        headers['If-Modified-Since'] = source.last_modified
    request = urllib.request.Request(source.feed_url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            body = response.read(MAX_FEED_BYTES + 1)
            if len(body) > MAX_FEED_BYTES:
                raise FetchError('Feed is larger than 2 MB.')
            return FetchResult(200, body, response.headers.get('ETag', ''), response.headers.get('Last-Modified', ''))
    except urllib.error.HTTPError as err:
        if err.code == 304:
            return FetchResult(304)
        retry_after = None
        if err.code in (429, 503) and (value := err.headers.get('Retry-After', '')).isdigit():
            retry_after = timedelta(seconds=int(value))
        raise FetchError(f'HTTP {err.code}', retry_after=retry_after or (timedelta(minutes=15) if err.code == 429 else None))
    except (urllib.error.URLError, TimeoutError, OSError) as err:
        raise FetchError(f'Network error: {getattr(err, "reason", err)}')


def fetch_with_retry(source, fetch):
    for attempt in range(ATTEMPTS):
        try:
            return fetch(source)
        except FetchError as err:
            transient = err.retry_after is None and (err.args[0].startswith('Network') or err.args[0].startswith('HTTP 5'))
            if attempt + 1 >= ATTEMPTS or not transient:
                raise
            time.sleep(1.5 * (attempt + 1))


# ---------- Parsing & normalising ----------


def canonical_url(url: str) -> str:
    """Same article, same key: lower-case host, no fragment, no tracking parameters."""
    url = (url or '').strip()
    parts = urlsplit(url)
    if parts.scheme not in ('http', 'https') or not parts.netloc:
        return ''
    query = urlencode([(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if not TRACKING_PARAMS.match(k)])
    path = parts.path.rstrip('/') or '/'
    return urlunsplit(('https' if parts.scheme == 'https' else 'http', parts.netloc.lower(), path, query, ''))


def clean_text(value: str, limit: int) -> str:
    text = ' '.join(html.unescape(TAGS.sub(' ', value or '')).split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + '…'


def parse_date(value: str) -> datetime | None:
    value = (value or '').strip()
    if not value:
        return None
    try:
        parsed = parsedate_to_datetime(value)  # RSS (RFC 822)
    except (TypeError, ValueError):
        try:
            parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))  # Atom (RFC 3339)
        except ValueError:
            return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt_timezone.utc)
    return parsed


def _local(tag: str) -> str:
    return tag.rsplit('}', 1)[-1]


def _child(element, name):
    return next((c for c in element if _local(c.tag) == name), None)


def _text(element, name):
    child = _child(element, name)
    return (child.text or '') if child is not None else ''


def _image(entry) -> str:
    for child in entry:
        name = _local(child.tag)
        if name in ('content', 'thumbnail') and child.get('url') and (child.get('medium') in (None, 'image')):
            if name == 'thumbnail' or (child.get('type') or 'image/').startswith('image/'):
                return child.get('url')
        if name == 'enclosure' and (child.get('type') or '').startswith('image/') and child.get('url'):
            return child.get('url')
    return ''


def parse_feed(body: bytes) -> list[Item]:
    """RSS 2.0 or Atom → items. Raises FetchError when it isn't a feed.

    The XML parser (expat) doesn't load external entities and limits entity
    expansion, and the body is size-capped before parsing.
    """
    try:
        root = ElementTree.fromstring(body)
    except ElementTree.ParseError as err:
        raise FetchError(f'Not a valid feed: {err}')

    if _local(root.tag) == 'rss':
        channel = _child(root, 'channel')
        entries = [e for e in (channel if channel is not None else []) if _local(e.tag) == 'item']
        def link(e):
            return _text(e, 'link') or (_text(e, 'guid') if (_child(e, 'guid') is not None and _child(e, 'guid').get('isPermaLink') != 'false') else '')
        def date(e):
            return _text(e, 'pubDate') or _text(e, 'date')
    elif _local(root.tag) == 'feed':
        entries = [e for e in root if _local(e.tag) == 'entry']
        def link(e):
            links = [c for c in e if _local(c.tag) == 'link']
            preferred = next((c for c in links if c.get('rel', 'alternate') == 'alternate'), links[0] if links else None)
            return preferred.get('href', '') if preferred is not None else ''
        def date(e):
            return _text(e, 'published') or _text(e, 'updated')
    else:
        raise FetchError('Not an RSS or Atom feed.')

    items = []
    for entry in entries[:MAX_ITEMS_PER_FEED]:
        title = clean_text(_text(entry, 'title'), 300)
        url = canonical_url(link(entry))
        if not title or not url:
            continue
        image = _image(entry)
        items.append(Item(title, url, parse_date(date(entry)), image if canonical_url(image) else ''))
    return items


# ---------- Syncing ----------


def acquire_lock(now) -> bool:
    NewsSyncLock.objects.get_or_create(pk=1)
    # One atomic UPDATE: only one run can move the lease forward.
    return bool(
        NewsSyncLock.objects.filter(pk=1)
        .filter(Q(held_until__isnull=True) | Q(held_until__lt=now))
        .update(held_until=now + LOCK_LEASE)
    )


def release_lock():
    NewsSyncLock.objects.filter(pk=1).update(held_until=None)


def due_sources(now):
    return (
        NewsSource.objects.filter(is_active=True)
        .filter(Q(next_attempt_at__isnull=True) | Q(next_attempt_at__lte=now))
    )


def store(source, items, now) -> int:
    known = set(FeedArticle.objects.filter(url__in=[i.url for i in items]).values_list('url', flat=True))
    new = 0
    for item in items:
        if item.url in known:
            continue
        known.add(item.url)
        try:
            with transaction.atomic():
                FeedArticle.objects.create(
                    source=source, title=item.title, url=item.url, image_url=item.image_url[:600],
                    # Never in the future: some feeds stamp items ahead of time.
                    published_at=min(item.published_at, now) if item.published_at else None, fetched_at=now,
                )
            new += 1
        except IntegrityError:
            pass  # another source carried the same article
    return new


def sync_source(source, fetch, now) -> int:
    """Fetches one source and stores new headlines. Raises FetchError on failure."""
    source.last_attempt_at = now
    result = fetch_with_retry(source, fetch)
    new = 0
    if result.status == 200:
        new = store(source, parse_feed(result.body), now)
        source.etag = result.etag[:255]
        source.last_modified = result.last_modified[:64]
    source.last_success_at = now
    source.consecutive_failures = 0
    source.last_error = ''
    source.next_attempt_at = now + timedelta(seconds=source.min_interval_seconds)
    source.save()
    return new


def record_failure(source, err, now):
    source.last_attempt_at = now
    source.consecutive_failures += 1
    backoff = min(timedelta(seconds=source.min_interval_seconds) * 2 ** source.consecutive_failures, MAX_BACKOFF)
    source.next_attempt_at = now + max(backoff, err.retry_after or timedelta(0))
    source.last_error = str(err)[:300]
    source.save()


def sync(fetch=http_fetch, now=None) -> NewsSyncRun:
    """One aggregator run. Safe to call often: overlapping runs are skipped."""
    now = now or timezone.now()
    if not acquire_lock(now):
        return NewsSyncRun.objects.create(started_at=now, finished_at=now, status=SyncStatus.SKIPPED)
    run = NewsSyncRun(started_at=now)
    errors = []
    try:
        active = NewsSource.objects.filter(is_active=True).count()
        due = list(due_sources(now))
        run.sources_skipped = active - len(due)
        for source in due:
            try:
                run.new_articles += sync_source(source, fetch, now)
                run.sources_ok += 1
            except FetchError as err:
                record_failure(source, err, now)
                run.sources_failed += 1
                errors.append(f'{source.name}: {err}')
                log.warning('News source %s failed: %s', source.name, err)
            except Exception as err:  # a bad feed must not stop the others
                record_failure(source, FetchError(f'Unexpected error: {err}'), now)
                run.sources_failed += 1
                errors.append(f'{source.name}: unexpected error')
                log.exception('News source %s crashed', source.name)
        if run.sources_failed and not run.sources_ok:
            run.status = SyncStatus.FAILED
        elif run.sources_failed:
            run.status = SyncStatus.PARTIAL
        else:
            run.status = SyncStatus.OK
        run.message = '\n'.join(errors)
        prune(now)
    finally:
        run.finished_at = timezone.now()
        run.save()
        release_lock()
    return run


def prune(now):
    FeedArticle.objects.filter(fetched_at__lt=now - KEEP_ARTICLES).delete()
    old_runs = NewsSyncRun.objects.order_by('-started_at').values_list('pk', flat=True)[KEEP_RUNS:]
    NewsSyncRun.objects.filter(pk__in=list(old_runs)).delete()


def last_successful_sync():
    """When headlines were last refreshed from at least one source."""
    run = NewsSyncRun.objects.filter(status__in=[SyncStatus.OK, SyncStatus.PARTIAL]).order_by('-finished_at').first()
    return run.finished_at if run else None
