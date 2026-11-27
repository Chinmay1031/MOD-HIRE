import re
import shutil
import subprocess
import tempfile
import unittest
from datetime import date
from io import BytesIO, StringIO

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from profiles.models import (
    AgencyInvitation,
    AgencyProfile,
    MediaItem,
    ModelMeasurements,
    ModelProfile,
    PhotographerProfile,
    Specialization,
    VideomakerProfile,
)

User = get_user_model()
PASSWORD = 'Velvet-Lantern-42'
TEMP_MEDIA = tempfile.mkdtemp()


def image_file(size=(800, 1000), name='photo.jpg'):
    buf = BytesIO()
    Image.new('RGB', size, (180, 150, 120)).save(buf, 'JPEG')
    return SimpleUploadedFile(name, buf.getvalue(), content_type='image/jpeg')


def make_model(email='giulia@example.com', **user_fields):
    fields = {
        'role': 'model', 'first_name': 'Giulia', 'last_name': 'Rossi', 'date_of_birth': date(1998, 4, 12),
        'phone': '+393331234567', 'phone_verified_at': timezone.now(), 'onboarding_completed_at': timezone.now(),
        **user_fields,
    }
    user = User.objects.create_user(email=email, password=PASSWORD, **fields)
    profile = ModelProfile.objects.create(user=user, country='IT', city='Milano', phone=user.phone)
    profile.specializations.add(Specialization.objects.get(role='model', slug='editorial'))
    ModelMeasurements.objects.create(user=user, height_cm=176)
    return user


def make_photographer(email='luca@example.com'):
    user = User.objects.create_user(
        email=email, password=PASSWORD, role='photographer', first_name='Luca', last_name='Bianchi',
        date_of_birth=date(1990, 2, 3), phone='+393331112222', phone_verified_at=timezone.now(),
        onboarding_completed_at=timezone.now(),
    )
    PhotographerProfile.objects.create(user=user, country='IT', city='Roma', phone=user.phone)
    return user


def make_videographer(email='marta@example.com'):
    user = User.objects.create_user(
        email=email, password=PASSWORD, role='videomaker', first_name='Marta', last_name='Neri',
        date_of_birth=date(1992, 5, 6), phone='+393334445555', phone_verified_at=timezone.now(),
        onboarding_completed_at=timezone.now(),
    )
    VideomakerProfile.objects.create(user=user, country='IT', city='Torino', phone=user.phone)
    return user


def video_file(name='clip.mov', seconds=2):
    """A short test video, with a location tag that must not survive."""
    with tempfile.TemporaryDirectory() as tmp:
        path = f'{tmp}/{name}'
        subprocess.run(
            ['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', f'testsrc=duration={seconds}:size=64x48:rate=5',
             '-metadata', 'location=+45.07+007.68/', '-pix_fmt', 'yuv420p', path],
            check=True,
        )
        with open(path, 'rb') as fh:
            return SimpleUploadedFile(name, fh.read(), content_type='video/quicktime')


