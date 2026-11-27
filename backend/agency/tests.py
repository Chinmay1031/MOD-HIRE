import threading
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import connection
from django.test import TestCase, TransactionTestCase, skipUnlessDBFeature
from django.utils import timezone
from rest_framework.test import APIClient

from profiles.models import AgencyInvitation, AgencyProfile, ModelProfile, PhotographerProfile

from .models import Assignment, Shift, TeamMember

User = get_user_model()


def make_user(email, role, **fields):
    user = User.objects.create_user(
        email=email, password='Velvet-Lantern-42', role=role, first_name=email.split('@')[0].title(),
        onboarding_completed_at=timezone.now(), email_verified_at=timezone.now(), **fields,
    )
    profile = {'agency': AgencyProfile, 'model': ModelProfile, 'photographer': PhotographerProfile}[role]
    extra = {'agency_name': f'{user.first_name} Agency'} if role == 'agency' else {}
    profile.objects.create(user=user, city='Milano', country='IT', **extra)
    return user


def represent(agency, talent):
    AgencyInvitation.objects.create(
        agency=agency, email=talent.email, invited_role=talent.role, status=AgencyInvitation.Status.ACCEPTED,
        invitee=talent, responded_at=timezone.now(),
    )


def book(agency, talent, start, end, status=Assignment.Status.ACCEPTED, **fields):
    now = timezone.now()
    return Assignment.objects.create(
        agency=agency, talent=talent, title=fields.pop('title', 'Campaign'),
        starts_at=now + start, ends_at=now + end, status=status, **fields,
    )


