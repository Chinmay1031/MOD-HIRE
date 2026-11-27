"""Role workspaces: permissions, preview, team sign-ins, tasks and isolation."""
import re
from datetime import date, timedelta

from django.core import mail
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from . import permissions as perms
from .models import AgencyEvent, AgencyRole, Expense, Invoice, TeamMember, TeamTask
from .tests import User, make_user


def staff_for(agency, name, role, **fields):
    """A team member with an active sign-in, as if they had accepted the invite."""
    user = User.objects.create_user(
        email=f'{name.lower()}@{agency.email.split("@")[0]}.example', password='Velvet-Lantern-42', role='staff',
        first_name=name, onboarding_completed_at=timezone.now(), email_verified_at=timezone.now(),
    )
    member = TeamMember.objects.create(agency=agency, name=name, email=user.email, role=role, user=user, **fields)
    return member


class MatrixTests(TestCase):
    def test_every_role_has_an_entry_and_owner_has_everything(self):
        self.assertEqual(set(perms.ROLE_PERMISSIONS), set(AgencyRole.values))
        self.assertEqual(perms.ROLE_PERMISSIONS[AgencyRole.COMPANY_OWNER], perms.ALL_PERMISSIONS)

    def test_finance_is_never_assumed(self):
        for role in (AgencyRole.AGENCY_ADMINISTRATOR, AgencyRole.BOOKING_MANAGER, AgencyRole.TEAM_MEMBER):
            self.assertNotIn(perms.FINANCE_VIEW, perms.ROLE_PERMISSIONS[role])
        granted = perms.permissions_for_roles([AgencyRole.AGENCY_ADMINISTRATOR], [perms.FINANCE_VIEW])
        self.assertIn(perms.FINANCE_VIEW, granted)

    def test_owner_only_powers_cannot_be_granted(self):
        granted = perms.permissions_for_roles([AgencyRole.TEAM_MEMBER], [perms.SETTINGS, perms.PREVIEW, perms.TEAM_ACCESS])
        self.assertEqual(granted, frozenset())

    def test_multiple_roles_combine(self):
        both = perms.permissions_for_roles([AgencyRole.BOOKING_MANAGER, AgencyRole.EVENT_MANAGER])
        self.assertIn(perms.BOOKINGS_MANAGE, both)
        self.assertIn(perms.EVENTS_MANAGE, both)
        self.assertNotIn(perms.FINANCE_VIEW, both)


class WorkspaceTests(TestCase):
    def setUp(self):
        self.agency = make_user('nord@example.com', 'agency')
        self.client = APIClient()

    def login(self, member):
        self.client.force_authenticate(member.user)

    def test_owner_account_is_company_owner(self):
        self.client.force_authenticate(self.agency)
        data = self.client.get('/api/agency/workspace/').json()
        self.assertTrue(data['is_owner_account'])
        self.assertEqual(data['active_role'], 'company_owner')
        self.assertTrue(data['can_preview'])
        self.assertEqual(len(data['preview_roles']), 8)

    def test_team_member_sees_only_own_role(self):
        member = staff_for(self.agency, 'Ada', AgencyRole.TEAM_MEMBER)
        self.login(member)
        data = self.client.get('/api/agency/workspace/').json()
        self.assertEqual(data['active_role'], 'team_member')
        self.assertFalse(data['can_preview'])
        self.assertEqual(data['permissions'], [])
        for url in ('/api/agency/finance/', '/api/agency/invoices/', '/api/agency/team/', '/api/agency/summary/',
                    '/api/agency/booking-requests/', '/api/agency/events/'):
            self.assertEqual(self.client.get(url).status_code, 403, url)

    def test_staff_cannot_select_another_role(self):
        member = staff_for(self.agency, 'Bo', AgencyRole.BOOKING_MANAGER)
        self.login(member)
        res = self.client.post('/api/agency/workspace/preview/', {'role': 'company_owner'}, format='json')
        self.assertEqual(res.status_code, 403)
        self.assertEqual(self.client.get('/api/agency/finance/').status_code, 403)

    def test_each_manager_reaches_their_own_area_only(self):
        expected = {
            AgencyRole.BOOKING_MANAGER: ('/api/agency/booking-requests/', '/api/agency/invoices/'),
            AgencyRole.TALENT_MANAGER: ('/api/agency/applications/', '/api/agency/events/'),
            AgencyRole.EVENT_MANAGER: ('/api/agency/events/', '/api/agency/productions/'),
            AgencyRole.PH_VM_COORDINATOR: ('/api/agency/productions/', '/api/agency/finance/'),
            AgencyRole.FINANCIAL_MANAGER: ('/api/agency/invoices/', '/api/agency/team/'),
            AgencyRole.AGENCY_ADMINISTRATOR: ('/api/agency/team/', '/api/agency/finance/'),
        }
        for role, (allowed, denied) in expected.items():
            member = staff_for(self.agency, role.replace('_', ''), role)
            self.login(member)
            self.assertEqual(self.client.get(allowed).status_code, 200, (role, allowed))
            self.assertEqual(self.client.get(denied).status_code, 403, (role, denied))

    def test_administrator_gets_finance_only_when_granted(self):
        admin = staff_for(self.agency, 'Al', AgencyRole.AGENCY_ADMINISTRATOR)
        self.login(admin)
        self.assertEqual(self.client.get('/api/agency/finance/').status_code, 403)
        admin.granted_permissions = [perms.FINANCE_VIEW]
        admin.save()
        self.assertEqual(self.client.get('/api/agency/finance/').status_code, 200)
        self.assertEqual(self.client.post('/api/agency/expenses/', {}, format='json').status_code, 403)

    def test_deactivated_member_loses_access(self):
        member = staff_for(self.agency, 'Cy', AgencyRole.BOOKING_MANAGER)
        self.login(member)
        member.is_active = False
        member.save()
        self.assertEqual(self.client.get('/api/agency/workspace/').status_code, 403)

    def test_other_platform_roles_get_nothing(self):
        model = make_user('giulia@example.com', 'model')
        self.client.force_authenticate(model)
        self.assertEqual(self.client.get('/api/agency/workspace/').status_code, 403)


