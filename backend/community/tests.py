import shutil
import tempfile
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .models import Event, Job, JobBoost, JobStatus, NewsArticle, PaymentStatus

User = get_user_model()
TEMP_MEDIA = tempfile.mkdtemp()


def make_user(role, email=None, **fields):
    defaults = {'role': role, 'first_name': 'Ada', 'last_name': 'Lane', 'onboarding_completed_at': timezone.now()}
    if role in ('model', 'photographer', 'videomaker'):
        defaults['date_of_birth'] = date(1995, 1, 1)
    return User.objects.create_user(email=email or f'{role}@example.com', password='Velvet-Lantern-42', **{**defaults, **fields})


def make_job(poster, *, hours_left=24 * 10, published_hours_ago=1, status=JobStatus.OPEN, **fields):
    now = timezone.now()
    job = Job.objects.create(
        posted_by=poster,
        title=fields.pop('title', 'Campaign shoot'),
        category=fields.pop('category', 'model'),
        job_type=fields.pop('job_type', 'campaign'),
        description=fields.pop('description', 'Spring campaign for a knitwear label.'),
        city=fields.pop('city', 'Milano'),
        country=fields.pop('country', 'IT'),
        deadline=now + timedelta(hours=hours_left),
        status=status,
        **fields,
    )
    if status == JobStatus.OPEN:
        Job.objects.filter(pk=job.pk).update(published_at=now - timedelta(hours=published_hours_ago))
    return job


def boost(job, *, paid=True, active=True):
    now = timezone.now()
    window = (now - timedelta(days=1), now + timedelta(days=1)) if active else (now - timedelta(days=3), now - timedelta(days=1))
    return JobBoost.objects.create(
        job=job, starts_at=window[0], ends_at=window[1],
        payment_status=PaymentStatus.CONFIRMED if paid else PaymentStatus.PENDING,
    )