class AgencyAccessTests(TestCase):
    def setUp(self):
        self.agency = make_user('nord@example.com', 'agency')
        self.other = make_user('sud@example.com', 'agency')
        self.model = make_user('giulia@example.com', 'model')
        self.client = APIClient()

    def test_only_finished_agency_accounts_get_in(self):
        self.client.force_authenticate(self.model)
        self.assertEqual(self.client.get('/api/agency/overview/').status_code, 403)
        unfinished = make_user('new@example.com', 'agency')
        unfinished.onboarding_completed_at = None
        unfinished.save()
        self.client.force_authenticate(unfinished)
        self.assertEqual(self.client.get('/api/agency/overview/').status_code, 403)
        self.client.logout()
        self.assertIn(self.client.get('/api/agency/overview/').status_code, (401, 403))

    def test_agencies_never_see_each_others_records(self):
        represent(self.other, self.model)
        theirs = book(self.other, self.model, timedelta(hours=-1), timedelta(hours=2))
        member = TeamMember.objects.create(agency=self.other, name='Paola')
        self.client.force_authenticate(self.agency)
        overview = self.client.get('/api/agency/overview/').data
        self.assertEqual(overview['roster'], {'models': 0, 'creatives': 0})
        self.assertEqual(overview['working_models']['count'], 0)
        self.assertEqual(self.client.get('/api/agency/team/').data['members'], [])
        res = self.client.patch(f'/api/agency/assignments/{theirs.pk}/', {'payment_status': 'paid'}, format='json')
        self.assertEqual(res.status_code, 404)
        self.assertEqual(self.client.delete(f'/api/agency/team/{member.pk}/').status_code, 404)

    def test_unpublished_talent_outside_the_roster_cant_be_booked(self):
        self.client.force_authenticate(self.agency)
        now = timezone.now()
        payload = {
            'talent_id': str(self.model.pk), 'title': 'Lookbook',
            'starts_at': (now + timedelta(days=1)).isoformat(), 'ends_at': (now + timedelta(days=2)).isoformat(),
        }
        res = self.client.post('/api/agency/assignments/', payload, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('talent_id', res.data)
        represent(self.agency, self.model)
        res = self.client.post('/api/agency/assignments/', payload, format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(res.data['status'], 'offered')


class AgencyProfileEditTests(TestCase):
    """The agency's Overview page edits its details through the registration step endpoint."""

    def test_finished_agency_can_edit_its_details(self):
        agency = make_user('nord@example.com', 'agency', phone_verified_at=timezone.now())
        client = APIClient()
        client.force_authenticate(agency)
        res = client.patch('/api/registration/step/', {'step': 'details', 'profile': {
            'agency_name': 'Nord Models', 'representative_role': 'Director', 'boards': ['curve', 'curve'],
            'description': 'Editorial agency.', 'verification_status': 'verified',
        }}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        profile = AgencyProfile.objects.get(user=agency)
        self.assertEqual(profile.agency_name, 'Nord Models')
        self.assertEqual(profile.boards, ['curve'])
        # Verification is never set by the agency itself.
        self.assertEqual(profile.verification_status, 'pending')
        agency.refresh_from_db()  # each real request loads the user afresh
        self.assertEqual(client.get('/api/auth/me/').data['agency_name'], 'Nord Models')


class AgencyDashboardTests(TestCase):
    def setUp(self):
        self.agency = make_user('nord@example.com', 'agency')
        self.client = APIClient()
        self.client.force_authenticate(self.agency)

    def test_working_means_accepted_and_running_now(self):
        models = [make_user(f'm{i}@example.com', 'model') for i in range(5)]
        for m in models:
            represent(self.agency, m)
        book(self.agency, models[0], timedelta(hours=-2), timedelta(hours=3), title='Running')
        book(self.agency, models[1], timedelta(days=1), timedelta(days=2), title='Accepted, in the future')
        book(self.agency, models[2], timedelta(days=-3), timedelta(days=-2), title='Finished')
        book(self.agency, models[3], timedelta(hours=-1), timedelta(hours=1), status=Assignment.Status.OFFERED)
        book(self.agency, models[4], timedelta(hours=-1), timedelta(hours=1), status=Assignment.Status.CANCELLED)

        data = self.client.get('/api/agency/overview/').data
        self.assertEqual(data['working_models']['count'], 1)
        self.assertEqual([p['assignment'] for p in data['working_models']['people']], ['Running'])
        self.assertEqual(data['roster']['models'], 5)
        self.assertIsNone(data['balance'])

        states = {
            s: self.client.get(f'/api/agency/assignments/?group=models&state={s}').data['count']
            for s in ('working', 'upcoming', 'completed', 'offers')
        }
        self.assertEqual(states, {'working': 1, 'upcoming': 1, 'completed': 1, 'offers': 2})

    def test_roster_counts_only_active_finished_accounts(self):
        active = make_user('a@example.com', 'model')
        disabled = make_user('b@example.com', 'model', is_active=False)
        photographer = make_user('p@example.com', 'photographer')
        for user in (active, disabled, photographer):
            represent(self.agency, user)
        data = self.client.get('/api/agency/overview/').data
        self.assertEqual(data['roster'], {'models': 1, 'creatives': 1})
        summary = self.client.get('/api/agency/summary/?group=models').data
        self.assertEqual(summary['roster'], [{'role': 'model', 'label': 'Model', 'active': 1, 'inactive': 1}])

    def test_card_preview_is_capped_but_count_is_not(self):
        for i in range(5):
            m = make_user(f'w{i}@example.com', 'model')
            represent(self.agency, m)
            book(self.agency, m, timedelta(hours=-1), timedelta(hours=1))
        data = self.client.get('/api/agency/overview/').data['working_models']
        self.assertEqual(data['count'], 5)
        self.assertEqual(len(data['people']), 3)

    def test_team_on_duty_follows_running_shifts(self):
        now = timezone.now()
        on = TeamMember.objects.create(agency=self.agency, name='Ada', role='booking')
        later = TeamMember.objects.create(agency=self.agency, name='Bea')
        inactive = TeamMember.objects.create(agency=self.agency, name='Cora', is_active=False)
        Shift.objects.create(member=on, starts_at=now - timedelta(hours=1), ends_at=now + timedelta(hours=1))
        Shift.objects.create(member=later, starts_at=now + timedelta(hours=2), ends_at=now + timedelta(hours=5))
        Shift.objects.create(member=inactive, starts_at=now - timedelta(hours=1), ends_at=now + timedelta(hours=1))
        team = self.client.get('/api/agency/overview/').data['team']
        self.assertEqual(team['on_duty'], 1)
        self.assertEqual([p['name'] for p in team['people']], ['Ada'])

    def test_summary_fees_split_paid_and_outstanding_per_currency(self):
        m = make_user('m@example.com', 'model')
        represent(self.agency, m)
        book(self.agency, m, timedelta(days=-5), timedelta(days=-4), fee_amount='500.00', payment_status='paid')
        book(self.agency, m, timedelta(days=-3), timedelta(days=-2), fee_amount='300.00')
        book(self.agency, m, timedelta(days=-3), timedelta(days=-2), fee_amount='100.00', currency='GBP')
        data = self.client.get('/api/agency/summary/').data
        fees = {f['currency']: (f['paid'], f['outstanding']) for f in data['fees']}
        self.assertEqual(fees, {'EUR': ('500.00', '300.00'), 'GBP': ('0.00', '100.00')})
        self.assertEqual(data['assignments']['completed'], 3)

    def test_summary_rejects_bad_ranges(self):
        self.assertEqual(self.client.get('/api/agency/summary/?from=2026-05-01&to=2026-04-01').status_code, 400)
        self.assertEqual(self.client.get('/api/agency/summary/?from=2020-01-01&to=2026-04-01').status_code, 400)
        self.assertEqual(self.client.get('/api/agency/summary/?from=yesterday').status_code, 400)

    def test_directory_lists_published_talent_and_roster_only(self):
        published = make_user('pub@example.com', 'model')
        published.modelprofile.is_published = True
        published.modelprofile.save()
        on_roster = make_user('roster@example.com', 'model')
        represent(self.agency, on_roster)
        make_user('hidden@example.com', 'model')
        rows = self.client.get('/api/agency/talent/?group=models').data['results']
        self.assertEqual({r['id'] for r in rows}, {str(published.pk), str(on_roster.pk)})
        roster_only = self.client.get('/api/agency/talent/?group=models&scope=roster').data['results']
        self.assertEqual([r['id'] for r in roster_only], [str(on_roster.pk)])

    def test_finished_bookings_cant_be_cancelled(self):
        m = make_user('m@example.com', 'model')
        represent(self.agency, m)
        done = book(self.agency, m, timedelta(days=-3), timedelta(days=-2))
        res = self.client.patch(f'/api/agency/assignments/{done.pk}/', {'status': 'cancelled'}, format='json')
        self.assertEqual(res.status_code, 400)
        res = self.client.patch(f'/api/agency/assignments/{done.pk}/', {'payment_status': 'paid'}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['payment_status'], 'paid')


class BookingResponseTests(TestCase):
    def setUp(self):
        self.agency = make_user('nord@example.com', 'agency')
        self.model = make_user('giulia@example.com', 'model')
        represent(self.agency, self.model)
        self.client = APIClient()

    def test_talent_accepts_once_and_only_their_own_offer(self):
        offer = book(self.agency, self.model, timedelta(days=1), timedelta(days=2), status=Assignment.Status.OFFERED)
        stranger = make_user('x@example.com', 'model')
        self.client.force_authenticate(stranger)
        self.assertEqual(self.client.post(f'/api/bookings/{offer.pk}/respond/', {'accept': True}, format='json').status_code, 404)

        self.client.force_authenticate(self.model)
        self.assertEqual(len(self.client.get('/api/bookings/mine/').data['offers']), 1)
        res = self.client.post(f'/api/bookings/{offer.pk}/respond/', {'accept': True}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['state'], 'upcoming')
        res = self.client.post(f'/api/bookings/{offer.pk}/respond/', {'accept': False}, format='json')
        self.assertEqual(res.status_code, 400)
        offer.refresh_from_db()
        self.assertEqual(offer.status, 'accepted')

    def test_cancelled_offer_cant_be_accepted(self):
        offer = book(self.agency, self.model, timedelta(days=1), timedelta(days=2), status=Assignment.Status.CANCELLED)
        self.client.force_authenticate(self.model)
        res = self.client.post(f'/api/bookings/{offer.pk}/respond/', {'accept': True}, format='json')
        self.assertEqual(res.status_code, 400)


@skipUnlessDBFeature('has_select_for_update')
class ConcurrentResponseTests(TransactionTestCase):
    """Two answers at the same moment: exactly one is applied."""

    def test_only_one_simultaneous_answer_wins(self):
        agency = make_user('nord@example.com', 'agency')
        model = make_user('giulia@example.com', 'model')
        represent(agency, model)
        offer = book(agency, model, timedelta(days=1), timedelta(days=2), status=Assignment.Status.OFFERED)
        barrier = threading.Barrier(2)
        codes = []

        def answer(accept):
            client = APIClient()
            client.force_authenticate(model)
            barrier.wait()
            codes.append(client.post(f'/api/bookings/{offer.pk}/respond/', {'accept': accept}, format='json').status_code)
            connection.close()

        threads = [threading.Thread(target=answer, args=(a,)) for a in (True, False)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        self.assertEqual(sorted(codes), [200, 400])
