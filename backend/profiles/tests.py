import itertools
import re
import shutil
import tempfile
from datetime import date
from io import BytesIO
from pathlib import Path
from unittest import mock

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.test import APIClient

from accounts import sms
from accounts.models import Consent
from accounts.verification import make_token
from profiles.models import AgencyInvitation, AgencyProfile, MediaItem

User = get_user_model()
TEMP_MEDIA = tempfile.mkdtemp()

PASSWORD = 'Velvet-Lantern-42'
CODE_RE = re.compile(r'\b(\d{6})\b')


def last_sms_code():
    return CODE_RE.search(sms.outbox[-1][1]).group(1)


def years_ago(years, days=0):
    today = date.today()
    try:
        d = today.replace(year=today.year - years)
    except ValueError:  # 29 February
        d = today.replace(year=today.year - years, day=28)
    return date.fromordinal(d.toordinal() + days).isoformat()


_phone_numbers = (f'+3933312{n:05d}' for n in itertools.count())


def account_payload(**overrides):
    data = {
        'role': 'model',
        'first_name': 'Giulia',
        'last_name': 'Rossi',
        'email': 'giulia@example.com',
        'password': PASSWORD,
        'date_of_birth': years_ago(25),
        # Unique per call: a number can be verified on only one account.
        'phone': next(_phone_numbers),
        'accept_terms': True,
        'accept_privacy': True,
        'marketing_opt_in': False,
    }
    data.update(overrides)
    return data


def image_file(size=(800, 1000), fmt='JPEG', name='photo.jpg', exif=False):
    buf = BytesIO()
    img = Image.new('RGB', size, (180, 150, 120))
    kwargs = {}
    if exif:
        ex = Image.Exif()
        ex[0x010F] = 'CameraMaker'
        kwargs['exif'] = ex
    img.save(buf, fmt, **kwargs)
    return SimpleUploadedFile(name, buf.getvalue(), content_type='image/jpeg')


