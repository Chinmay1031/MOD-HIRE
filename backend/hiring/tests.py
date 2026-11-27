"""Negotiation, selection, urgent jobs, Find & Hire and Work & Payments."""
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core import mail
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from agency.models import Assignment
from community.models import Job
from dashboard.models import PublishedProfile
from profiles.models import ClientProfile, ModelProfile, PhotographerProfile, Specialization

from .models import Application

User = get_user_model()
PASSWORD = 'Velvet-Lantern-42'


def make(email, role, published=False, specs=()):
    user = User.objects.create_user(
        email=email, password=PASSWORD, role=role, first_name=email.split('@')[0].title(),
        onboarding_completed_at=timezone.now(), email_verified_at=timezone.now(),
    )
    if role == 'client':
        ClientProfile.objects.create(user=user, client_type='private', city='Milano', country='IT')
    else:
        profile = {'model': ModelProfile, 'photographer': PhotographerProfile}[role].objects.create(
            user=user, city='Milano', country='IT', is_published=published
        )
        for slug in specs:
            profile.specializations.add(Specialization.objects.get(role=role, slug=slug))
        if published:
            PublishedProfile.objects.create(user=user, public_data={'city': 'Milano', 'country': 'IT'}, content={}, published_at=timezone.now())
    return user


class Base(TestCase):
    def setUp(self):
        self.client_user = make('brand@example.com', 'client')
        self.giulia = make('giulia@example.com', 'model', published=True)
        self.marta = make('marta@example.com', 'model', published=True)
        self.api = APIClient()

    def as_(self, user):
        self.api.force_authenticate(user)
        return self.api

    def job(self, **fields):
        now = timezone.now()
        defaults = dict(
            posted_by=self.client_user, title='Campaign', category='model', job_type='campaign', description='x',
            city='Milano', deadline=now + timedelta(days=5), budget_amount='500.00', status='open',
            shoot_starts_at=now + timedelta(days=10), shoot_ends_at=now + timedelta(days=10, hours=8),
        )
        defaults.update(fields)
        return Job.objects.create(**defaults)

    def post(self, user, url, body):
        return self.as_(user).post(url, body, format='json')


class NegotiationTests(Base):
    def test_accepting_the_price_does_not_hire(self):
        job = self.job()
        res = self.post(self.giulia, f'/api/jobs/{job.pk}/apply/', {'action': 'accept', 'price': '500.00'})
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.json()['status'], 'agreed')
        self.assertEqual(res.json()['status_label'], 'Price agreed — awaiting client selection')
        self.assertFalse(Assignment.objects.exists())

    def test_two_counteroffers_then_final(self):
        job = self.job()
        app_id = self.post(self.giulia, f'/api/jobs/{job.pk}/apply/', {'action': 'negotiate', 'price': '800', 'note': 'Two looks'}).json()['id']
        decide = lambda body: self.post(self.client_user, f'/api/applications/{app_id}/decide/', body)
        respond = lambda body: self.post(self.giulia, f'/api/applications/{app_id}/respond/', body)

        self.assertEqual(decide({'action': 'counter', 'price': '600'}).json()['status_label'], 'Client counteroffer — Round 1')
        self.assertEqual(respond({'action': 'negotiate', 'price': '700'}).status_code, 200)
        final = decide({'action': 'counter', 'price': '650'}).json()
        self.assertTrue(final['is_final_offer'])
        self.assertEqual(final['status_label'], 'Client final counteroffer — Round 2')
        # The professional now only accepts or declines.
        self.assertEqual(respond({'action': 'negotiate', 'price': '660'}).status_code, 400)
        res = self.as_(self.giulia).get(f'/api/applications/{app_id}/').json()
        self.assertEqual(res['actions'], ['accept', 'decline'])
        agreed = respond({'action': 'accept', 'price': '500.00'}).json()
        self.assertEqual(agreed['agreed_price'], '650.00')
        self.assertEqual([e['action'] for e in agreed['events']], ['requested', 'countered', 'requested', 'countered', 'accepted'])

    def test_third_counteroffer_refused_by_the_server(self):
        job = self.job()
        app = Application.objects.create(job=job, professional=self.giulia, status='requested', current_price=900, client_counteroffers=2)
        res = self.post(self.client_user, f'/api/applications/{app.pk}/decide/', {'action': 'counter', 'price': '700'})
        self.assertEqual(res.status_code, 400)

    def test_only_the_poster_decides_and_only_participants_see(self):
        job = self.job()
        app_id = self.post(self.giulia, f'/api/jobs/{job.pk}/apply/', {'action': 'accept', 'price': '500.00'}).json()['id']
        self.assertEqual(self.post(self.giulia, f'/api/applications/{app_id}/decide/', {'action': 'hire'}).status_code, 403)
        self.assertEqual(self.as_(self.marta).get(f'/api/applications/{app_id}/').status_code, 403)
        self.assertEqual(self.as_(self.marta).get(f'/api/jobs/{job.pk}/applications/').status_code, 403)

    def test_eligibility_and_duplicates(self):
        job = self.job(category='photographer')
        self.assertEqual(self.post(self.giulia, f'/api/jobs/{job.pk}/apply/', {'action': 'accept', 'price': '500.00'}).status_code, 403)
        model_job = self.job()
        self.assertEqual(self.post(self.client_user, f'/api/jobs/{model_job.pk}/apply/', {'action': 'accept', 'price': '500.00'}).status_code, 403)
        self.assertEqual(self.post(self.giulia, f'/api/jobs/{model_job.pk}/apply/', {'action': 'accept', 'price': '500.00'}).status_code, 201)
        self.assertEqual(self.post(self.giulia, f'/api/jobs/{model_job.pk}/apply/', {'action': 'accept', 'price': '500.00'}).status_code, 400)

    def test_justification_is_limited(self):
        job = self.job()
        res = self.post(self.giulia, f'/api/jobs/{job.pk}/apply/', {'action': 'negotiate', 'price': '600', 'note': 'x' * 301})
        self.assertEqual(res.status_code, 400)