class PreviewTests(TestCase):
    def setUp(self):
        self.agency = make_user('nord@example.com', 'agency')
        self.client = APIClient()
        self.client.force_login(self.agency)

    def preview(self, role):
        return self.client.post('/api/agency/workspace/preview/', {'role': role}, format='json')

    def test_preview_applies_the_role_and_persists_until_cleared(self):
        self.assertEqual(self.client.get('/api/agency/finance/').status_code, 200)
        data = self.preview('team_member').json()
        self.assertEqual(data['preview_role'], 'team_member')
        self.assertTrue(data['can_preview'])  # can still switch back
        self.assertEqual(self.client.get('/api/agency/finance/').status_code, 403)
        self.assertEqual(self.client.get('/api/agency/workspace/').json()['active_role'], 'team_member')
        self.preview('financial_manager')
        self.assertEqual(self.client.get('/api/agency/finance/').status_code, 200)
        self.assertEqual(self.client.get('/api/agency/team/').status_code, 403)
        self.preview(None)
        self.assertEqual(self.client.get('/api/agency/team/').status_code, 200)

    def test_preview_keeps_data(self):
        TeamTask.objects.create(agency=self.agency, title='Call the venue')
        self.preview('team_member')
        self.preview(None)
        self.assertEqual(TeamTask.objects.filter(agency=self.agency).count(), 1)

    def test_preview_can_be_switched_off(self):
        with self.settings(AGENCY_ROLE_PREVIEW=False):
            self.assertEqual(self.preview('team_member').status_code, 403)

    def test_unknown_role_is_refused(self):
        self.assertEqual(self.preview('superuser').status_code, 400)