@override_settings(MEDIA_ROOT=TEMP_MEDIA, SMS_BACKEND='accounts.sms.LocmemBackend')
class RegistrationApiTests(TestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TEMP_MEDIA, ignore_errors=True)

    def setUp(self):
        # Rate-limit counters live in the cache; start every test from zero.
        cache.clear()
        sms.outbox.clear()
        self.client = APIClient()

    def register(self, verify_phone=True, **overrides):
        """Creates an account. Roles that verify by code (all but clients) also
        verify their phone and sign back in, as the app does, so later steps can
        be saved."""
        payload = account_payload(**overrides)
        res = self.client.post('/api/registration/account/', payload, format='json')
        if res.status_code == 201 and payload['role'] != 'client' and verify_phone:
            sent = self.client.post('/api/auth/phone/send-code/', {'channel': 'sms'}, format='json')
            assert sent.status_code == 200, sent.data
            verified = self.client.post('/api/auth/phone/verify/', {'code': last_sms_code()}, format='json')
            assert verified.status_code == 200, verified.data
            signed_in = self.client.post(
                '/api/auth/login/', {'email': payload['email'], 'password': PASSWORD}, format='json'
            )
            assert signed_in.status_code == 200, signed_in.data
        return res

    # ----- account creation -----

    def test_model_account_is_created_signed_in_and_unverified(self):
        res = self.register(verify_phone=False)
        self.assertEqual(res.status_code, 201, res.data)
        user = User.objects.get(email='giulia@example.com')
        self.assertEqual(user.role, 'model')
        self.assertFalse(user.phone_verified)
        self.assertFalse(res.data['user']['phone_verified'])
        self.assertFalse(res.data['user']['contact_verified'])
        # Models choose SMS or email on the verify step: nothing is sent yet,
        # and they get no verification link.
        self.assertEqual(len(sms.outbox), 0)
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(
            sorted(Consent.objects.filter(user=user).values_list('kind', 'granted')),
            [('marketing', False), ('privacy', True), ('terms', True)],
        )
        self.assertEqual(self.client.get('/api/registration/me/').status_code, 200)

    def test_password_is_never_returned(self):
        res = self.register()
        self.assertNotIn(PASSWORD, str(res.data))

    def test_under_18_is_rejected_on_the_server(self):
        res = self.register(date_of_birth=years_ago(18, days=1))
        self.assertEqual(res.status_code, 400)
        self.assertIn('date_of_birth', res.data)
        self.assertFalse(User.objects.exists())

    def test_exactly_18_today_is_accepted(self):
        self.assertEqual(self.register(date_of_birth=years_ago(18)).status_code, 201)

    def test_birth_date_required_for_creatives(self):
        for role in ['model', 'photographer', 'videomaker']:
            res = self.register(role=role, date_of_birth=None, email=f'{role}@example.com')
            self.assertEqual(res.status_code, 400, role)

    def test_duplicate_email_is_rejected_case_insensitively(self):
        self.register()
        self.client.post('/api/auth/logout/')
        res = self.register(email='GIULIA@Example.com')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(User.objects.count(), 1)

    def test_weak_password_and_missing_consent_are_rejected(self):
        res = self.register(password='12345678', accept_terms=False, accept_privacy=False)
        self.assertEqual(res.status_code, 400)
        self.assertIn('password', res.data)
        self.assertIn('accept_terms', res.data)
        self.assertIn('accept_privacy', res.data)

    def test_cannot_register_again_while_signed_in(self):
        self.register()
        res = self.register(email='second@example.com')
        self.assertEqual(res.status_code, 409)

    def test_agency_needs_agency_name_and_representative_role(self):
        res = self.register(role='agency', date_of_birth=None)
        self.assertEqual(res.status_code, 400)
        self.assertIn('agency_name', res.data)
        res = self.register(
            role='agency', date_of_birth=None, agency_name='Studio Nord', representative_role='Booker'
        )
        self.assertEqual(res.status_code, 201, res.data)
        profile = AgencyProfile.objects.get(user__email='giulia@example.com')
        self.assertEqual(profile.verification_status, 'pending')
        self.assertIsNone(profile.user.date_of_birth)

    def test_company_client_needs_company_name(self):
        res = self.register(role='client', client_type='company', date_of_birth=None)
        self.assertEqual(res.status_code, 400)
        self.assertIn('company_name', res.data)

    def test_role_cannot_be_invented(self):
        res = self.register(role='admin')
        self.assertEqual(res.status_code, 400)

    # ----- steps -----

    def test_saving_steps_and_resuming(self):
        self.register()
        res = self.client.patch(
            '/api/registration/step/',
            {
                'step': 'details',
                'profile': {'country': 'IT', 'city': 'Milano', 'languages': ['Italiano', 'English', 'english']},
            },
            format='json',
        )
        self.assertEqual(res.status_code, 200, res.data)
        state = self.client.get('/api/registration/me/').data
        self.assertEqual(state['user']['onboarding_step'], 'details')
        self.assertEqual(state['profile']['languages'], ['Italiano', 'English'])

    def test_photographer_studio_is_a_multi_select(self):
        self.register(role='photographer', email='photo@example.com')
        res = self.client.patch(
            '/api/registration/step/',
            {'step': 'professional', 'profile': {'studio_availability': ['own-studio', 'outside-locations', 'own-studio']}},
            format='json',
        )
        self.assertEqual(res.status_code, 200, res.data)
        state = self.client.get('/api/registration/me/').data
        self.assertEqual(state['profile']['studio_availability'], ['own-studio', 'outside-locations'])
        res = self.client.patch(
            '/api/registration/step/',
            {'step': 'professional', 'profile': {'studio_availability': ['location-only']}},
            format='json',
        )
        self.assertEqual(res.status_code, 400)  # the old option no longer exists

    def test_invalid_country_and_measurement_ranges_are_rejected(self):
        self.register()
        res = self.client.patch(
            '/api/registration/step/',
            {'step': 'measurements', 'profile': {'country': 'XX'}, 'measurements': {'height_cm': '400'}},
            format='json',
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn('country', res.data['profile'])
        self.assertIn('height_cm', res.data['measurements'])

    def test_other_roles_cannot_send_measurements(self):
        self.register(role='photographer')
        res = self.client.patch(
            '/api/registration/step/', {'step': 'professional', 'measurements': {'height_cm': '180'}}, format='json'
        )
        self.assertEqual(res.status_code, 400)

    def test_specializations_must_belong_to_the_role(self):
        self.register()
        res = self.client.patch(
            '/api/registration/step/',
            {'step': 'professional', 'profile': {'specializations': ['music-videos']}},
            format='json',
        )
        self.assertEqual(res.status_code, 400)

    def test_agency_cannot_verify_itself(self):
        self.register(role='agency', date_of_birth=None, agency_name='A', representative_role='Owner')
        self.client.patch(
            '/api/registration/step/', {'step': 'details', 'profile': {'verification_status': 'verified'}},
            format='json',
        )
        self.assertEqual(AgencyProfile.objects.get().verification_status, 'pending')

    def test_agency_boards_are_a_multi_select(self):
        self.register(role='agency', date_of_birth=None, agency_name='A', representative_role='Owner')
        res = self.client.patch(
            '/api/registration/step/',
            {'step': 'details', 'profile': {'boards': ['curve', 'tattoo-piercing', 'curve']}},
            format='json',
        )
        self.assertEqual(res.status_code, 200, res.data)
        state = self.client.get('/api/registration/me/').data
        self.assertEqual(state['profile']['boards'], ['curve', 'tattoo-piercing'])
        res = self.client.patch(
            '/api/registration/step/', {'step': 'details', 'profile': {'boards': ['plus-size']}}, format='json'
        )
        self.assertEqual(res.status_code, 400)

    def test_agency_business_categories_are_a_multi_select(self):
        self.register(role='agency', date_of_birth=None, agency_name='A', representative_role='Owner')
        res = self.client.patch(
            '/api/registration/step/',
            {'step': 'details', 'profile': {'business_categories': ['runway', 'hostess', 'runway']}},
            format='json',
        )
        self.assertEqual(res.status_code, 200, res.data)
        state = self.client.get('/api/registration/me/').data
        self.assertEqual(state['profile']['business_categories'], ['runway', 'hostess'])
        # The client list's values aren't agency categories.
        res = self.client.patch(
            '/api/registration/step/',
            {'step': 'details', 'profile': {'business_categories': ['fashion-brand']}},
            format='json',
        )
        self.assertEqual(res.status_code, 400)

    def test_complete_reports_missing_fields_then_succeeds_once(self):
        self.register()
        res = self.client.post('/api/registration/complete/')
        self.assertEqual(res.status_code, 400)
        self.assertEqual(set(res.data['missing']), {'country', 'city', 'specializations'})
        self.client.patch(
            '/api/registration/step/',
            {'step': 'professional', 'profile': {'country': 'IT', 'city': 'Roma', 'specializations': ['fashion']}},
            format='json',
        )
        first = self.client.post('/api/registration/complete/')
        second = self.client.post('/api/registration/complete/')
        self.assertEqual(first.status_code, 200, first.data)
        self.assertEqual(second.status_code, 200)
        self.assertTrue(second.data['user']['onboarding_completed'])
        self.assertFalse(second.data['user']['email_verified'])

    def test_steps_require_sign_in(self):
        res = self.client.patch('/api/registration/step/', {'step': 'details'}, format='json')
        self.assertIn(res.status_code, (401, 403))

    # ----- media -----

    def test_upload_strips_metadata_and_replaces_single_images(self):
        self.register()
        res = self.client.post('/api/registration/media/', {'kind': 'headshot', 'image': image_file(exif=True)})
        self.assertEqual(res.status_code, 201, res.data)
        stored = MediaItem.objects.get()
        with Image.open(stored.image.path) as img:
            self.assertEqual(len(img.getexif()), 0)
        self.client.post('/api/registration/media/', {'kind': 'headshot', 'image': image_file()})
        self.assertEqual(MediaItem.objects.filter(kind='headshot').count(), 1)

    def test_failed_insert_leaves_no_orphan_file(self):
        self.register()
        before = set(Path(TEMP_MEDIA).rglob('*.jpg'))
        with mock.patch.object(MediaItem, 'save', side_effect=RuntimeError('db down')):
            with self.assertRaises(RuntimeError):
                self.client.post('/api/registration/media/', {'kind': 'portfolio', 'image': image_file()})
        self.assertEqual(set(Path(TEMP_MEDIA).rglob('*.jpg')), before)

    def test_upload_rejects_non_images_small_images_and_wrong_kinds(self):
        self.register()
        fake = SimpleUploadedFile('x.jpg', b'not an image', content_type='image/jpeg')
        self.assertEqual(self.client.post('/api/registration/media/', {'kind': 'portfolio', 'image': fake}).status_code, 400)
        small = image_file(size=(200, 200))
        self.assertEqual(self.client.post('/api/registration/media/', {'kind': 'portfolio', 'image': small}).status_code, 400)
        self.assertEqual(self.client.post('/api/registration/media/', {'kind': 'logo', 'image': image_file()}).status_code, 400)

    def test_reorder_and_delete_portfolio(self):
        self.register()
        ids = [
            self.client.post('/api/registration/media/', {'kind': 'portfolio', 'image': image_file()}).data['id']
            for _ in range(3)
        ]
        res = self.client.post(
            '/api/registration/media/order/', {'kind': 'portfolio', 'ids': list(reversed(ids))}, format='json'
        )
        self.assertEqual([m['id'] for m in res.data], list(reversed(ids)))
        self.assertEqual(self.client.delete(f'/api/registration/media/{ids[0]}/').status_code, 204)

    def test_cannot_touch_someone_elses_media(self):
        self.register()
        item_id = self.client.post('/api/registration/media/', {'kind': 'portfolio', 'image': image_file()}).data['id']
        self.client.post('/api/auth/logout/')
        self.register(email='other@example.com')
        self.assertEqual(self.client.delete(f'/api/registration/media/{item_id}/').status_code, 404)

    # ----- videos -----

    def test_video_links_only_from_allowed_hosts(self):
        self.register(role='videomaker')
        ok = self.client.post('/api/registration/videos/', {'url': 'https://vimeo.com/123456'}, format='json')
        self.assertEqual(ok.status_code, 201, ok.data)
        self.assertEqual(ok.data['platform'], 'vimeo')
        for bad in ['http://vimeo.com/1', 'https://evil.example.com/v', 'javascript:alert(1)']:
            res = self.client.post('/api/registration/videos/', {'url': bad}, format='json')
            self.assertEqual(res.status_code, 400, bad)

    # ----- verification -----

    def test_email_verification_token(self):
        # Email verification links are still used by clients.
        self.register(role='client', client_type='private', date_of_birth=None)
        self.assertEqual(len(mail.outbox), 1)
        user = User.objects.get()
        res = APIClient().post('/api/auth/verify-email/', {'token': make_token(user)}, format='json')
        self.assertEqual(res.status_code, 200)
        user.refresh_from_db()
        self.assertTrue(user.email_verified)
        bad = APIClient().post('/api/auth/verify-email/', {'token': 'tampered'}, format='json')
        self.assertEqual(bad.status_code, 400)

    # ----- agency invitations -----

    def test_invitation_stays_pending_until_the_invitee_accepts(self):
        self.register(role='agency', date_of_birth=None, agency_name='Studio Nord', representative_role='Booker',
                      email='agency@example.com')
        res = self.client.post(
            '/api/agency/invitations/', {'email': 'giulia@example.com', 'invited_role': 'model'}, format='json'
        )
        self.assertEqual(res.status_code, 201, res.data)
        invitation_id = res.data['id']
        self.client.post('/api/auth/logout/')

        self.register()
        model = User.objects.get(email='giulia@example.com')
        self.assertEqual(AgencyInvitation.objects.get().status, 'pending')
        # Unverified email cannot accept.
        res = self.client.post(f'/api/invitations/{invitation_id}/respond/', {'accept': True}, format='json')
        self.assertEqual(res.status_code, 403)
        APIClient().post('/api/auth/verify-email/', {'token': make_token(model)}, format='json')
        res = self.client.post(f'/api/invitations/{invitation_id}/respond/', {'accept': True}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(AgencyInvitation.objects.get().status, 'accepted')

    def test_non_agency_cannot_invite(self):
        self.register()
        res = self.client.post(
            '/api/agency/invitations/', {'email': 'x@example.com', 'invited_role': 'model'}, format='json'
        )
        self.assertEqual(res.status_code, 403)

    def test_options_are_public_and_seeded(self):
        res = APIClient().get('/api/registration/options/')
        self.assertEqual(res.status_code, 200)
        self.assertIn('fashion', [o['value'] for o in res.data['specializations']['model']])
        self.assertEqual(len(res.data['country_codes']), 249)
