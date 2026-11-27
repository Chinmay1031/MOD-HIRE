from datetime import date, timedelta

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core.exceptions import ValidationError
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import Consent

from .models import MISSING_CONTENT_MARKER, LegalDocument, LegalDocumentVersion, VersionStatus

User = get_user_model()
TEXT = '## Article 1 — Subject\n\nApproved text.\n'


def approved(slug, version='1.0', body=TEXT, effective_at=None):
    v = LegalDocumentVersion.objects.create(document=LegalDocument.objects.get(slug=slug), version=version, body=body)
    v.approve(None, effective_at=effective_at)
    return v


class LegalCenterTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='m@example.com', password='Velvet-Lantern-42', role='model', date_of_birth=date(1995, 1, 1)
        )
        self.api = APIClient()
        self.api.force_authenticate(self.user)

    def test_nine_documents_seeded_as_unpublished_drafts(self):
        self.assertEqual(LegalDocument.objects.count(), 9)
        listing = APIClient().get('/api/legal/').data['documents']
        self.assertEqual(len(listing), 9)
        self.assertFalse(any(d['published'] for d in listing))
        for slug in ('terms', 'privacy', 'cookies', 'copyright', 'model-release', 'nsfw', 'contracts', 'payments', 'disputes'):
            self.assertEqual(APIClient().get(f'/api/legal/{slug}/').status_code, 404, slug)

    def test_placeholder_drafts_cannot_be_approved(self):
        draft = LegalDocumentVersion.objects.get(document__slug='terms')
        self.assertIn(MISSING_CONTENT_MARKER, draft.body)
        with self.assertRaises(ValidationError):
            draft.approve(None)

    def test_imported_privacy_draft_stays_private_and_blocks_approval_until_filled(self):
        draft = LegalDocumentVersion.objects.get(document__slug='privacy', version='0.1')
        self.assertIn('## 02 · Privacy notice on processing', draft.body)
        self.assertEqual(draft.status, VersionStatus.DRAFT)
        self.assertEqual(APIClient().get('/api/legal/privacy/').status_code, 404)
        with self.assertRaises(ValidationError) as caught:
            draft.approve(None)
        self.assertIn('[NAME AND DOMAIN]', str(caught.exception))

    def test_italian_rows_from_before_are_switched_to_english(self):
        import importlib

        from django.apps import apps

        migration = importlib.import_module('legal.migrations.0005_english_content')
        privacy = LegalDocumentVersion.objects.get(document__slug='privacy', version='0.1')
        LegalDocumentVersion.objects.filter(pk=privacy.pk).update(body='## 02 · Informativa sul trattamento\n\nTesto.')
        LegalDocumentVersion.objects.filter(document__slug='terms').update(body='## Contenuto mancante — da revisionare')
        LegalDocument.objects.filter(slug='nsfw').update(title='Regolamento su nudo e contenuti NSFW')
        migration.to_english(apps, None)
        self.assertIn('## 02 · Privacy notice on processing', LegalDocumentVersion.objects.get(pk=privacy.pk).body)
        self.assertIn(MISSING_CONTENT_MARKER, LegalDocumentVersion.objects.get(document__slug='terms').body)
        self.assertEqual(LegalDocument.objects.get(slug='nsfw').title, 'Nudity & NSFW Content Regulations')

    def test_publishing_with_blanks_needs_the_explicit_flag(self):
        from io import StringIO

        from django.core.management import CommandError, call_command

        with self.assertRaises(CommandError):
            call_command('approve_legal_version', 'privacy', '0.1', stdout=StringIO())
        self.assertEqual(APIClient().get('/api/legal/privacy/').status_code, 404)

        out = StringIO()
        call_command('approve_legal_version', 'privacy', '0.1', '--allow-unfilled', '--approved-by', 'm@example.com', stdout=out)
        self.assertIn('[PRIVACY EMAIL]', out.getvalue())
        data = APIClient().get('/api/legal/privacy/').data
        self.assertEqual((data['version'], data['preview']), ('0.1', False))
        self.assertIn('## 02 · Privacy notice on processing', data['body'])
        version = LegalDocumentVersion.objects.get(document__slug='privacy', version='0.1')
        self.assertEqual(version.approved_by, self.user)

        # The seed placeholder can never be published, flag or not.
        with self.assertRaises(CommandError):
            call_command('approve_legal_version', 'terms', '0.1', '--allow-unfilled', stdout=StringIO())

    def test_only_approved_effective_versions_are_public(self):
        approved('terms', '1.0', effective_at=timezone.now() - timedelta(days=1))
        approved('terms', '2.0', body=TEXT + 'Future.\n', effective_at=timezone.now() + timedelta(days=5))
        LegalDocumentVersion.objects.create(document=LegalDocument.objects.get(slug='terms'), version='3.0', body='Secret draft')
        data = APIClient().get('/api/legal/terms/').data
        self.assertEqual(data['version'], '1.0')
        self.assertNotIn('Secret', str(data))

    def test_drafts_preview_only_for_staff(self):
        url = '/api/legal/privacy/?preview=draft'
        self.assertEqual(APIClient().get(url).status_code, 404)
        self.assertEqual(self.api.get(url).status_code, 404)
        staff = User.objects.create_user(email='s@example.com', password='x-Velvet-42', role='client', is_staff=True)
        api = APIClient()
        api.force_authenticate(staff)
        res = api.get(url)
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data['preview'])
        self.assertEqual(res['Cache-Control'], 'private, no-store')

    def test_approved_text_is_immutable(self):
        version = approved('cookies')
        version.body = 'Changed'
        with self.assertRaises(ValidationError):
            version.save()
        version.refresh_from_db()
        version.status = VersionStatus.DRAFT
        with self.assertRaises(ValidationError):
            version.save()

    def test_approve_action_needs_permission(self):
        from django.contrib.admin.sites import site
        from django.test import RequestFactory

        admin = site._registry[LegalDocumentVersion]
        staff = User.objects.create_user(email='e@example.com', password='x-Velvet-42', role='client', is_staff=True)
        request = RequestFactory().get('/')
        request.user = staff
        self.assertFalse(admin.has_approve_permission(request))
        staff.user_permissions.add(Permission.objects.get(codename='approve_legaldocumentversion'))
        request.user = User.objects.get(pk=staff.pk)  # fresh permission cache
        self.assertTrue(admin.has_approve_permission(request))

    def test_consents_are_separate_and_versioned(self):
        approved('terms', '1.0')
        approved('model-release', '1.0')
        self.api.post('/api/legal/consents/', {'kind': 'terms', 'granted': True}, format='json')
        res = self.api.post('/api/legal/consents/', {'kind': 'image_authorization', 'granted': True}, format='json')
        consents = res.data['consents']
        self.assertEqual(consents['terms']['document_version'], 'terms@1.0')
        self.assertEqual(consents['image_authorization']['document_version'], 'model-release@1.0')
        self.assertNotIn('nsfw', consents)
        self.assertNotIn('marketing', consents)

        # Optional consents can be withdrawn; required ones can't be here.
        res = self.api.post('/api/legal/consents/', {'kind': 'image_authorization', 'granted': False}, format='json')
        self.assertFalse(res.data['consents']['image_authorization']['granted'])
        self.assertEqual(self.api.post('/api/legal/consents/', {'kind': 'terms', 'granted': False}, format='json').status_code, 400)
        self.assertEqual(self.api.post('/api/legal/consents/', {'kind': 'other', 'granted': True}, format='json').status_code, 400)
        self.assertEqual(Consent.objects.filter(user=self.user, kind='image_authorization').count(), 2)  # history kept

    def test_new_terms_version_needs_re_acceptance(self):
        approved('terms', '1.0', effective_at=timezone.now() - timedelta(days=2))
        approved('privacy', '1.0', effective_at=timezone.now() - timedelta(days=2))
        for kind in ('terms', 'privacy'):
            self.api.post('/api/legal/consents/', {'kind': kind, 'granted': True}, format='json')
        self.assertEqual(self.api.get('/api/legal/consents/').data['pending'], [])
        approved('terms', '1.1', body=TEXT + 'New clause.\n')
        pending = self.api.get('/api/legal/consents/').data['pending']
        self.assertEqual(pending, [{'kind': 'terms', 'document': 'terms', 'version': '1.1'}])

    def test_consents_need_sign_in(self):
        self.assertEqual(APIClient().get('/api/legal/consents/').status_code, 403)
