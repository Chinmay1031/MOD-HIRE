from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from . import newsfeed
from .models import FeedArticle, NewsSource, NewsSyncLock, NewsSyncRun, SyncStatus
from .newsfeed import FetchError, FetchResult, canonical_url, parse_feed, sync

User = get_user_model()

RSS = b'''<?xml version="1.0"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/"><channel><title>Mag</title>
<item><title>Milan &amp; Paris: the &lt;b&gt;new&lt;/b&gt; season</title>
  <link>https://Mag.example.com/story-1/?utm_source=rss&amp;id=7#top</link>
  <pubDate>Fri, 30 Oct 2026 09:00:00 GMT</pubDate>
  <media:thumbnail url="https://img.example.com/1.jpg"/></item>
<item><title>Second story</title><link>https://mag.example.com/story-2</link>
  <pubDate>Fri, 30 Oct 2026 08:00:00 +0000</pubDate></item>
<item><title></title><link>https://mag.example.com/no-title</link></item>
<item><title>Bad link</title><link>javascript:alert(1)</link></item>
</channel></rss>'''

ATOM = b'''<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Wire</title>
<entry><title>Atom headline</title><link rel="alternate" href="https://wire.example.com/a"/>
  <published>2026-10-30T10:30:00Z</published></entry>
<entry><title>Same story, other feed</title><link href="https://mag.example.com/story-2/?utm_medium=x"/>
  <updated>2026-10-30T07:00:00Z</updated></entry>
</feed>'''


def source(name, url, **fields):
    return NewsSource.objects.create(name=name, feed_url=url, **fields)


class FakeFetch:
    """Stands in for the network: url → FetchResult or an exception to raise."""

    def __init__(self, answers):
        self.answers = answers
        self.calls = []

    def __call__(self, src):
        self.calls.append((src.feed_url, src.etag))
        answer = self.answers[src.feed_url]
        if isinstance(answer, Exception):
            raise answer
        return answer


class ParsingTests(TestCase):
    def test_rss_is_normalised(self):
        items = parse_feed(RSS)
        self.assertEqual([i.title for i in items], ['Milan & Paris: the new season', 'Second story'])
        self.assertEqual(items[0].url, 'https://mag.example.com/story-1?id=7')
        self.assertEqual(items[0].image_url, 'https://img.example.com/1.jpg')
        self.assertEqual(items[0].published_at.isoformat(), '2026-10-30T09:00:00+00:00')

    def test_atom_is_parsed(self):
        items = parse_feed(ATOM)
        self.assertEqual(items[0].url, 'https://wire.example.com/a')
        self.assertEqual(items[0].published_at.isoformat(), '2026-10-30T10:30:00+00:00')

    def test_canonical_urls_drop_tracking_and_fragments(self):
        self.assertEqual(
            canonical_url('HTTPS://Site.com/a/b/?utm_campaign=x&fbclid=1&page=2#c'), 'https://site.com/a/b?page=2'
        )
        self.assertEqual(canonical_url('ftp://site.com/x'), '')

    def test_garbage_is_rejected(self):
        for body in (b'not xml', b'<html><body/></html>'):
            with self.assertRaises(FetchError):
                parse_feed(body)