class TeamManagementTests(TestCase):
    def setUp(self):
        self.agency = make_user('nord@example.com', 'agency')
        self.client = APIClient()

    def test_administrator_cannot_hand_out_access_they_lack(self):
        admin = staff_for(self.agency, 'Al', AgencyRole.AGENCY_ADMINISTRATOR)
        self.client.force_authenticate(admin.user)
        res = self.client.post('/api/agency/team/', {'name': 'Fin', 'role': 'financial_manager'}, format='json')
        self.assertEqual(res.status_code, 400)
        res = self.client.post('/api/agency/team/', {'name': 'Bob', 'role': 'booking_manager'}, format='json')
        self.assertEqual(res.status_code, 201)
        res = self.client.post(
            '/api/agency/team/', {'name': 'Eve', 'role': 'team_member', 'granted_permissions': ['finance.view']}, format='json'
        )
        self.assertEqual(res.status_code, 400)

    def test_nobody_edits_themselves_or_someone_with_more_access(self):
        admin = staff_for(self.agency, 'Al', AgencyRole.AGENCY_ADMINISTRATOR)
        co_owner = TeamMember.objects.create(agency=self.agency, name='Co', role=AgencyRole.COMPANY_OWNER)
        self.client.force_authenticate(admin.user)
        self.assertEqual(self.client.patch(f'/api/agency/team/{admin.pk}/', {'role': 'company_owner'}, format='json').status_code, 403)
        self.assertEqual(self.client.patch(f'/api/agency/team/{co_owner.pk}/', {'is_active': False}, format='json').status_code, 403)

    def test_invite_and_join(self):
        member = TeamMember.objects.create(agency=self.agency, name='Mia', email='mia@example.com', role='event_manager')
        self.client.force_authenticate(self.agency)
        res = self.client.post(f'/api/agency/team/{member.pk}/invite/')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertTrue(res.json()['login_pending'])
        token = re.search(r'token=(\S+)', mail.outbox[-1].body).group(1)

        anon = APIClient()
        info = anon.get('/api/team/join/', {'token': token}).json()
        self.assertEqual(info['email'], 'mia@example.com')
        self.assertEqual(anon.post('/api/team/join/', {'token': token, 'password': 'short'}, format='json').status_code, 400)
        res = anon.post('/api/team/join/', {'token': token, 'password': 'Velvet-Lantern-42'}, format='json')
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(res.json()['role'], 'staff')
        self.assertTrue(res.json()['onboarding_completed'])
        self.assertEqual(anon.get('/api/agency/workspace/').json()['active_role'], 'event_manager')
        # The link works once.
        self.assertEqual(APIClient().get('/api/team/join/', {'token': token}).status_code, 400)
        # Signing in with the new password works, and deactivation ends it.
        fresh = APIClient()
        self.assertEqual(fresh.post('/api/auth/login/', {'email': 'mia@example.com', 'password': 'Velvet-Lantern-42'}, format='json').status_code, 200)
        self.client.patch(f'/api/agency/team/{member.pk}/', {'is_active': False}, format='json')
        self.assertIn(fresh.get('/api/agency/workspace/').status_code, (401, 403))

    def test_invite_refuses_an_address_with_another_account(self):
        make_user('giulia@example.com', 'model')
        member = TeamMember.objects.create(agency=self.agency, name='Giulia', email='giulia@example.com')
        self.client.force_authenticate(self.agency)
        self.assertEqual(self.client.post(f'/api/agency/team/{member.pk}/invite/').status_code, 400)

    def test_only_owner_gives_sign_ins(self):
        admin = staff_for(self.agency, 'Al', AgencyRole.AGENCY_ADMINISTRATOR)
        member = TeamMember.objects.create(agency=self.agency, name='Mia', email='mia@example.com')
        self.client.force_authenticate(admin.user)
        self.assertEqual(self.client.post(f'/api/agency/team/{member.pk}/invite/').status_code, 403)

    def test_registration_cannot_create_staff_accounts(self):
        res = APIClient().post('/api/registration/account/', {'role': 'staff', 'email': 'x@example.com'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('role', res.json())


class TaskTests(TestCase):
    def setUp(self):
        self.agency = make_user('nord@example.com', 'agency')
        self.ada = staff_for(self.agency, 'Ada', AgencyRole.TEAM_MEMBER)
        self.ben = staff_for(self.agency, 'Ben', AgencyRole.TEAM_MEMBER)
        self.bo = staff_for(self.agency, 'Bo', AgencyRole.BOOKING_MANAGER)
        self.client = APIClient()

    def task(self, **fields):
        return TeamTask.objects.create(agency=self.agency, title=fields.pop('title', 'Task'), **fields)

    def ids(self, url):
        return {t['id'] for t in self.client.get(url).json()['results']}

    def test_team_member_sees_only_their_tasks(self):
        own = self.task(member=self.ada)
        by_role = self.task(assigned_role='team_member')
        shared = self.task(member=self.ben)
        shared.shared_with.add(self.ada)
        other = self.task(member=self.ben, title='Not for Ada')
        self.client.force_authenticate(self.ada.user)
        seen = self.ids('/api/agency/tasks/?scope=all')
        self.assertEqual(seen, {str(own.pk), str(by_role.pk), str(shared.pk)})
        self.assertEqual(self.client.get(f'/api/agency/tasks/{other.pk}/').status_code, 404)

    def test_progress_but_not_content(self):
        own = self.task(member=self.ada)
        self.client.force_authenticate(self.ada.user)
        res = self.client.patch(f'/api/agency/tasks/{own.pk}/', {'status': 'completed'}, format='json')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['progress'], 100)
        self.assertIsNotNone(res.json()['completed_at'])
        self.assertEqual(self.client.patch(f'/api/agency/tasks/{own.pk}/', {'title': 'x'}, format='json').status_code, 403)
        self.assertEqual(self.client.delete(f'/api/agency/tasks/{own.pk}/').status_code, 403)

    def test_team_member_creates_only_for_themselves(self):
        self.client.force_authenticate(self.ada.user)
        res = self.client.post('/api/agency/tasks/', {'title': 'Mine'}, format='json')
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()['member_id'], str(self.ada.pk))
        res = self.client.post('/api/agency/tasks/', {'title': 'For Ben', 'member_id': str(self.ben.pk)}, format='json')
        self.assertEqual(res.status_code, 403)

    def test_manager_assigns_and_assignee_sees_it(self):
        self.client.force_authenticate(self.bo.user)
        res = self.client.post('/api/agency/tasks/', {
            'title': 'Confirm Milano casting', 'member_id': str(self.ada.pk), 'priority': 'urgent',
            'due_date': str(date.today() - timedelta(days=1)), 'department': 'Bookings',
        }, format='json')
        self.assertEqual(res.status_code, 201, res.content)
        self.assertTrue(res.json()['is_overdue'])
        self.client.force_authenticate(self.ada.user)
        mine = self.client.get('/api/agency/tasks/?scope=mine&status=overdue').json()['results']
        self.assertEqual([t['title'] for t in mine], ['Confirm Milano casting'])
        # Ben can't see it.
        self.client.force_authenticate(self.ben.user)
        self.assertEqual(self.ids('/api/agency/tasks/?scope=all'), set())

    def test_owner_sees_everything_and_unassigned_is_theirs(self):
        self.task(member=self.ada)
        loose = self.task(title='Nobody in particular')
        self.client.force_authenticate(self.agency)
        self.assertEqual(len(self.ids('/api/agency/tasks/?scope=all')), 2)
        self.assertEqual(self.ids('/api/agency/tasks/?scope=mine'), {str(loose.pk)})

    def test_preview_as_team_member_shows_that_roles_tasks(self):
        role_task = self.task(assigned_role='team_member')
        self.task(assigned_role='financial_manager')
        self.client.force_login(self.agency)
        self.client.post('/api/agency/workspace/preview/', {'role': 'team_member'}, format='json')
        self.assertIn(str(role_task.pk), self.ids('/api/agency/tasks/?scope=all'))
        self.assertEqual(len(self.ids('/api/agency/tasks/?scope=all')), 1)