class SelectionTests(Base):
    def agreed(self, job, user):
        return self.post(user, f'/api/jobs/{job.pk}/apply/', {'action': 'accept', 'price': '500.00'}).json()['id']

    def test_hire_creates_one_confirmed_booking_and_respects_capacity(self):
        job = self.job(positions=1)
        a = self.agreed(job, self.giulia)
        b = self.agreed(job, self.marta)
        self.assertEqual(self.post(self.client_user, f'/api/applications/{b}/decide/', {'action': 'waitlist'}).json()['status'], 'waitlisted')
        res = self.post(self.client_user, f'/api/applications/{a}/decide/', {'action': 'hire'})
        self.assertEqual(res.status_code, 200, res.content)
        booking = Assignment.objects.get()
        self.assertEqual((booking.agency, booking.talent, booking.status), (self.client_user, self.giulia, 'accepted'))
        self.assertEqual(str(booking.fee_amount), '500.00')
        self.assertEqual(self.post(self.client_user, f'/api/applications/{a}/decide/', {'action': 'hire'}).status_code, 400)
        self.assertEqual(self.post(self.client_user, f'/api/applications/{b}/decide/', {'action': 'hire'}).status_code, 400)
        job.refresh_from_db()
        self.assertEqual(job.status, 'filled')
        self.assertTrue(any('hired' in m.body for m in mail.outbox))

    def test_waitlisted_is_not_hired_and_can_be_hired_later(self):
        job = self.job(positions=2)
        a = self.agreed(job, self.giulia)
        self.post(self.client_user, f'/api/applications/{a}/decide/', {'action': 'waitlist'})
        self.assertFalse(Assignment.objects.exists())
        self.assertEqual(self.post(self.client_user, f'/api/applications/{a}/decide/', {'action': 'hire'}).json()['status'], 'hired')

    def test_cannot_hire_without_agreement(self):
        job = self.job()
        app_id = self.post(self.giulia, f'/api/jobs/{job.pk}/apply/', {'action': 'negotiate', 'price': '900'}).json()['id']
        self.assertEqual(self.post(self.client_user, f'/api/applications/{app_id}/decide/', {'action': 'hire'}).status_code, 400)
        self.assertEqual(self.post(self.client_user, f'/api/applications/{app_id}/decide/', {'action': 'waitlist'}).status_code, 400)


