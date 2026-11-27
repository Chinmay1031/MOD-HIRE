import re
from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from accounts import sms
from accounts.models import PhoneVerificationCode
from accounts.phone import normalize_phone

User = get_user_model()
PASSWORD = 'Velvet-Lantern-42'


def code_from_last_sms():
    return re.search(r'\b(\d{6})\b', sms.outbox[-1][1]).group(1)


def code_from_last_email():
    return re.search(r'\b(\d{6})\b', mail.outbox[-1].body).group(1)


def model_payload(**overrides):
    data = {
        'role': 'model',
        'first_name': 'Giulia',
        'last_name': 'Rossi',
        'email': 'giulia@example.com',
        'password': PASSWORD,
        'date_of_birth': date(1998, 4, 12).isoformat(),
        'phone': '+39 333 123 4567',
        'accept_terms': True,
        'accept_privacy': True,
    }
    data.update(overrides)
    return data


class NormalizePhoneTests(TestCase):
    def test_accepts_international_formats(self):
        self.assertEqual(normalize_phone('+39 333 123-4567'), '+393331234567')
        self.assertEqual(normalize_phone('0039 (333) 1234567'), '+393331234567')

    def test_rejects_numbers_without_country_code(self):
        for raw in ['333 123 4567', '+0 123 4567', '+39 12', 'abc', '']:
            self.assertIsNone(normalize_phone(raw), raw)


