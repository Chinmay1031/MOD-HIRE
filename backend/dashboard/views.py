"""
Dashboard API (/api/dashboard/...) for models, photographers and videographers, and their
public profiles (/api/public/...).

Everything under /api/dashboard/ is for the signed-in user's own account only.
Draft saves never change the public profile: only publish() does.
"""
import json
import secrets

from django.contrib.auth import get_user_model, update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import send_mail
from django.core.files.storage import default_storage
from django.db import IntegrityError, transaction
from django.db.models import Max
from django.http import Http404, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from accounts.models import Consent, Role
from legal import consents as legal_consents
from accounts.phone import CODE_LENGTH, CODE_TTL, MAX_ATTEMPTS, _hash, mask_phone
from accounts.throttles import LoginThrottle, VerificationThrottle
from profiles.images import BLUR_VERSION, crop_stored, process_upload, serve_blurred_image, serve_stored_image
from profiles.models import MediaItem
from profiles.videos import MAX_PORTFOLIO_SECONDS, process_video, serve_video
from profiles.serializers import (
    InvitationSerializer,
    MeasurementsSerializer,
    MediaItemSerializer,
    VideoLinkSerializer,
)

from . import drafts
from .models import DeletionRequest, EmailChangeRequest, PublishedMedia, PublishedProfile

User = get_user_model()

NOTIFICATION_DEFAULTS = {'agency_invitations': True, 'booking_requests': True, 'profile_tips': False}


def _dashboard_user(request):
    user = request.user
    if user.role not in drafts.DASHBOARD_ROLES:
        raise PermissionDenied('The dashboard is available to model, photographer and videographer accounts.')
    if not user.contact_verified:
        raise PermissionDenied('Verify your mobile number or email to continue.')
    if user.onboarding_completed_at is None:
        raise PermissionDenied('Finish your registration to open the dashboard.')
    return user


def _marketing_opt_in(user) -> bool:
    latest = user.consents.filter(kind=Consent.Kind.MARKETING).first()
    return bool(latest and latest.granted)


def _version_payload(user) -> dict:
    state = drafts.draft_state(user)
    return {'version': state.version, 'saved_at': state.saved_at}


def _publication(user) -> dict:
    published = drafts.published_of(user)
    return {
        'is_published': drafts.profile_of(user).is_published and published is not None,
        'has_published_version': published is not None,
        'published_at': published.published_at if published else None,
        'has_unpublished_changes': drafts.has_unpublished_changes(user),
        'problems': drafts.publish_problems(user),
    }


def dashboard_payload(user) -> dict:
    state = drafts.draft_state(user)
    deletion = DeletionRequest.objects.filter(user=user).first()
    return {
        'role': user.role,
        'account': {
            'id': str(user.pk),
            'email': user.email,
            'email_verified': user.email_verified,
            'first_name': user.first_name,
            'last_name': user.last_name,
            'date_of_birth': user.date_of_birth.isoformat() if user.date_of_birth else None,
            'phone': mask_phone(user.phone) if user.phone else '',
            'phone_verified': user.phone_verified,
        },
        'draft': {
            'display_name': user.display_name,
            'profile': drafts.profile_serializer_class(user)(drafts.profile_of(user)).data,
            'measurements': MeasurementsSerializer(user.measurements).data if drafts.has_measurements(user) else None,
            'media': MediaItemSerializer(user.media.all(), many=True).data,
        },
        **_version_payload(user),
        'publication': _publication(user),
        'confirmed_agencies': drafts.confirmed_agencies(user),
        'settings': {
            'notifications': {**NOTIFICATION_DEFAULTS, **state.notifications},
            'marketing_opt_in': _marketing_opt_in(user),
        },
        'deletion_requested_at': deletion.requested_at if deletion else None,
    }


@api_view(['GET'])
def dashboard(request):
    return Response(dashboard_payload(_dashboard_user(request)))