class UrgentTests(Base):
    def body(self, starts_in):
        now = timezone.now()
        return {
            'title': 'Tomorrow', 'category': 'model', 'job_type': 'campaign', 'description': 'x', 'city': 'Milano',
            'deadline': (now + timedelta(hours=20)).isoformat(), 'budget_amount': '400.00', 'pricing': 'urgent',
            'shoot_starts_at': (now + starts_in).isoformat(), 'shoot_ends_at': (now + starts_in + timedelta(hours=6)).isoformat(),
            'status': 'open',
        }

    def test_only_within_72_hours(self):
        self.assertEqual(self.post(self.client_user, '/api/jobs/', self.body(timedelta(days=4))).status_code, 400)
        self.assertEqual(self.post(self.client_user, '/api/jobs/', self.body(timedelta(hours=-1))).status_code, 400)
        self.assertEqual(self.post(self.client_user, '/api/jobs/', self.body(timedelta(hours=30))).status_code, 201)

    def test_fixed_price_no_negotiation_no_edits(self):
        job_id = self.post(self.client_user, '/api/jobs/', self.body(timedelta(hours=30))).json()['id']
        self.assertEqual(self.post(self.giulia, f'/api/jobs/{job_id}/apply/', {'action': 'negotiate', 'price': '600'}).status_code, 400)
        res = self.post(self.giulia, f'/api/jobs/{job_id}/apply/', {'action': 'accept', 'price': '400.00'})
        self.assertEqual(res.json()['status_label'], 'Applied at fixed price — awaiting client selection')
        edit = self.as_(self.client_user).patch(f'/api/jobs/{job_id}/', {'budget_amount': '300.00'}, format='json')
        self.assertEqual(edit.status_code, 400)
        hired = self.post(self.client_user, f'/api/applications/{res.json()["id"]}/decide/', {'action': 'hire'}).json()
        self.assertEqual(hired['agreed_price'], '400.00')


class FindAndHireTests(Base):
    def setUp(self):
        super().setUp()
        self.ph = make('luca@example.com', 'photographer', published=True, specs=['events'])
        self.ph_fashion = make('ivo@example.com', 'photographer', published=True, specs=['fashion'])
        self.hidden = make('nina@example.com', 'model', published=False)

    def test_directory_groups(self):
        api = self.as_(self.client_user)
        models = {p['id'] for p in api.get('/api/hire/professionals/?group=models').json()['results']}
        self.assertEqual(models, {str(self.giulia.pk), str(self.marta.pk)})  # unpublished excluded
        events = {p['id'] for p in api.get('/api/hire/professionals/?group=events').json()['results']}
        self.assertEqual(events, {str(self.ph.pk)})
        self.assertEqual(self.as_(self.giulia).get('/api/hire/professionals/?group=models').status_code, 403)

    def request(self, ids, group='models'):
        now = timezone.now()
        return self.post(self.client_user, '/api/hire/requests/', {
            'group': group, 'professional_ids': ids, 'title': 'Lookbook', 'job_type': 'editorial', 'description': 'Studio day',
            'city': 'Milano', 'deadline': (now + timedelta(days=3)).isoformat(), 'budget_amount': '450.00',
            'shoot_starts_at': (now + timedelta(days=7)).isoformat(), 'shoot_ends_at': (now + timedelta(days=7, hours=6)).isoformat(),
        })

    def test_request_invites_privately(self):
        res = self.request([str(self.giulia.pk)])
        self.assertEqual(res.status_code, 201, res.content)
        job_id = res.json()['job_id']
        # Not on the public board, not visible to others.
        self.assertEqual(self.as_(self.marta).get('/api/jobs/').json()['count'], 0)
        self.assertEqual(self.as_(self.marta).get(f'/api/jobs/{job_id}/').status_code, 404)
        self.assertEqual(self.post(self.marta, f'/api/jobs/{job_id}/apply/', {'action': 'accept', 'price': '500.00'}).status_code, 403)
        # The invited model sees it and answers.
        detail = self.as_(self.giulia).get(f'/api/jobs/{job_id}/').json()
        self.assertEqual(detail['my_application']['status'], 'invited')
        res = self.post(self.giulia, f'/api/applications/{detail["my_application"]["id"]}/respond/', {'action': 'accept', 'price': '500.00'})
        self.assertEqual(res.json()['status'], 'agreed')

    def test_request_refuses_unpublished_or_wrong_group(self):
        self.assertEqual(self.request([str(self.hidden.pk)]).status_code, 400)
        self.assertEqual(self.request([str(self.ph.pk)], group='models').status_code, 400)