class SyncTests(TestCase):
    def setUp(self):
        self.now = timezone.now()
        self.mag = source('Mag', 'https://mag.example.com/rss')
        self.wire = source('Wire', 'https://wire.example.com/atom')

    def test_sync_stores_headlines_once_across_sources(self):
        fetch = FakeFetch({
            self.mag.feed_url: FetchResult(200, RSS, etag='"v1"'),
            self.wire.feed_url: FetchResult(200, ATOM),
        })
        run = sync(fetch, now=self.now)
        self.assertEqual(run.status, SyncStatus.OK)
        # story-2 is in both feeds: stored once.
        self.assertEqual(run.new_articles, 3)
        self.assertEqual(FeedArticle.objects.filter(url='https://mag.example.com/story-2').count(), 1)
        self.mag.refresh_from_db()
        self.assertEqual(self.mag.etag, '"v1"')

    def test_conditional_requests_and_minimum_interval(self):
        fetch = FakeFetch({self.mag.feed_url: FetchResult(200, RSS, etag='"v1"'), self.wire.feed_url: FetchResult(304)})
        sync(fetch, now=self.now)
        # 1 minute later nothing is due: no requests at all.
        fetch.calls.clear()
        run = sync(fetch, now=self.now + timedelta(minutes=1))
        self.assertEqual(fetch.calls, [])
        self.assertEqual(run.sources_skipped, 2)
        # 3 minutes later the stored ETag is sent; 304 keeps everything.
        fetch.answers[self.mag.feed_url] = FetchResult(304)
        run = sync(fetch, now=self.now + timedelta(minutes=3))
        self.assertIn((self.mag.feed_url, '"v1"'), fetch.calls)
        self.assertEqual((run.status, run.new_articles), (SyncStatus.OK, 0))
        self.assertEqual(FeedArticle.objects.count(), 2)

    def test_a_failing_source_keeps_its_headlines_and_backs_off(self):
        sync(FakeFetch({self.mag.feed_url: FetchResult(200, RSS), self.wire.feed_url: FetchResult(200, ATOM)}), now=self.now)
        before = FeedArticle.objects.count()

        later = self.now + timedelta(minutes=3)
        fetch = FakeFetch({self.mag.feed_url: FetchError('HTTP 500'), self.wire.feed_url: FetchResult(304)})
        run = sync(fetch, now=later)
        self.assertEqual(run.status, SyncStatus.PARTIAL)
        self.assertIn('Mag: HTTP 500', run.message)
        self.assertEqual(FeedArticle.objects.count(), before)  # nothing lost
        self.mag.refresh_from_db()
        self.assertEqual(self.mag.consecutive_failures, 1)
        self.assertEqual(self.mag.next_attempt_at, later + timedelta(minutes=6))  # 3 min × 2¹
        self.assertEqual(self.mag.last_error, 'HTTP 500')

        # Recovers: the failure count resets once it answers again.
        fetch.answers[self.mag.feed_url] = FetchResult(304)
        sync(fetch, now=later + timedelta(minutes=6))
        self.mag.refresh_from_db()
        self.assertEqual((self.mag.consecutive_failures, self.mag.last_error), (0, ''))

    def test_rate_limited_source_waits_for_retry_after(self):
        fetch = FakeFetch({
            self.mag.feed_url: FetchError('HTTP 429', retry_after=timedelta(minutes=30)),
            self.wire.feed_url: FetchResult(304),
        })
        sync(fetch, now=self.now)
        self.mag.refresh_from_db()
        self.assertEqual(self.mag.next_attempt_at, self.now + timedelta(minutes=30))

    def test_all_sources_down_is_a_failed_run(self):
        fetch = FakeFetch({self.mag.feed_url: FetchError('Network error: timed out'), self.wire.feed_url: FetchError('HTTP 404')})
        self.assertEqual(sync(fetch, now=self.now).status, SyncStatus.FAILED)

    def test_overlapping_runs_are_skipped(self):
        NewsSyncLock.objects.update_or_create(pk=1, defaults={'held_until': self.now + timedelta(minutes=2)})
        fetch = FakeFetch({})
        run = sync(fetch, now=self.now)
        self.assertEqual(run.status, SyncStatus.SKIPPED)
        self.assertEqual(fetch.calls, [])
        # A crashed run's lock expires.
        fetch = FakeFetch({self.mag.feed_url: FetchResult(304), self.wire.feed_url: FetchResult(304)})
        self.assertEqual(sync(fetch, now=self.now + timedelta(minutes=6)).status, SyncStatus.OK)
        self.assertIsNone(NewsSyncLock.objects.get(pk=1).held_until)  # released afterwards

    def test_inactive_sources_are_not_fetched(self):
        self.wire.is_active = False
        self.wire.save()
        fetch = FakeFetch({self.mag.feed_url: FetchResult(304)})
        sync(fetch, now=self.now)
        self.assertEqual([url for url, _ in fetch.calls], [self.mag.feed_url])