@api_view(['PATCH'])
def save_draft(request):
    """Autosave. Body: {version, display_name?, first_name?, last_name?, profile?, measurements?}.
    Refused with 409 if the draft changed since `version` (another tab or device)."""
    user = _dashboard_user(request)
    with transaction.atomic():
        state = drafts.DraftState.objects.select_for_update().get_or_create(user=user)[0]
        if request.data.get('version') != state.version:
            return Response(
                {
                    'detail': 'Your profile was changed on another device or tab.',
                    'version': state.version,
                    'saved_at': state.saved_at,
                },
                status=status.HTTP_409_CONFLICT,
            )

        errors = {}
        profile = drafts.profile_serializer_class(user)(
            drafts.profile_of(user), data=request.data.get('profile', {}), partial=True
        )
        if not profile.is_valid():
            errors.update(profile.errors)
        measurements = None
        if drafts.has_measurements(user):
            measurements = MeasurementsSerializer(
                user.measurements, data=request.data.get('measurements', {}), partial=True
            )
            if not measurements.is_valid():
                errors.update(measurements.errors)
        elif request.data.get('measurements'):
            errors['measurements'] = ['This account has no measurements.']
        user_fields = {}
        for name, limit, required in (('display_name', 120, False), ('first_name', 150, True), ('last_name', 150, True)):
            if name in request.data:
                value = str(request.data[name] or '').strip()
                if len(value) > limit:
                    errors[name] = [f'Use {limit} characters or fewer.']
                elif required and not value:
                    errors[name] = ['This field is required.']
                else:
                    user_fields[name] = value
        if errors:
            raise ValidationError(errors)

        profile.save()
        if measurements is not None:
            measurements.save()
        if user_fields:
            for name, value in user_fields.items():
                setattr(user, name, value)
            user.save(update_fields=list(user_fields))
        drafts.touch_draft(user)
    return Response({**_version_payload(user), 'publication': _publication(user)})


@api_view(['POST'])
def publish(request):
    user = _dashboard_user(request)
    problems = drafts.publish_problems(user)
    if problems:
        return Response(
            {'detail': 'A few things are needed before your profile can be published.', 'problems': problems},
            status=status.HTTP_400_BAD_REQUEST,
        )
    drafts.publish(user)
    return Response(dashboard_payload(user))


@api_view(['POST'])
def discard(request):
    user = _dashboard_user(request)
    if drafts.published_of(user) is None:
        raise ValidationError({'detail': 'There is no published version to go back to yet.'})
    drafts.discard(user)
    user.refresh_from_db()
    return Response(dashboard_payload(user))


@api_view(['POST'])
def visibility(request):
    """{published: bool}: hide the public profile or show the last published version again."""
    user = _dashboard_user(request)
    show = request.data.get('published')
    if not isinstance(show, bool):
        raise ValidationError({'published': 'Send true or false.'})
    if show and drafts.published_of(user) is None:
        raise ValidationError({'published': 'Publish your profile first.'})
    profile = drafts.profile_of(user)
    profile.is_published = show
    profile.save(update_fields=['is_published'])
    return Response({'publication': _publication(user)})


@api_view(['GET'])
def preview(request):
    """?mode=draft (default) or ?mode=published: the profile exactly as clients see it."""
    user = _dashboard_user(request)
    if request.query_params.get('mode') == 'published':
        published = drafts.published_of(user)
        if published is None:
            return Response({'profile': None})
        return Response({'profile': {**published.public_data, **drafts.live_fields(user)}})
    entries = [drafts.media_entry(m) for m in user.media.all()]
    urls = {str(m.pk): MediaItemSerializer(m).data['url'] for m in user.media.all()}
    data = drafts.public_view(user, drafts.draft_content(user), entries, lambda e: urls[e['id']],
        blurred_url=lambda e: f"/api/dashboard/media/{e['id']}/blurred/?b={BLUR_VERSION}",
        video_url=lambda e: f"/api/dashboard/media/{e['id']}/video/",
    )
    return Response({'profile': data})


# ---------- Images ----------


def _swap_file(user, item, new_file):
    """Points a draft image at a new file. The old file stays while the
    published profile still uses it."""
    old_name = item.image.name
    try:
        with transaction.atomic():
            item.image.save(new_file.name, new_file, save=False)
            item.focal_x = item.focal_y = 50
            item.save()
            drafts.release_file(old_name)
            drafts.touch_draft(user)
    except Exception:
        if item.image.name != old_name:
            item.image.delete(save=False)
        raise