class WorkAndPaymentsTests(Base):
    def test_overview_and_recording_a_payment(self):
        now = timezone.now()
        done = Assignment.objects.create(agency=self.client_user, talent=self.giulia, title='Shoot A', starts_at=now - timedelta(days=3),
                                         ends_at=now - timedelta(days=2), fee_amount='500.00', currency='EUR', status='accepted')
        Assignment.objects.create(agency=self.client_user, talent=self.marta, title='Shoot B', starts_at=now + timedelta(days=3),
                                  ends_at=now + timedelta(days=4), fee_amount='300.00', currency='USD', status='accepted')
        api = self.as_(self.client_user)
        res = api.post(f'/api/hire/bookings/{done.pk}/payment/', {'paid': True}, format='json')
        self.assertEqual(res.json()['payment_status'], 'paid')
        data = api.get('/api/hire/overview/').json()
        totals = {t['currency']: t for t in data['payments']['totals']}
        self.assertEqual((totals['EUR']['paid'], totals['USD']['pending']), ('500.00', '300.00'))
        self.assertEqual(data['stats']['completed_bookings'], 1)
        self.assertEqual(data['stats']['professionals_hired'], 2)
        self.assertEqual(len(data['archive']), 2)

    def test_only_own_records(self):
        other = make('other@example.com', 'client')
        booking = Assignment.objects.create(agency=self.client_user, talent=self.giulia, title='Mine', starts_at=timezone.now(),
                                            ends_at=timezone.now() + timedelta(hours=1), fee_amount='1.00', status='accepted')
        api = self.as_(other)
        self.assertEqual(api.post(f'/api/hire/bookings/{booking.pk}/payment/', {'paid': True}, format='json').status_code, 404)
        self.assertEqual(api.get('/api/hire/overview/').json()['payments']['history'], [])
        self.assertEqual(self.as_(self.giulia).get('/api/hire/overview/').status_code, 403)


class ReviewRegressionTests(Base):
    """Found in review: each must stay fixed."""

    def urgent(self):
        now = timezone.now()
        return self.post(self.client_user, '/api/jobs/', {
            'title': 'Tomorrow', 'category': 'model', 'job_type': 'campaign', 'description': 'x', 'city': 'Milano',
            'deadline': (now + timedelta(hours=20)).isoformat(), 'budget_amount': '400.00', 'pricing': 'urgent',
            'shoot_starts_at': (now + timedelta(hours=24)).isoformat(), 'status': 'open',
        }).json()['id']

    def test_urgent_shoot_date_is_locked(self):
        job_id = self.urgent()
        later = (timezone.now() + timedelta(days=60)).isoformat()
        res = self.as_(self.client_user).patch(f'/api/jobs/{job_id}/', {'shoot_starts_at': later}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_accept_needs_the_price_that_was_shown(self):
        job = self.job()
        res = self.post(self.giulia, f'/api/jobs/{job.pk}/apply/', {'action': 'accept', 'price': '900.00'})
        self.assertEqual(res.status_code, 400)
        self.assertFalse(Application.objects.exists())

    def test_invitation_price_and_hidden_budget(self):
        now = timezone.now()
        body = {
            'group': 'models', 'professional_ids': [str(self.giulia.pk)], 'title': 'Lookbook', 'job_type': 'editorial',
            'description': 'x', 'city': 'Milano', 'deadline': (now + timedelta(days=3)).isoformat(),
            'shoot_starts_at': (now + timedelta(days=7)).isoformat(), 'budget_amount': '900.00',
        }
        hidden = self.post(self.client_user, '/api/hire/requests/', {**body, 'show_budget': False}).json()['job_id']
        mine = self.as_(self.giulia).get(f'/api/jobs/{hidden}/').json()['my_application']
        self.assertIsNone(mine['current_price'])
        self.assertTrue(all(e['amount'] is None for e in mine['events']))
        self.assertNotIn('accept', mine['actions'])

        shown = self.post(self.client_user, '/api/hire/requests/', body).json()['job_id']
        self.as_(self.client_user).patch(f'/api/jobs/{shown}/', {'budget_amount': '100.00'}, format='json')
        app = self.as_(self.giulia).get(f'/api/jobs/{shown}/').json()['my_application']
        res = self.post(self.giulia, f'/api/applications/{app["id"]}/respond/', {'action': 'accept'})
        self.assertEqual(res.json()['agreed_price'], '900.00')

    def test_no_negotiation_on_cancelled_jobs(self):
        job = self.job()
        app_id = self.post(self.giulia, f'/api/jobs/{job.pk}/apply/', {'action': 'negotiate', 'price': '800'}).json()['id']
        job.status = 'cancelled'
        job.save()
        self.assertEqual(self.post(self.client_user, f'/api/applications/{app_id}/decide/', {'action': 'counter', 'price': '600'}).status_code, 400)
        self.assertEqual(self.post(self.client_user, f'/api/applications/{app_id}/decide/', {'action': 'reject'}).status_code, 200)