@override_settings(MEDIA_ROOT=TEMP_MEDIA)
@unittest.skipUnless(shutil.which('ffmpeg'), 'ffmpeg is needed for video uploads')
class VideographerDashboardTests(TestCase):
    """Videographers: the photographer dashboard, with a video-only portfolio."""

    def setUp(self):
        cache.clear()
        self.user = make_videographer()
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_video_portfolio_publish_and_streaming(self):
        # Photos can't go in the portfolio.
        res = self.client.post('/api/registration/media/', {'kind': 'portfolio', 'image': image_file()}, format='multipart')
        self.assertEqual(res.status_code, 400)
        res = self.client.post('/api/dashboard/videos/', {'kind': 'portfolio', 'video': image_file()}, format='multipart')
        self.assertEqual(res.status_code, 400)

        res = self.client.post('/api/dashboard/videos/', {'kind': 'portfolio', 'video': video_file()}, format='multipart')
        self.assertEqual(res.status_code, 201, res.data)
        item = MediaItem.objects.get(pk=res.data['id'])
        self.assertTrue(item.video.endswith('.mp4'))
        self.assertGreater(item.width, 0)  # the poster frame
        self.assertNotIn(b'+45.07', default_storage.open(item.video).read())

        # Owner-only draft video, with range requests for seeking.
        partial = self.client.get(res.data['video_url'], HTTP_RANGE='bytes=0-99')
        self.assertEqual((partial.status_code, partial['Content-Range'].split('/')[0]), (206, 'bytes 0-99'))
        self.assertEqual(len(b''.join(partial.streaming_content)), 100)
        self.assertEqual(APIClient().get(res.data['video_url']).status_code, 403)

        self.client.post('/api/dashboard/videos/', {'kind': 'exclusive', 'video': video_file()}, format='multipart')
        self.client.post('/api/registration/media/', {'kind': 'profile', 'image': image_file()}, format='multipart')
        spec = Specialization.objects.filter(role='videomaker').first()
        version = self.client.get('/api/dashboard/').data['version']
        self.client.patch('/api/dashboard/draft/', {'version': version, 'profile': {'specializations': [spec.slug]}}, format='json')
        self.assertEqual(self.client.post('/api/dashboard/publish/').status_code, 200)

        public = APIClient().get(f'/api/public/profiles/{self.user.pk}/').data
        self.assertEqual((public['role'], len(public['gallery']), public['exclusive_count']), ('videomaker', 1, 1))
        self.assertTrue(public['exclusive'][0]['is_video'])
        video = APIClient().get(public['gallery'][0]['video_url'])
        self.assertEqual((video.status_code, video['Content-Type']), (200, 'video/mp4'))
        exclusive_twin = self.user.published_media.get(kind='exclusive')
        self.assertEqual(APIClient().get(f'/api/public/media/{exclusive_twin.pk}/video/').status_code, 404)

        # Deleting the draft video keeps the published file until the next publish.
        with self.captureOnCommitCallbacks(execute=True):
            self.client.delete(f'/api/registration/media/{item.pk}/')
        self.assertTrue(default_storage.exists(item.video))
        with self.captureOnCommitCallbacks(execute=True):
            self.client.post('/api/dashboard/publish/')
        self.assertFalse(default_storage.exists(item.video))

    def test_portfolio_videos_are_30_seconds_at_most(self):
        res = self.client.post('/api/dashboard/videos/', {'kind': 'portfolio', 'video': video_file(seconds=32)}, format='multipart')
        self.assertEqual(res.status_code, 400)
        self.assertIn('30 seconds', str(res.data['video']))
        self.assertFalse(self.user.media.exists())
        # Exclusive content may be longer.
        res = self.client.post('/api/dashboard/videos/', {'kind': 'exclusive', 'video': video_file(seconds=32)}, format='multipart')
        self.assertEqual(res.status_code, 201, res.data)

    def test_videos_can_be_added_during_registration(self):
        self.user.onboarding_completed_at = None
        self.user.save(update_fields=['onboarding_completed_at'])
        res = self.client.post('/api/dashboard/videos/', {'kind': 'portfolio', 'video': video_file()}, format='multipart')
        self.assertEqual(res.status_code, 201, res.data)

    def test_instagram_youtube_and_vimeo_links(self):
        version = self.client.get('/api/dashboard/').data['version']
        bad = self.client.patch('/api/dashboard/draft/', {'version': version, 'profile': {'youtube_url': 'https://vimeo.com/1'}}, format='json')
        self.assertEqual(bad.status_code, 400)
        res = self.client.patch('/api/dashboard/draft/', {'version': version, 'profile': {
            'instagram_url': 'https://www.instagram.com/marta.films/', 'youtube_url': 'https://youtu.be/abc',
            'vimeo_url': '',
        }}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        links = self.client.get('/api/dashboard/preview/').data['profile']['links']
        self.assertEqual([l['label'] for l in links], ['Instagram', 'YouTube'])

    def test_photographers_cannot_upload_videos(self):
        photographer = APIClient()
        photographer.force_authenticate(make_photographer())
        res = photographer.post('/api/dashboard/videos/', {'kind': 'portfolio', 'video': video_file()}, format='multipart')
        self.assertEqual(res.status_code, 403)


@override_settings(MEDIA_ROOT=TEMP_MEDIA)
class PhotographerDashboardTests(TestCase):
    """Photographers get the same draft → preview → publish flow, without measurements."""

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TEMP_MEDIA, ignore_errors=True)

    def setUp(self):
        cache.clear()
        self.user = make_photographer()
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def save(self, **body):
        body.setdefault('version', self.client.get('/api/dashboard/').data['version'])
        return self.client.patch('/api/dashboard/draft/', body, format='json')

    def test_dashboard_has_no_measurements(self):
        state = self.client.get('/api/dashboard/').data
        self.assertEqual(state['role'], 'photographer')
        self.assertIsNone(state['draft']['measurements'])
        self.assertEqual(self.save(measurements={'height_cm': 180}).status_code, 400)

    def test_edit_preview_publish_and_public_page(self):
        spec = Specialization.objects.filter(role='photographer').first()
        res = self.save(
            display_name='Luca B Studio',
            profile={
                'specializations': [spec.slug], 'years_experience': 6,
                'studio_availability': ['own-studio', 'outside-locations'], 'equipment': 'Two bodies, three lenses',
                'show_phone': True, 'show_email': True,
            },
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertIn('profile_photo', res.data['publication']['problems'])
        self.assertIn('(Overview)', res.data['publication']['problems']['profile_photo'])

        self.client.post('/api/registration/media/', {'kind': 'profile', 'image': image_file()}, format='multipart')
        draft = self.client.get('/api/dashboard/preview/').data['profile']
        self.assertEqual(draft['role'], 'photographer')
        self.assertNotIn('studio', draft)
        # Photographers show their email, never the phone number.
        self.assertEqual((draft['email'], draft['phone']), (self.user.email, ''))
        self.assertEqual((draft['years_experience'], draft['measurements']), (6, None))
        self.assertEqual(APIClient().get(f'/api/public/profiles/{self.user.pk}/').status_code, 404)

        self.assertEqual(self.client.post('/api/dashboard/publish/').status_code, 200)
        public = APIClient().get(f'/api/public/profiles/{self.user.pk}/')
        self.assertEqual(public.status_code, 200)
        self.assertEqual(public.data['name'], 'Luca B Studio')
        photo_url = public.data['profile_photo']['url']
        self.assertEqual(APIClient().get(photo_url).status_code, 200)

        # Hiding takes the page and its images offline again.
        self.client.post('/api/dashboard/visibility/', {'published': False}, format='json')
        self.assertEqual(APIClient().get(f'/api/public/profiles/{self.user.pk}/').status_code, 404)
        self.assertEqual(APIClient().get(photo_url).status_code, 404)

    def test_exclusive_content_is_counted_but_never_public(self):
        spec = Specialization.objects.filter(role='photographer').first()
        self.save(profile={'specializations': [spec.slug]})
        self.client.post('/api/registration/media/', {'kind': 'profile', 'image': image_file()}, format='multipart')
        res = self.client.post('/api/registration/media/', {'kind': 'exclusive', 'image': image_file()}, format='multipart')
        self.assertEqual(res.status_code, 201, res.data)

        # The draft preview shows it blurred, as clients will see it; it isn't part of the portfolio.
        draft = self.client.get('/api/dashboard/preview/').data['profile']
        self.assertEqual((draft['exclusive_count'], len(draft['exclusive']), draft['gallery']), (1, 1, []))
        blurred = self.client.get(draft['exclusive'][0]['url'])
        self.assertEqual((blurred.status_code, blurred['Content-Type']), (200, 'image/jpeg'))
        self.assertEqual(APIClient().get(draft['exclusive'][0]['url']).status_code, 403)

        self.assertEqual(self.client.post('/api/dashboard/publish/').status_code, 200)
        public = APIClient().get(f'/api/public/profiles/{self.user.pk}/').data
        self.assertEqual(public['exclusive_count'], 1)
        twin = self.user.published_media.get(kind='exclusive')
        # Only the blurred copy is public; the original is refused.
        self.assertEqual(public['exclusive'][0]['url'], f'/api/public/media/{twin.pk}/blurred/?b=2')
        self.assertEqual(APIClient().get(public['exclusive'][0]['url']).status_code, 200)
        self.assertEqual(APIClient().get(f'/api/public/media/{twin.pk}/').status_code, 404)
        portfolio_twin = self.user.published_media.get(kind='profile')
        self.assertEqual(APIClient().get(f'/api/public/media/{portfolio_twin.pk}/blurred/').status_code, 404)

    def test_models_cannot_upload_exclusive_content(self):
        model = APIClient()
        model.force_authenticate(make_model())
        res = model.post('/api/registration/media/', {'kind': 'exclusive', 'image': image_file()}, format='multipart')
        self.assertEqual(res.status_code, 400)

    def test_discard_restores_the_published_profile(self):
        self.client.post('/api/registration/media/', {'kind': 'profile', 'image': image_file()}, format='multipart')
        spec = Specialization.objects.filter(role='photographer').first()
        self.save(profile={'specializations': [spec.slug], 'equipment': 'Leica'})
        self.client.post('/api/dashboard/publish/')
        self.save(profile={'equipment': 'Changed'})
        self.assertEqual(self.client.post('/api/dashboard/discard/').status_code, 200)
        self.assertEqual(PhotographerProfile.objects.get(user=self.user).equipment, 'Leica')


@override_settings(MEDIA_ROOT=TEMP_MEDIA)
class DashboardTests(TestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(TEMP_MEDIA, ignore_errors=True)

    def setUp(self):
        cache.clear()
        self.user = make_model()
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    # ----- helpers -----

    def state(self):
        return self.client.get('/api/dashboard/').data

    def save(self, **body):
        body.setdefault('version', self.state()['version'])
        return self.client.patch('/api/dashboard/draft/', body, format='json')

    def upload(self, kind='portfolio'):
        res = self.client.post('/api/registration/media/', {'kind': kind, 'image': image_file()}, format='multipart')
        self.assertEqual(res.status_code, 201, res.data)
        return res.data

    def publish(self):
        res = self.client.post('/api/dashboard/publish/')
        self.assertEqual(res.status_code, 200, res.data)
        return res.data

    def public(self):
        return APIClient().get(f'/api/public/models/{self.user.pk}/')

    # ----- access -----

    def test_only_signed_in_models_and_photographers_with_finished_registration(self):
        self.assertEqual(APIClient().get('/api/dashboard/').status_code, 403)
        client_account = User.objects.create_user(
            email='c@example.com', password=PASSWORD, role='client', onboarding_completed_at=timezone.now(),
        )
        other = APIClient()
        other.force_authenticate(client_account)
        self.assertEqual(other.get('/api/dashboard/').status_code, 403)
        unfinished = make_model(email='new@example.com', phone='+393338888888', onboarding_completed_at=None)
        other.force_authenticate(unfinished)
        self.assertEqual(other.get('/api/dashboard/').status_code, 403)

    def test_images_are_served_only_to_their_owner(self):
        item = self.upload()
        url = item['url']
        self.assertTrue(url.startswith(f"/api/media/{item['id']}/file/"))
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(APIClient().get(url).status_code, 403)
        stranger = APIClient()
        stranger.force_authenticate(make_model(email='x@example.com', phone='+393339999999'))
        self.assertEqual(stranger.get(url).status_code, 404)
        # Nothing is reachable at the old public /media/ path.
        self.assertEqual(APIClient().get('/media/' + MediaItem.objects.get().image.name).status_code, 404)

    # ----- drafts vs public profile -----

    def test_saving_a_draft_never_changes_the_public_profile(self):
        self.upload('profile')
        self.assertEqual(self.public().status_code, 404)  # never published
        self.publish()
        self.assertEqual(self.public().data['bio'], '')

        res = self.save(profile={'bio': 'New bio'}, display_name='Giulia R.')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['publication']['has_unpublished_changes'])
        public = self.public().data
        self.assertEqual(public['bio'], '')
        self.assertEqual(public['name'], 'Giulia')

        self.publish()
        public = self.public().data
        self.assertEqual(public['bio'], 'New bio')
        self.assertEqual(public['name'], 'Giulia R.')
        self.assertFalse(self.state()['publication']['has_unpublished_changes'])

    def test_draft_persists_across_sessions(self):
        self.save(profile={'bio': 'Work in progress'})
        again = APIClient()
        again.login(email=self.user.email, password=PASSWORD)
        self.assertEqual(again.get('/api/dashboard/').data['draft']['profile']['bio'], 'Work in progress')

    def test_outdated_version_is_refused(self):
        version = self.state()['version']
        self.assertEqual(self.save(version=version, profile={'bio': 'Tab A'}).status_code, 200)
        stale = self.client.patch('/api/dashboard/draft/', {'version': version, 'profile': {'bio': 'Tab B'}}, format='json')
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(self.state()['draft']['profile']['bio'], 'Tab A')

    def test_invalid_values_are_rejected_and_nothing_is_saved(self):
        res = self.save(profile={'bio': 'ok', 'links': [{'label': 'Site', 'url': 'javascript:alert(1)'}]},
                        measurements={'height_cm': 300})
        self.assertEqual(res.status_code, 400)
        self.assertIn('links', res.data)
        self.assertIn('height_cm', res.data)
        self.assertEqual(self.state()['draft']['profile']['bio'], '')

    def test_dual_nationality_is_public_only_when_opted_in(self):
        self.assertEqual(self.save(profile={'nationality': 'IT', 'second_nationality': 'IT'}).status_code, 400)
        res = self.save(profile={'nationality': 'IT', 'second_nationality': 'BR', 'show_nationality': True})
        self.assertEqual(res.status_code, 200, res.data)
        self.upload('profile')
        self.publish()
        public = self.public().data
        self.assertEqual((public['nationality'], public['second_nationality']), ('IT', 'BR'))

    def test_username_is_normalised_and_unique(self):
        res = self.save(profile={'username': '@Giulia.Rossi'})
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(self.state()['draft']['profile']['username'], 'giulia.rossi')
        for bad in ('ab', 'giulia..rossi', 'giulia.', '.giulia', 'giulia rossi'):
            self.assertEqual(self.save(profile={'username': bad}).status_code, 400, bad)

        other = make_model(email='other@example.com', phone='+393339999999')
        other_client = APIClient()
        other_client.force_authenticate(other)
        version = other_client.get('/api/dashboard/').data['version']
        res = other_client.patch(
            '/api/dashboard/draft/', {'version': version, 'profile': {'username': 'GIULIA.ROSSI'}}, format='json'
        )
        self.assertEqual(res.status_code, 400)
        self.assertIn('username', res.data)
        # Clearing a username is always allowed, even when several models have none.
        self.assertEqual(self.save(profile={'username': ''}).status_code, 200)

    def test_public_profile_shows_username_age_and_no_invented_rating(self):
        self.upload('profile')
        self.save(profile={'username': 'giulia'})
        self.publish()
        data = self.public().data
        self.assertEqual(data['username'], 'giulia')
        today = timezone.localdate()
        self.assertEqual(data['age'], today.year - 1998 - ((today.month, today.day) < (4, 12)))
        self.assertNotIn('date_of_birth', data)
        self.assertIsNone(data['rating'])
        self.assertEqual(data['rating_count'], 0)

    def test_publish_needs_the_essentials(self):
        res = self.client.post('/api/dashboard/publish/')
        self.assertEqual(res.status_code, 400)
        self.assertIn('profile_photo', res.data['problems'])

    def test_discard_restores_the_published_version_and_keeps_its_files(self):
        self.upload('profile')
        kept = self.upload()
        self.save(profile={'bio': 'Published bio'})
        self.publish()
        kept_file = MediaItem.objects.get(pk=kept['id']).image.name

        # Draft: change text, delete the published photo, add a new one.
        self.save(profile={'bio': 'Draft bio'})
        self.client.delete(f"/api/registration/media/{kept['id']}/")
        self.assertTrue(default_storage.exists(kept_file))  # still published
        extra = self.upload()
        extra_file = MediaItem.objects.get(pk=extra['id']).image.name
        public_ids = [img['id'] for img in self.public().data['gallery']]
        self.assertEqual(public_ids, [kept['id']])

        with self.captureOnCommitCallbacks(execute=True):
            res = self.client.post('/api/dashboard/discard/')
        self.assertEqual(res.status_code, 200, res.data)
        draft = res.data['draft']
        self.assertEqual(draft['profile']['bio'], 'Published bio')
        self.assertIn(kept['id'], [m['id'] for m in draft['media']])
        self.assertNotIn(extra['id'], [m['id'] for m in draft['media']])
        self.assertTrue(default_storage.exists(kept_file))
        self.assertFalse(default_storage.exists(extra_file))  # draft-only file cleaned up
        self.assertFalse(res.data['publication']['has_unpublished_changes'])

    def test_private_images_and_hidden_details_stay_off_the_public_profile(self):
        self.upload('profile')
        public_photo = self.upload()
        private_photo = self.upload()
        self.client.patch(f"/api/registration/media/{private_photo['id']}/", {'is_public': False}, format='json')
        self.save(
            measurements={'is_public': True, 'height_cm': 176, 'waist_cm': 60, 'hidden_fields': ['waist_cm']},
            profile={'show_phone': False, 'nationality': 'IT', 'second_nationality': 'FR', 'show_nationality': False},
        )
        self.publish()
        public = self.public().data
        self.assertEqual([g['id'] for g in public['gallery']], [public_photo['id']])
        self.assertEqual(public['measurements'], {'height_cm': '176.0'})
        self.assertEqual(public['phone'], '')
        self.assertEqual(public['nationality'], '')
        self.assertEqual(public['second_nationality'], '')
        for field in ('email', 'date_of_birth', 'first_name', 'last_name'):
            self.assertNotIn(field, public)

        published_private = self.user.published_media.get(source_id=private_photo['id'])
        self.assertEqual(APIClient().get(f'/api/public/media/{published_private.pk}/').status_code, 404)
        published_public = self.user.published_media.get(source_id=public_photo['id'])
        self.assertEqual(APIClient().get(f'/api/public/media/{published_public.pk}/').status_code, 200)

    def test_hidden_profile_is_not_public(self):
        self.upload('profile')
        self.publish()
        self.assertEqual(self.public().status_code, 200)
        self.client.post('/api/dashboard/visibility/', {'published': False}, format='json')
        self.assertEqual(self.public().status_code, 404)
        self.client.post('/api/dashboard/visibility/', {'published': True}, format='json')
        self.assertEqual(self.public().status_code, 200)

    def test_main_image_is_unique_and_first(self):
        self.upload('profile')
        first, second = self.upload(), self.upload()
        self.client.patch(f"/api/registration/media/{first['id']}/", {'is_main': True}, format='json')
        self.client.patch(f"/api/registration/media/{second['id']}/", {'is_main': True}, format='json')
        self.assertFalse(MediaItem.objects.get(pk=first['id']).is_main)
        self.publish()
        self.assertEqual(self.public().data['gallery'][0]['id'], second['id'])

    def test_crop_and_replace_keep_the_published_file(self):
        self.upload('profile')
        photo = self.upload()
        self.publish()
        published_file = self.user.published_media.get(source_id=photo['id']).file

        with self.captureOnCommitCallbacks(execute=True):
            res = self.client.post(
                f"/api/dashboard/media/{photo['id']}/crop/", {'x': 0, 'y': 0, 'width': 0.6, 'height': 0.5}, format='json'
            )
        self.assertEqual(res.status_code, 200, res.data)
        item = MediaItem.objects.get(pk=photo['id'])
        self.assertEqual((item.width, item.height), (480, 500))
        self.assertNotEqual(item.image.name, published_file)
        self.assertTrue(default_storage.exists(published_file))

        too_small = self.client.post(
            f"/api/dashboard/media/{photo['id']}/crop/", {'x': 0, 'y': 0, 'width': 0.1, 'height': 0.1}, format='json'
        )
        self.assertEqual(too_small.status_code, 400)

        res = self.client.post(
            f"/api/dashboard/media/{photo['id']}/replace/", {'image': image_file((900, 900))}, format='multipart'
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(MediaItem.objects.get(pk=photo['id']).width, 900)

    def test_confirmed_agencies_come_from_accepted_invitations_only(self):
        self.upload('profile')
        agency = User.objects.create_user(email='a@example.com', password=PASSWORD, role='agency')
        AgencyProfile.objects.create(user=agency, agency_name='Studio Nord')
        AgencyInvitation.objects.create(agency=agency, email=self.user.email, invited_role='model',
                                        status='accepted', invitee=self.user)
        self.save(profile={'agency_affiliation': 'Something I typed'})
        self.publish()
        public = self.public().data
        self.assertEqual(public['confirmed_agencies'], ['Studio Nord'])
        self.assertEqual(public['self_reported_agency'], 'Something I typed')

    # ----- account & privacy -----

    def test_email_change_needs_password_and_code_sent_to_new_address(self):
        bad = self.client.post('/api/dashboard/account/email/', {'new_email': 'new@example.com', 'password': 'x'})
        self.assertEqual(bad.status_code, 400)
        res = self.client.post('/api/dashboard/account/email/', {'new_email': 'New@Example.com', 'password': PASSWORD})
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(mail.outbox[-1].to, ['new@example.com'])
        code = re.search(r'\b(\d{6})\b', mail.outbox[-1].body).group(1)
        self.assertEqual(self.client.post('/api/dashboard/account/email/confirm/', {'code': '000000' if code != '000000' else '111111'}).status_code, 400)
        res = self.client.post('/api/dashboard/account/email/confirm/', {'code': code})
        self.assertEqual(res.status_code, 200, res.data)
        self.user.refresh_from_db()
        self.assertEqual(self.user.email, 'new@example.com')
        self.assertEqual(mail.outbox[-1].to, ['giulia@example.com'])  # notice to the old address

    def test_password_change(self):
        client = APIClient()
        client.login(email=self.user.email, password=PASSWORD)
        self.assertEqual(
            client.post('/api/dashboard/account/password/', {'current_password': 'wrong', 'new_password': 'Another-Lantern-77'}).status_code,
            400,
        )
        res = client.post('/api/dashboard/account/password/', {'current_password': PASSWORD, 'new_password': 'Another-Lantern-77'})
        self.assertEqual(res.status_code, 204)
        self.assertEqual(client.get('/api/dashboard/').status_code, 200)  # this session stays signed in
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password('Another-Lantern-77'))

    def test_settings_marketing_history_and_notifications(self):
        res = self.client.patch('/api/dashboard/settings/', {'marketing_opt_in': True, 'notifications': {'profile_tips': True}}, format='json')
        self.assertEqual(res.status_code, 200, res.data)
        self.assertTrue(res.data['marketing_opt_in'])
        self.assertTrue(res.data['notifications']['profile_tips'])
        self.client.patch('/api/dashboard/settings/', {'marketing_opt_in': False}, format='json')
        self.assertEqual(self.user.consents.filter(kind='marketing').count(), 2)
        bad = self.client.patch('/api/dashboard/settings/', {'notifications': {'unknown': True}}, format='json')
        self.assertEqual(bad.status_code, 400)

    def test_export_contains_own_data_but_no_password(self):
        res = self.client.get('/api/dashboard/export/')
        self.assertEqual(res.status_code, 200)
        self.assertIn('attachment', res['Content-Disposition'])
        body = res.content.decode()
        self.assertIn('giulia@example.com', body)
        self.assertNotIn(self.user.password, body)
        self.assertNotIn('password', body.lower().replace('"password_', ''))

    def test_deletion_request_needs_password_and_can_be_cancelled(self):
        self.assertEqual(self.client.post('/api/dashboard/deletion/', {'password': 'nope'}).status_code, 400)
        res = self.client.post('/api/dashboard/deletion/', {'password': PASSWORD, 'reason': 'Leaving'})
        self.assertEqual(res.status_code, 200)
        self.assertIsNotNone(self.state()['deletion_requested_at'])
        self.client.delete('/api/dashboard/deletion/')
        self.assertIsNone(self.state()['deletion_requested_at'])
        self.assertTrue(User.objects.filter(pk=self.user.pk).exists())

    def test_preview_modes(self):
        self.upload('profile')
        self.assertIsNone(self.client.get('/api/dashboard/preview/?mode=published').data['profile'])
        self.save(profile={'bio': 'Draft only'})
        draft = self.client.get('/api/dashboard/preview/').data['profile']
        self.assertEqual(draft['bio'], 'Draft only')
        self.assertTrue(draft['profile_photo']['url'].startswith('/api/media/'))
        self.publish()
        published = self.client.get('/api/dashboard/preview/?mode=published').data['profile']
        self.assertTrue(published['profile_photo']['url'].startswith('/api/public/media/'))


@override_settings(MEDIA_ROOT=TEMP_MEDIA)
class CleanupMediaTests(TestCase):
    def test_only_unreferenced_files_are_deleted(self):
        from django.core.management import call_command

        user = make_model(email='c@example.com', phone='+393337777777')
        client = APIClient()
        client.force_authenticate(user)
        res = client.post('/api/registration/media/', {'kind': 'portfolio', 'image': image_file()}, format='multipart')
        kept = MediaItem.objects.get(pk=res.data['id']).image.name
        orphan = default_storage.save(f'portfolio/{user.pk}/orphan.jpg', image_file())
        call_command('cleanup_media', stdout=StringIO())
        self.assertTrue(default_storage.exists(kept))
        self.assertFalse(default_storage.exists(orphan))