@api_view(['POST'])
def crop_media(request, item_id):
    """Body: {x, y, width, height} as fractions of the image."""
    user = _dashboard_user(request)
    item = get_object_or_404(MediaItem, pk=item_id, user=user, video='')
    _swap_file(user, item, crop_stored(item.image.name, request.data))
    return Response({'item': MediaItemSerializer(item).data, **_version_payload(user)})


@api_view(['POST'])
def replace_media(request, item_id):
    """Multipart {image}: new photo, same place, title and credits."""
    user = _dashboard_user(request)
    item = get_object_or_404(MediaItem, pk=item_id, user=user, video='')
    upload = request.FILES.get('image')
    if upload is None:
        raise ValidationError({'image': 'Choose an image to upload.'})
    _swap_file(user, item, process_upload(upload))
    return Response({'item': MediaItemSerializer(item).data, **_version_payload(user)})


# ---------- Videos (videographers) ----------

MAX_VIDEOS = 12
VIDEO_KINDS = {MediaItem.Kind.PORTFOLIO, MediaItem.Kind.EXCLUSIVE}


@api_view(['POST'])
def upload_video(request):
    """Multipart {kind: portfolio|exclusive, video}: adds a video to the draft.
    Also used during registration, so a finished registration isn't required."""
    user = request.user
    if user.role != Role.VIDEOMAKER:
        raise PermissionDenied('Only videographer accounts can upload videos.')
    if not user.contact_verified:
        raise PermissionDenied('Verify your mobile number or email to continue.')
    kind = request.data.get('kind')
    if kind not in VIDEO_KINDS:
        raise ValidationError({'kind': 'Choose portfolio or exclusive.'})
    upload = request.FILES.get('video')
    if upload is None:
        raise ValidationError({'video': 'Choose a video to upload.'})
    if user.media.filter(kind=kind).count() >= MAX_VIDEOS:
        raise ValidationError({'video': f'You can add up to {MAX_VIDEOS} videos here.'})

    name, poster = process_video(
        upload, user.pk, max_seconds=MAX_PORTFOLIO_SECONDS if kind == MediaItem.Kind.PORTFOLIO else None
    )
    item = MediaItem(user=user, kind=kind, video=name)
    try:
        with transaction.atomic():
            last = user.media.filter(kind=kind).aggregate(m=Max('position'))['m']
            item.position = 0 if last is None else last + 1
            item.image.save(poster.name, poster, save=False)
            item.save()
            drafts.touch_draft(user)
    except Exception:
        if item.image:
            item.image.delete(save=False)
        default_storage.delete(name)
        raise
    return Response(MediaItemSerializer(item).data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
def draft_video(request, item_id):
    """The owner's own draft video."""
    item = get_object_or_404(MediaItem, pk=item_id, user=request.user)
    return serve_video(request, item.video, public=False)


# ---------- Account & privacy ----------


@api_view(['PATCH'])
def update_settings(request):
    """{notifications?: {...}, marketing_opt_in?: bool}. Takes effect immediately."""
    user = _dashboard_user(request)
    state = drafts.draft_state(user)
    notifications = request.data.get('notifications')
    if notifications is not None:
        if not isinstance(notifications, dict) or any(
            k not in NOTIFICATION_DEFAULTS or not isinstance(v, bool) for k, v in notifications.items()
        ):
            raise ValidationError({'notifications': 'Unknown notification setting.'})
        state.notifications = {**state.notifications, **notifications}
        state.save(update_fields=['notifications'])
    marketing = request.data.get('marketing_opt_in')
    if marketing is not None:
        if not isinstance(marketing, bool):
            raise ValidationError({'marketing_opt_in': 'Send true or false.'})
        if marketing != _marketing_opt_in(user):
            # A new row each time, so the consent history is kept.
            legal_consents.record(user, Consent.Kind.MARKETING, marketing)
    return Response(dashboard_payload(user)['settings'])


@api_view(['POST'])
@throttle_classes([VerificationThrottle])
def request_email_change(request):
    """{new_email, password}: emails a code to the new address."""
    user = _dashboard_user(request)
    new_email = str(request.data.get('new_email', '')).strip().lower()
    if not user.check_password(str(request.data.get('password', ''))):
        raise ValidationError({'password': 'Your password is not correct.'})
    if '@' not in new_email or len(new_email) > 254:
        raise ValidationError({'new_email': 'Enter a valid email address.'})
    if new_email == user.email:
        raise ValidationError({'new_email': 'This is already your email address.'})
    if User.objects.filter(email__iexact=new_email).exists():
        raise ValidationError({'new_email': 'An account with this email address already exists.'})

    code = ''.join(secrets.choice('0123456789') for _ in range(CODE_LENGTH))
    user.email_changes.filter(used_at__isnull=True).update(used_at=timezone.now())
    change = EmailChangeRequest.objects.create(
        user=user, new_email=new_email, code_hash='', expires_at=timezone.now() + CODE_TTL
    )
    change.code_hash = _hash(change.pk, code)
    change.save(update_fields=['code_hash'])
    send_mail(
        subject='Confirm your new HIRE.MOD email address',
        message=(
            f'Your HIRE.MOD code is {code}. Enter it in your dashboard to use this address for your account.\n\n'
            f'It expires in {int(CODE_TTL.total_seconds() // 60)} minutes. If you did not ask for this, '
            'you can ignore this email.\n'
        ),
        from_email=None,
        recipient_list=[new_email],
    )
    return Response({'sent_to': new_email})


@api_view(['POST'])
@throttle_classes([VerificationThrottle])
def confirm_email_change(request):
    user = _dashboard_user(request)
    change = user.email_changes.filter(used_at__isnull=True).first()
    if change is None or change.expires_at <= timezone.now() or change.attempts >= MAX_ATTEMPTS:
        raise ValidationError({'code': 'Request a new code to continue.'})
    change.attempts += 1
    if not secrets.compare_digest(change.code_hash, _hash(change.pk, str(request.data.get('code', '')).strip())):
        change.save(update_fields=['attempts'])
        raise ValidationError({'code': 'That code is not correct.'})
    old_email = user.email
    try:
        with transaction.atomic():
            change.used_at = timezone.now()
            change.save(update_fields=['attempts', 'used_at'])
            user.email = change.new_email
            user.email_verified_at = timezone.now()
            user.save(update_fields=['email', 'email_verified_at'])
    except IntegrityError:
        raise ValidationError({'code': 'An account with this email address already exists.'})
    send_mail(
        subject='Your HIRE.MOD email address was changed',
        message=(
            f'The email address of your HIRE.MOD account was changed to {user.email}. '
            'If this was not you, contact HIRE.MOD support straight away.\n'
        ),
        from_email=None,
        recipient_list=[old_email],
        fail_silently=True,
    )
    return Response({'email': user.email})


@api_view(['POST'])
@throttle_classes([LoginThrottle])
def change_password(request):
    """{current_password, new_password}. Other signed-in devices are signed out."""
    user = _dashboard_user(request)
    if not user.check_password(str(request.data.get('current_password', ''))):
        raise ValidationError({'current_password': 'Your current password is not correct.'})
    new_password = str(request.data.get('new_password', ''))
    try:
        validate_password(new_password, user=user)
    except DjangoValidationError as exc:
        raise ValidationError({'new_password': list(exc.messages)})
    user.set_password(new_password)
    user.save(update_fields=['password'])
    # Keeps this session; sessions on other devices no longer match and end.
    update_session_auth_hash(request, user)
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['GET'])
def export_data(request):
    """All personal data as a JSON download (no password, no other users' data)."""
    user = _dashboard_user(request)
    published = drafts.published_of(user)
    data = {
        'exported_at': timezone.now().isoformat(),
        'account': {
            'email': user.email,
            'first_name': user.first_name,
            'last_name': user.last_name,
            'display_name': user.display_name,
            'date_of_birth': user.date_of_birth.isoformat() if user.date_of_birth else None,
            'phone': user.phone,
            'phone_verified_at': user.phone_verified_at.isoformat() if user.phone_verified_at else None,
            'email_verified_at': user.email_verified_at.isoformat() if user.email_verified_at else None,
            'date_joined': user.date_joined.isoformat(),
        },
        'consents': [
            {'kind': c.kind, 'granted': c.granted, 'document_version': c.document_version,
             'recorded_at': c.recorded_at.isoformat()}
            for c in user.consents.all()
        ],
        'profile_draft': drafts.draft_content(user),
        'images': [
            {k: v for k, v in MediaItemSerializer(m).data.items() if k != 'url'} for m in user.media.all()
        ],
        'videos': VideoLinkSerializer(user.videos.all(), many=True).data,
        'published_profile': published.public_data if published else None,
        'published_at': published.published_at.isoformat() if published else None,
        'agency_invitations': InvitationSerializer(user.received_invitations.all(), many=True).data,
        'settings': {'notifications': drafts.draft_state(user).notifications},
    }
    body = json.dumps(data, indent=2, default=str)
    response = HttpResponse(body, content_type='application/json')
    response['Content-Disposition'] = 'attachment; filename="hiremod-my-data.json"'
    response['Cache-Control'] = 'no-store'
    return response