@override_settings(MEDIA_ROOT=TEMP_MEDIA)
class CommunityTests(TestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TEMP_MEDIA, ignore_errors=True)

    def setUp(self):
        self.client_user = make_user('client')
        self.api = APIClient()
        self.api.force_authenticate(self.client_user)

    def as_user(self, user):
        api = APIClient()
        api.force_authenticate(user)
        return api

    def job_ids(self, api=None, **params):
        res = (api or self.api).get('/api/jobs/', params)
        self.assertEqual(res.status_code, 200, res.data)
        return [j['id'] for j in res.data['results']]

    # ---------- Access ----------

    def test_homepage_needs_a_signed_in_user(self):
        for url in ('/api/home/', '/api/jobs/', '/api/news/', '/api/events/'):
            self.assertEqual(APIClient().get(url).status_code, 403, url)

    def test_every_role_sees_the_same_homepage(self):
        poster = make_user('agency')
        make_job(poster, title='Shared listing')
        payloads = []
        for role in ('model', 'photographer', 'videomaker', 'agency', 'client'):
            user = User.objects.get(email=f'{role}@example.com') if role in ('client', 'agency') else make_user(role)
            data = self.as_user(user).get('/api/home/').data
            payloads.append((data['news'], data['events'], data['jobs']))
        self.assertTrue(all(p == payloads[0] for p in payloads))
        self.assertEqual(payloads[0][2]['results'][0]['title'], 'Shared listing')

    # ---------- HIRE WORK ranking ----------

    def test_closing_soon_then_promoted_then_newest(self):
        poster = make_user('agency')
        standard_old = make_job(poster, published_hours_ago=48)
        standard_new = make_job(poster, published_hours_ago=2)
        promoted = make_job(poster, published_hours_ago=100)
        boost(promoted)
        closing_later = make_job(poster, hours_left=60)
        closing_first = make_job(poster, hours_left=5)
        # Closing soon AND promoted: listed once, as closing soon.
        both = make_job(poster, hours_left=30)
        boost(both)
        boost(both)

        ids = self.job_ids()
        self.assertEqual(ids, [str(j.pk) for j in (closing_first, both, closing_later, promoted, standard_new, standard_old)])
        badges = {j['id']: j['badge'] for j in self.api.get('/api/jobs/').data['results']}
        self.assertEqual(badges[str(both.pk)], 'closing_soon')
        self.assertEqual(badges[str(promoted.pk)], 'promoted')
        self.assertIsNone(badges[str(standard_new.pk)])

    def test_unpaid_or_expired_boosts_give_no_promotion(self):
        poster = make_user('agency')
        newer = make_job(poster, published_hours_ago=1)
        unpaid = make_job(poster, published_hours_ago=5)
        boost(unpaid, paid=False)
        expired = make_job(poster, published_hours_ago=6)
        boost(expired, active=False)
        self.assertEqual(self.job_ids(), [str(newer.pk), str(unpaid.pk), str(expired.pk)])

    def test_only_open_jobs_are_listed(self):
        poster = make_user('agency')
        visible = make_job(poster)
        make_job(poster, status=JobStatus.DRAFT)
        for status in (JobStatus.CLOSED, JobStatus.FILLED, JobStatus.CANCELLED):
            job = make_job(poster)
            Job.objects.filter(pk=job.pk).update(status=status)
        expired = make_job(poster, hours_left=1)
        Job.objects.filter(pk=expired.pk).update(deadline=timezone.now() - timedelta(minutes=1))
        self.assertEqual(self.job_ids(), [str(visible.pk)])
        self.assertEqual(self.api.get('/api/home/').data['jobs']['count'], 1)

    def test_closing_a_job_removes_it_and_hides_its_page_from_others(self):
        job = self.api.post('/api/jobs/', {
            'title': 'Lookbook', 'category': 'photographer', 'job_type': 'editorial', 'description': 'Two days.',
            'city': 'Paris', 'country': 'FR', 'deadline': (timezone.now() + timedelta(days=9)).isoformat(), 'status': 'open',
        }, format='json').data
        model = make_user('model')
        self.assertIn(job['id'], self.job_ids(self.as_user(model)))
        self.assertEqual(self.api.patch(f"/api/jobs/{job['id']}/", {'status': 'filled'}, format='json').status_code, 200)
        self.assertNotIn(job['id'], self.job_ids(self.as_user(model)))
        self.assertEqual(self.as_user(model).get(f"/api/jobs/{job['id']}/").status_code, 404)
        self.assertEqual(self.api.get(f"/api/jobs/{job['id']}/").data['status'], 'filled')  # author still sees it

    def test_filters(self):
        poster = make_user('agency')
        rome = make_job(poster, city='Roma', category='photographer', job_type='editorial', budget_amount=900)
        make_job(poster, city='Milano', budget_amount=300)
        hidden_budget = make_job(poster, city='Roma', budget_amount=5000, show_budget=False)
        soon = make_job(poster, city='Torino', hours_left=20)
        self.assertEqual(self.job_ids(category='photographer'), [str(rome.pk)])
        self.assertEqual(self.job_ids(job_type='editorial'), [str(rome.pk)])
        self.assertEqual(set(self.job_ids(location='roma')), {str(rome.pk), str(hidden_budget.pk)})
        self.assertEqual(self.job_ids(deadline='last_minute'), [str(soon.pk)])  # under 24 h
        self.assertEqual(len(self.job_ids(deadline='normal')), 4)
        self.assertEqual(self.job_ids(min_budget='500'), [str(rome.pk)])  # hidden budgets don't match

    def test_new_listing_type_is_published_in_the_last_24_hours(self):
        poster = make_user('agency')
        fresh = make_job(poster, published_hours_ago=3)
        make_job(poster, published_hours_ago=30)
        self.assertEqual(self.job_ids(deadline='new'), [str(fresh.pk)])

    def test_job_cards_never_show_the_poster(self):
        make_job(make_user('agency', email='secret@example.com', first_name='Private'), budget_amount=500, show_budget=False)
        card = self.api.get('/api/jobs/').data['results'][0]
        self.assertNotIn('posted_by', card)
        self.assertNotIn('secret@example.com', str(card))
        self.assertIsNone(card['budget'])
        detail = self.api.get(f"/api/jobs/{card['id']}/").data
        self.assertNotIn('budget_settings', detail)  # the hidden amount is for the author only
        self.assertIsNone(detail['budget'])
        self.assertNotIn('500', str({k: v for k, v in detail.items() if k != 'id'}))

    # ---------- Posting ----------

    def job_payload(self, **overrides):
        return {
            'title': 'Runway casting', 'category': 'model', 'job_type': 'casting', 'description': 'Open call.',
            'city': 'Milano', 'country': 'IT', 'deadline': (timezone.now() + timedelta(days=5)).isoformat(),
            'status': 'open', **overrides,
        }

    def test_models_cannot_post_jobs_but_other_roles_can(self):
        self.assertEqual(self.as_user(make_user('model')).post('/api/jobs/', self.job_payload(), format='json').status_code, 403)
        for role in ('photographer', 'videomaker', 'agency'):
            user = make_user(role, email=f'poster-{role}@example.com')
            self.assertEqual(self.as_user(user).post('/api/jobs/', self.job_payload(), format='json').status_code, 201, role)
        unfinished = make_user('client', email='new@example.com', onboarding_completed_at=None)
        self.assertEqual(self.as_user(unfinished).post('/api/jobs/', self.job_payload(), format='json').status_code, 403)

    def test_only_the_author_can_edit_and_deadlines_must_be_future(self):
        job = self.api.post('/api/jobs/', self.job_payload(), format='json').data
        other = self.as_user(make_user('agency'))
        self.assertEqual(other.patch(f"/api/jobs/{job['id']}/", {'title': 'Mine now'}, format='json').status_code, 403)
        past = (timezone.now() - timedelta(hours=1)).isoformat()
        self.assertEqual(self.api.post('/api/jobs/', self.job_payload(deadline=past), format='json').status_code, 400)
        self.assertEqual(self.api.patch(f"/api/jobs/{job['id']}/", {'status': 'draft'}, format='json').status_code, 400)

    # ---------- News & events ----------

    def test_news_shows_published_articles_newest_first(self):
        now = timezone.now()
        older = NewsArticle.objects.create(title='A', summary='a', category='fashion', is_published=True, published_at=now - timedelta(days=2))
        newer = NewsArticle.objects.create(title='B', summary='b', category='industry', is_published=True, published_at=now - timedelta(hours=1))
        NewsArticle.objects.create(title='Draft', summary='c', category='fashion')
        scheduled = NewsArticle.objects.create(title='Later', summary='d', category='fashion', is_published=True, published_at=now + timedelta(days=1))
        self.assertEqual([n['id'] for n in self.api.get('/api/news/').data['results']], [str(newer.pk), str(older.pk)])
        self.assertEqual(self.api.get(f'/api/news/{scheduled.pk}/').status_code, 404)

    def test_calendar_returns_upcoming_events_in_range(self):
        now = timezone.now()
        make = lambda title, start, end=None: Event.objects.create(
            title=title, summary='s', category='casting', starts_at=start, ends_at=end, is_published=True
        )
        make('Past', now - timedelta(days=2))
        running = make('Running', now - timedelta(days=1), now + timedelta(days=1))
        inside = make('Inside', now + timedelta(days=3))
        make('Outside', now + timedelta(days=40))
        bounds = {'from': (now - timedelta(days=5)).isoformat(), 'to': (now + timedelta(days=10)).isoformat()}
        res = self.api.get('/api/events/calendar/', bounds)
        self.assertEqual([e['id'] for e in res.data['results']], [str(running.pk), str(inside.pk)])
        for bad in ({}, {'from': 'x', 'to': 'y'}, {'from': '2026-11-01T00:00', 'to': '2026-11-30T00:00'},
                    {'from': now.isoformat(), 'to': (now + timedelta(days=200)).isoformat()}):
            self.assertEqual(self.api.get('/api/events/calendar/', bad).status_code, 400, bad)

    def test_events_are_upcoming_and_chronological_past_ones_archived(self):
        now = timezone.now()
        later = Event.objects.create(title='Later', summary='s', category='workshop', starts_at=now + timedelta(days=20), is_published=True)
        soon = Event.objects.create(title='Soon', summary='s', category='casting', starts_at=now + timedelta(days=2), is_published=True)
        ongoing = Event.objects.create(
            title='Fashion week', summary='s', category='fashion_week',
            starts_at=now - timedelta(days=1), ends_at=now + timedelta(days=3), is_published=True,
        )
        past = Event.objects.create(title='Past', summary='s', category='networking', starts_at=now - timedelta(days=5), is_published=True)
        Event.objects.create(title='Hidden', summary='s', category='other', starts_at=now + timedelta(days=1))
        upcoming = [e['id'] for e in self.api.get('/api/events/').data['results']]
        self.assertEqual(upcoming, [str(ongoing.pk), str(soon.pk), str(later.pk)])
        self.assertEqual([e['id'] for e in self.api.get('/api/events/?when=past').data['results']], [str(past.pk)])