class DashboardTests(TestCase):
    def setUp(self):
        self.agency = make_user('nord@example.com', 'agency')
        self.client = APIClient()

    def cards(self, *ids):
        return self.client.get('/api/agency/dashboard/', {'cards': ','.join(ids)}).json()['cards']

    def test_team_member_cannot_load_financial_cards(self):
        member = staff_for(self.agency, 'Ada', AgencyRole.TEAM_MEMBER)
        self.client.force_authenticate(member.user)
        data = self.cards('financial_overview', 'my_tasks', 'nope')
        self.assertEqual(data['financial_overview'], {'error': 'forbidden'})
        self.assertEqual(data['nope'], {'error': 'unknown'})
        self.assertIn('todo', data['my_tasks'])

    def test_finance_figures_are_per_currency(self):
        today = timezone.localdate()
        Invoice.objects.create(agency=self.agency, number='1', counterparty='Brand', issue_date=today, due_date=today,
                               amount='1000.00', currency='EUR', status='paid', paid_on=today)
        Invoice.objects.create(agency=self.agency, number='2', counterparty='Brand', issue_date=today, due_date=today,
                               amount='500.00', currency='USD', status='paid', paid_on=today)
        Expense.objects.create(agency=self.agency, spent_on=today, description='Studio', amount='250.00', currency='EUR')
        self.client.force_authenticate(self.agency)
        month = {r['currency']: r for r in self.cards('financial_overview')['financial_overview']['this_month']}
        self.assertEqual(month['EUR'], {'currency': 'EUR', 'revenue': '1000.00', 'expenses': '250.00', 'profit': '750.00'})
        self.assertEqual(month['USD']['profit'], '500.00')

    def test_every_registered_card_builds_for_the_owner(self):
        from .cards import CARDS

        now = timezone.now()
        AgencyEvent.objects.create(agency=self.agency, title='Show', starts_at=now + timedelta(days=2),
                                   ends_at=now + timedelta(days=2, hours=3), staff_needed=2)
        self.client.force_authenticate(self.agency)
        ids, data = list(CARDS), {}
        for i in range(0, len(ids), 12):  # the endpoint answers at most 12 cards per call
            data |= self.cards(*ids[i:i + 12])
        self.assertEqual(set(data), set(CARDS))
        self.assertFalse([k for k, v in data.items() if 'error' in v])


