"""Forgot password: same flow for every role, no account enumeration, one-time links."""
import re
from datetime import datetime, timedelta
from unittest import mock

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

User = get_user_model()
OLD = 'Velvet-Lantern-42'
NEW = 'Copper-Harbor-77'


def make(email, role, **fields):
    return User.objects.create_user(
        email=email, password=OLD, role=role, first_name='Ada', onboarding_completed_at=timezone.now(), **fields
    )


class PasswordResetTests(TestCase):
    def setUp(self):
        cache.clear()  # rate limits are counted in the cache
        self.api = APIClient()

    def ask(self, email):
        return self.api.post('/api/auth/password-reset/', {'email': email}, format='json')

    def link(self):
        uid, token = re.search(r'uid=([^&\s]+)&token=(\S+)', mail.outbox[-1].body).groups()
        return uid, token

    def confirm(self, uid, token, password=None):
        body = {'uid': uid, 'token': token}
        if password is not None:
            body['password'] = password
        return self.api.post('/api/auth/password-reset/confirm/', body, format='json')

    def login(self, email, password):
        return APIClient().post('/api/auth/login/', {'email': email, 'password': password}, format='json').status_code

    def test_every_role_can_reset(self):
        for role in ('model', 'photographer', 'videomaker', 'agency', 'client', 'staff'):
            cache.clear()
            email = f'{role}@example.com'
            make(email, role)
            self.assertEqual(self.ask(email.upper()).status_code, 200)
            uid, token = self.link()
            self.assertEqual(self.confirm(uid, token).json()['email'], email)
            self.assertEqual(self.confirm(uid, token, NEW).status_code, 200, role)
            self.assertEqual(self.login(email, NEW), 200, role)
            self.assertEqual(self.login(email, OLD), 400, role)

    def test_same_answer_for_unknown_address(self):
        make('known@example.com', 'client')
        known, unknown = self.ask('known@example.com'), self.ask('nobody@example.com')
        self.assertEqual((known.status_code, known.json()), (unknown.status_code, unknown.json()))
        self.assertEqual(len(mail.outbox), 1)

    def test_link_works_once_and_rejects_tampering(self):
        make('ada@example.com', 'model')
        self.ask('ada@example.com')
        uid, token = self.link()
        self.assertEqual(self.confirm(uid, token + 'x', NEW).status_code, 400)
        self.assertEqual(self.confirm('garbage', token, NEW).status_code, 400)
        self.assertEqual(self.confirm(uid, token, NEW).status_code, 200)
        self.assertEqual(self.confirm(uid, token, 'Another-Pass-99').status_code, 400)

    def test_weak_password_refused(self):
        make('ada@example.com', 'model')
        self.ask('ada@example.com')
        uid, token = self.link()
        res = self.confirm(uid, token, '12345')
        self.assertEqual(res.status_code, 400)
        self.assertIn('password', res.json())

    def test_no_link_for_inactive_or_unaccepted_invites(self):
        make('off@example.com', 'client', is_active=False)
        User.objects.create_user(email='invited@example.com', password=None, role='staff')
        self.ask('off@example.com')
        self.ask('invited@example.com')
        self.assertEqual(mail.outbox, [])

    def test_reset_ends_existing_sessions(self):
        user = make('ada@example.com', 'agency')
        signed_in = APIClient()
        signed_in.post('/api/auth/login/', {'email': 'ada@example.com', 'password': OLD}, format='json')
        self.assertEqual(signed_in.get('/api/auth/me/').status_code, 200)
        self.ask('ada@example.com')
        self.confirm(*self.link(), NEW)
        self.assertIn(signed_in.get('/api/auth/me/').status_code, (401, 403))
        user.refresh_from_db()
        self.assertTrue(user.check_password(NEW))

    def test_expired_link(self):
        make('ada@example.com', 'model')
        self.ask('ada@example.com')
        later = datetime.now() + timedelta(seconds=settings.PASSWORD_RESET_TIMEOUT + 60)
        with mock.patch.object(default_token_generator, '_now', return_value=later):
            self.assertEqual(self.confirm(*self.link(), NEW).status_code, 400)
        self.assertEqual(settings.PASSWORD_RESET_TIMEOUT, 3600)  # one hour by default

    def test_requests_are_rate_limited(self):
        make('ada@example.com', 'model')
        codes = [self.ask('ada@example.com').status_code for _ in range(11)]
        self.assertEqual(codes[-1], 429)