class LiveNewsApiTests(TestCase):
    def setUp(self):
        user = User.objects.create_user(email='c@example.com', password='Velvet-Lantern-42', role='client')
        self.api = APIClient()
        self.api.force_authenticate(user)
        self.mag = source('Mag', 'https://mag.example.com/rss')

    def test_requires_sign_in(self):
        self.assertEqual(APIClient().get('/api/news/live/').status_code, 403)

    def test_serves_cached_headlines_and_flags_stale_data(self):
        now = timezone.now()
        FeedArticle.objects.create(source=self.mag, title='Old', url='https://m.example.com/1', published_at=now - timedelta(hours=2))
        FeedArticle.objects.create(source=self.mag, title='New', url='https://m.example.com/2', published_at=now - timedelta(minutes=5))
        FeedArticle.objects.create(source=self.mag, title='Hidden', url='https://m.example.com/3', published_at=now, is_hidden=True)
        FeedArticle.objects.filter(title='New').update(image_url='https://img.example.com/new.jpg')
        FeedArticle.objects.filter(title='Old').update(image_url='http://img.example.com/old.jpg')

        # Never synced successfully: headlines still shown, marked stale.
        data = self.api.get('/api/news/live/').data
        self.assertEqual([a['title'] for a in data['articles']], ['New', 'Old'])
        self.assertEqual([a['image_url'] for a in data['articles']], ['https://img.example.com/new.jpg', ''])
        self.assertTrue(data['stale'])
        self.assertIsNone(data['refreshed_at'])

        NewsSyncRun.objects.create(started_at=now, finished_at=now, status=SyncStatus.PARTIAL)
        data = self.api.get('/api/news/live/').data
        self.assertFalse(data['stale'])
        self.assertIsNotNone(data['refreshed_at'])

        # Last good sync 20 minutes ago (later runs failed): cached headlines, flagged stale.
        NewsSyncRun.objects.all().update(finished_at=now - timedelta(minutes=20))
        NewsSyncRun.objects.create(started_at=now, finished_at=now, status=SyncStatus.FAILED)
        data = self.api.get('/api/news/live/').data
        self.assertTrue(data['stale'])
        self.assertEqual(len(data['articles']), 2)

    def test_unchanged_feed_answers_304(self):
        FeedArticle.objects.create(source=self.mag, title='One', url='https://m.example.com/1', published_at=timezone.now())
        first = self.api.get('/api/news/live/')
        again = self.api.get('/api/news/live/', HTTP_IF_NONE_MATCH=first['ETag'])
        self.assertEqual(again.status_code, 304)
        FeedArticle.objects.create(source=self.mag, title='Two', url='https://m.example.com/2', published_at=timezone.now())
        self.assertEqual(self.api.get('/api/news/live/', HTTP_IF_NONE_MATCH=first['ETag']).status_code, 200)


class HttpFetchTests(TestCase):
    """The real fetcher, with urlopen replaced: no network in tests."""

    def test_sends_validators_and_maps_304(self):
        import urllib.error
        from unittest import mock

        src = NewsSource(name='Mag', feed_url='https://mag.example.com/rss', etag='"v1"', last_modified='Fri, 30 Oct 2026 09:00:00 GMT')
        err = urllib.error.HTTPError(src.feed_url, 304, 'Not Modified', {}, None)
        with mock.patch.object(newsfeed.urllib.request, 'urlopen', side_effect=err) as urlopen:
            self.assertEqual(newsfeed.http_fetch(src).status, 304)
        sent = urlopen.call_args.args[0]
        self.assertEqual(sent.get_header('If-none-match'), '"v1"')
        self.assertEqual(sent.get_header('If-modified-since'), src.last_modified)