class IsolationTests(TestCase):
    def test_staff_never_reach_another_agency(self):
        nord = make_user('nord@example.com', 'agency')
        sud = make_user('sud@example.com', 'agency')
        theirs = TeamTask.objects.create(agency=sud, title='Sud only')
        invoice = Invoice.objects.create(agency=sud, number='9', counterparty='X', issue_date=date.today(),
                                         due_date=date.today(), amount='1.00')
        boss = staff_for(nord, 'Fin', AgencyRole.FINANCIAL_MANAGER, granted_permissions=[perms.TASKS_VIEW_ALL])
        client = APIClient()
        client.force_authenticate(boss.user)
        self.assertEqual(client.get(f'/api/agency/tasks/{theirs.pk}/').status_code, 404)
        self.assertEqual(client.get(f'/api/agency/invoices/{invoice.pk}/').status_code, 404)
        self.assertEqual(client.get('/api/agency/invoices/').json()['count'], 0)
        other_member = TeamMember.objects.create(agency=sud, name='Someone')
        res = client.post('/api/agency/tasks/', {'title': 'x', 'member_id': str(other_member.pk)}, format='json')
        self.assertEqual(res.status_code, 400)


class ReviewRegressionTests(TestCase):
    """Found in review: each must stay fixed."""

    def setUp(self):
        self.agency = make_user('nord@example.com', 'agency')
        self.client = APIClient()

    def test_summary_hides_fees_without_finance(self):
        from .tests import book, represent

        model = make_user('giulia@example.com', 'model')
        represent(self.agency, model)
        book(self.agency, model, timedelta(hours=-1), timedelta(hours=2), fee_amount='1234.00')
        book(self.agency, model, timedelta(days=-3), timedelta(days=-2), fee_amount='999.00')
        admin = staff_for(self.agency, 'Al', AgencyRole.AGENCY_ADMINISTRATOR)
        self.client.force_authenticate(admin.user)
        data = self.client.get('/api/agency/summary/').json()
        rows = data['current'] + data['recent']
        self.assertEqual(len(rows), 2)
        self.assertTrue(all(r['fee_amount'] is None and r['payment_status'] == '' for r in rows))
        self.client.force_authenticate(self.agency)
        data = self.client.get('/api/agency/summary/').json()
        self.assertEqual(data['current'][0]['fee_amount'], '1234.00')

    def test_team_member_cannot_push_tasks_to_their_whole_role(self):
        ann = staff_for(self.agency, 'Ann', AgencyRole.TEAM_MEMBER)
        bob = staff_for(self.agency, 'Bob', AgencyRole.TEAM_MEMBER)
        self.client.force_authenticate(ann.user)
        res = self.client.post('/api/agency/tasks/', {'title': 'x', 'assigned_role': 'team_member'}, format='json')
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.json()['assigned_role'], '')
        self.client.force_authenticate(bob.user)
        self.assertEqual(self.client.get('/api/agency/tasks/?scope=all').json()['count'], 0)

    def test_shifts_only_for_people_without_more_access(self):
        admin = staff_for(self.agency, 'Al', AgencyRole.AGENCY_ADMINISTRATOR)
        boss = TeamMember.objects.create(agency=self.agency, name='Co', role=AgencyRole.COMPANY_OWNER)
        crew = TeamMember.objects.create(agency=self.agency, name='Cy', role=AgencyRole.TEAM_MEMBER)
        now = timezone.now()
        body = {'starts_at': (now + timedelta(hours=1)).isoformat(), 'ends_at': (now + timedelta(hours=3)).isoformat()}
        self.client.force_authenticate(admin.user)
        self.assertEqual(self.client.post('/api/agency/shifts/', {**body, 'member_id': str(boss.pk)}, format='json').status_code, 403)
        self.assertEqual(self.client.post('/api/agency/shifts/', {**body, 'member_id': str(crew.pk)}, format='json').status_code, 201)