@override_settings(SMS_BACKEND='accounts.sms.LocmemBackend')
class PhoneVerificationTests(TestCase):
    def setUp(self):
        cache.clear()
        sms.outbox.clear()
        self.client = APIClient()

    def register(self, channel='sms', **overrides):
        """Creates a model account and requests a code, as the verify step does."""
        res = self.client.post('/api/registration/account/', model_payload(**overrides), format='json')
        if res.status_code == 201 and channel:
            sent = self.client.post('/api/auth/phone/send-code/', {'channel': channel}, format='json')
            assert sent.status_code == 200, sent.data
        return res

    def test_photographers_videomakers_and_agencies_verify_like_models(self):
        extra = {'agency': {'agency_name': 'Studio Nord', 'representative_role': 'Booker', 'date_of_birth': None}}
        for n, role in enumerate(['photographer', 'videomaker', 'agency']):
            client = APIClient()
            payload = model_payload(role=role, email=f'{role}@example.com', phone=f'+39 333 000 000{n}', **extra.get(role, {}))
            self.assertEqual(
                client.post('/api/registration/account/', {**payload, 'phone': ''}, format='json').status_code, 400
            )
            res = client.post('/api/registration/account/', payload, format='json')
            self.assertEqual(res.status_code, 201, res.data)
            self.assertTrue(res.data['user']['phone_verification_required'])
            self.assertEqual(len(mail.outbox), 0)  # no verification link any more
            blocked = client.patch('/api/registration/step/', {'step': 'details', 'profile': {'city': 'Roma'}}, format='json')
            self.assertEqual(blocked.status_code, 403)
            self.assertEqual(client.post('/api/auth/phone/send-code/', {'channel': 'sms'}, format='json').status_code, 200)
            verified = client.post('/api/auth/phone/verify/', {'code': code_from_last_sms()}, format='json')
            self.assertEqual(verified.status_code, 200, verified.data)
            user = User.objects.get(email=f'{role}@example.com')
            self.assertTrue(user.phone_verified)
            profile = getattr(user, f'{role}profile')
            # Creatives show the verified mobile; an agency's profile phone is its business line.
            self.assertEqual(profile.phone, '' if role == 'agency' else user.phone)

    def test_model_must_give_a_valid_mobile_number(self):
        self.assertEqual(self.register(phone='').status_code, 400)
        res = self.register(phone='333 123 4567')
        self.assertEqual(res.status_code, 400)
        self.assertIn('country code', str(res.data['phone']))

    def test_nothing_is_sent_until_the_model_chooses_a_channel(self):
        self.register(channel=None)
        self.assertEqual(len(sms.outbox), 0)
        self.assertEqual(len(mail.outbox), 0)

    def test_code_is_sent_stored_hashed_and_normalised(self):
        self.register()
        self.assertEqual(len(sms.outbox), 1)
        to, body = sms.outbox[0]
        self.assertEqual(to, '+393331234567')
        code = code_from_last_sms()
        stored = PhoneVerificationCode.objects.get()
        self.assertNotIn(code, stored.code_hash)
        self.assertEqual(User.objects.get().phone, '+393331234567')

    def test_later_steps_are_blocked_until_verified(self):
        self.register()
        res = self.client.patch('/api/registration/step/', {'step': 'details', 'profile': {'city': 'Roma'}}, format='json')
        self.assertEqual(res.status_code, 403)
        # Resuming still works, so the app can show the verify step.
        self.assertEqual(self.client.get('/api/registration/me/').status_code, 200)

    def test_correct_code_verifies_and_signs_out(self):
        self.register()
        res = self.client.post('/api/auth/phone/verify/', {'code': code_from_last_sms()}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(User.objects.get().phone_verified)
        # The user continues on the login page.
        self.assertEqual(self.client.get('/api/auth/me/').status_code, 403)

    def test_wrong_codes_are_limited(self):
        self.register()
        right = code_from_last_sms()
        wrong = '000000' if right != '000000' else '111111'
        for left in [4, 3, 2, 1]:
            res = self.client.post('/api/auth/phone/verify/', {'code': wrong}, format='json')
            self.assertIn(f'{left} attempt', str(res.data['code']))
        self.client.post('/api/auth/phone/verify/', {'code': wrong}, format='json')
        # Locked: even the right code no longer works.
        res = self.client.post('/api/auth/phone/verify/', {'code': right}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertFalse(User.objects.get().phone_verified)

    def test_expired_code_is_rejected(self):
        self.register()
        PhoneVerificationCode.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
        res = self.client.post('/api/auth/phone/verify/', {'code': code_from_last_sms()}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertIn('expired', str(res.data['code']))

    def test_resend_waits_for_cooldown_and_replaces_the_old_code(self):
        self.register()
        old = code_from_last_sms()
        self.assertEqual(self.client.post('/api/auth/phone/send-code/').status_code, 429)
        PhoneVerificationCode.objects.update(created_at=timezone.now() - timedelta(minutes=2))
        res = self.client.post('/api/auth/phone/send-code/')
        self.assertEqual(res.status_code, 200, res.data)
        new = code_from_last_sms()
        if new != old:
            bad = self.client.post('/api/auth/phone/verify/', {'code': old}, format='json')
            self.assertEqual(bad.status_code, 400)
        self.assertEqual(self.client.post('/api/auth/phone/verify/', {'code': new}, format='json').status_code, 200)

    def test_the_same_number_can_be_used_on_several_accounts(self):
        # e.g. one person with a model and a photographer account.
        self.register()
        self.client.post('/api/auth/phone/verify/', {'code': code_from_last_sms()}, format='json')
        other = APIClient()
        res = other.post('/api/registration/account/', model_payload(email='other@example.com'), format='json')
        self.assertEqual(res.status_code, 201, res.data)
        self.assertEqual(other.post('/api/auth/phone/send-code/', {'channel': 'sms'}, format='json').status_code, 200)
        res = other.post('/api/auth/phone/verify/', {'code': code_from_last_sms()}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(User.objects.filter(phone='+393331234567', phone_verified_at__isnull=False).count(), 2)

    def test_number_can_be_corrected_before_verifying(self):
        self.register()
        old_code = code_from_last_sms()
        res = self.client.post('/api/auth/phone/send-code/', {'phone': '+39 333 999 0000'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(sms.outbox[-1][0], '+393339990000')
        user = User.objects.get()
        self.assertEqual(user.phone, '+393339990000')
        self.assertEqual(user.modelprofile.phone, '+393339990000')
        # The code sent to the old number no longer works.
        if old_code != code_from_last_sms():
            self.assertEqual(
                self.client.post('/api/auth/phone/verify/', {'code': old_code}, format='json').status_code, 400
            )
        self.assertEqual(
            self.client.post('/api/auth/phone/verify/', {'code': code_from_last_sms()}, format='json').status_code,
            200,
        )

    def test_invalid_replacement_number_is_rejected(self):
        self.register()
        res = self.client.post('/api/auth/phone/send-code/', {'phone': '333'}, format='json')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(User.objects.get().phone, '+393331234567')

    def test_email_code_verifies_the_email_and_unlocks_later_steps(self):
        self.register(channel='email')
        self.assertEqual(len(sms.outbox), 0)
        self.assertEqual(mail.outbox[-1].to, ['giulia@example.com'])
        res = self.client.post('/api/auth/phone/verify/', {'code': code_from_last_email()}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['channel'], 'email')
        user = User.objects.get()
        self.assertTrue(user.email_verified)
        self.assertFalse(user.phone_verified)
        self.client.post('/api/auth/login/', {'email': 'giulia@example.com', 'password': PASSWORD}, format='json')
        res = self.client.patch('/api/registration/step/', {'step': 'details', 'profile': {'city': 'Roma'}}, format='json')
        self.assertNotEqual(res.status_code, 403)

    def test_switching_channel_sends_without_waiting_and_replaces_the_old_code(self):
        self.register()
        sms_code = code_from_last_sms()
        res = self.client.post('/api/auth/phone/send-code/', {'channel': 'email'}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['sent_to'], 'giulia@example.com')
        if sms_code != code_from_last_email():
            bad = self.client.post('/api/auth/phone/verify/', {'code': sms_code}, format='json')
            self.assertEqual(bad.status_code, 400)
        # Same channel again still waits for the cooldown.
        self.assertEqual(self.client.post('/api/auth/phone/send-code/', {'channel': 'email'}, format='json').status_code, 429)

    def test_unknown_channel_is_rejected(self):
        self.register(channel=None)
        res = self.client.post('/api/auth/phone/send-code/', {'channel': 'fax'}, format='json')
        self.assertEqual(res.status_code, 400)

    def test_clients_do_not_use_phone_codes(self):
        self.client.post(
            '/api/registration/account/',
            model_payload(role='client', client_type='private', phone='', date_of_birth=None),
            format='json',
        )
        self.assertEqual(len(sms.outbox), 0)
        self.assertEqual(self.client.post('/api/auth/phone/send-code/').status_code, 403)


@override_settings(SMS_BACKEND='accounts.sms.LocmemBackend')
class LoginTests(TestCase):
    def setUp(self):
        cache.clear()
        sms.outbox.clear()
        User.objects.create_user(email='giulia@example.com', password=PASSWORD, role='model', first_name='Giulia')
        self.client = APIClient()

    def test_login_with_email_in_any_case(self):
        res = self.client.post('/api/auth/login/', {'email': 'Giulia@Example.com', 'password': PASSWORD}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['email'], 'giulia@example.com')
        self.assertEqual(self.client.get('/api/auth/me/').data['first_name'], 'Giulia')

    def test_wrong_password_and_unknown_email_get_the_same_message(self):
        wrong = self.client.post('/api/auth/login/', {'email': 'giulia@example.com', 'password': 'nope'}, format='json')
        unknown = self.client.post('/api/auth/login/', {'email': 'x@example.com', 'password': 'nope'}, format='json')
        self.assertEqual(wrong.status_code, 400)
        self.assertEqual(wrong.data, unknown.data)

    def test_logout_ends_the_session(self):
        self.client.post('/api/auth/login/', {'email': 'giulia@example.com', 'password': PASSWORD}, format='json')
        self.client.post('/api/auth/logout/')
        self.assertEqual(self.client.get('/api/auth/me/').status_code, 403)

    def test_me_never_returns_the_full_phone_number(self):
        user = User.objects.get()
        user.phone = '+393331234567'
        user.save()
        self.client.post('/api/auth/login/', {'email': 'giulia@example.com', 'password': PASSWORD}, format='json')
        self.assertNotIn('3331234567', str(self.client.get('/api/auth/me/').data))