@api_view(['POST', 'DELETE'])
def deletion_request(request):
    """POST {password, reason?} asks for the account to be deleted; DELETE cancels."""
    user = _dashboard_user(request)
    if request.method == 'DELETE':
        DeletionRequest.objects.filter(user=user).delete()
        return Response({'deletion_requested_at': None})
    if not user.check_password(str(request.data.get('password', ''))):
        raise ValidationError({'password': 'Your password is not correct.'})
    req, _ = DeletionRequest.objects.get_or_create(
        user=user, defaults={'reason': str(request.data.get('reason', ''))[:500]}
    )
    return Response({'deletion_requested_at': req.requested_at})


# ---------- Public ----------


@api_view(['GET'])
@permission_classes([AllowAny])
def public_profile(request, user_id):
    published = get_object_or_404(
        PublishedProfile.objects.select_related('user'), user_id=user_id, user__role__in=drafts.DASHBOARD_ROLES
    )
    if not drafts.profile_of(published.user).is_published:
        raise Http404
    # Agency links and age change outside the draft, so they're always current.
    return Response({**published.public_data, **drafts.live_fields(published.user)})


@api_view(['GET'])
@permission_classes([AllowAny])
def public_media(request, media_id):
    media = get_object_or_404(
        PublishedMedia.objects.select_related('user').exclude(kind=MediaItem.Kind.EXCLUSIVE),
        pk=media_id, is_public=True, user__role__in=drafts.DASHBOARD_ROLES,
    )
    if not drafts.profile_of(media.user).is_published:
        raise Http404
    return serve_stored_image(media.file, public=True)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_blurred_media(request, media_id):
    """Exclusive content as everyone sees it for now: blurred."""
    media = get_object_or_404(
        PublishedMedia.objects.select_related('user'),
        pk=media_id, kind=MediaItem.Kind.EXCLUSIVE, is_public=True, user__role__in=drafts.DASHBOARD_ROLES,
    )
    if not drafts.profile_of(media.user).is_published:
        raise Http404
    return serve_blurred_image(media.file, public=True)


@api_view(['GET'])
@permission_classes([AllowAny])
def public_video(request, media_id):
    """A published portfolio video. Exclusive videos are never served (premium only)."""
    media = get_object_or_404(
        PublishedMedia.objects.select_related('user').exclude(video='').exclude(kind=MediaItem.Kind.EXCLUSIVE),
        pk=media_id, is_public=True, user__role__in=drafts.DASHBOARD_ROLES,
    )
    if not drafts.profile_of(media.user).is_published:
        raise Http404
    return serve_video(request, media.video, public=True)


@api_view(['GET'])
def draft_blurred_media(request, item_id):
    """The owner's own exclusive image, blurred as clients will see it."""
    item = get_object_or_404(MediaItem, pk=item_id, user=_dashboard_user(request), kind=MediaItem.Kind.EXCLUSIVE)
    return serve_blurred_image(item.image.name, public=False)
