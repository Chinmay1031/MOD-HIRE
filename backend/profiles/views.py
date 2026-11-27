from urllib.parse import urlparse

from django.contrib.auth import login
from django.db import IntegrityError, transaction
from django.db.models import Max
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from accounts.models import ROLES_REQUIRING_PHONE_VERIFICATION, Role
from accounts.throttles import RegistrationThrottle
from accounts.verification import send_verification_email
from dashboard.drafts import release_file, touch_draft

from . import options
from .images import process_upload, serve_stored_image
from .models import PROFILE_MODELS, AgencyInvitation, MediaItem, Specialization, VideoLink
from .serializers import (
    PROFILE_SERIALIZERS,
    InvitationSerializer,
    MeasurementsSerializer,
    MediaItemSerializer,
    RegistrationSerializer,
    VideoLinkSerializer,
    serialize_onboarding,
)

ONBOARDING_STEPS = {'account', 'details', 'measurements', 'professional', 'portfolio', 'talent', 'review'}

# Which image kinds each role can upload during onboarding.
MEDIA_KINDS = {
    'model': {'profile', 'cover', 'headshot', 'full_body', 'portfolio'},
    'photographer': {'profile', 'portfolio', 'exclusive'},
    'videomaker': {'profile', 'still'},
    'agency': {'logo', 'cover'},
    'client': set(),
}
MAX_GALLERY_ITEMS = 30
MAX_VIDEO_LINKS = 20

# Fields that must be filled before onboarding can be completed. Everything
# else is optional and can be added later.
REQUIRED_PROFILE_FIELDS = {
    'model': ['country', 'city'],
    'photographer': ['country', 'city'],
    'videomaker': ['country', 'city'],
    'agency': ['agency_name', 'country', 'city', 'agency_type'],
    'client': ['country', 'city'],
}
ROLES_REQUIRING_SPECIALIZATION = {'model', 'photographer', 'videomaker'}


def _onboarding_user(request, *, require_verified_phone=True):
    user = request.user
    if user.role not in PROFILE_MODELS:
        raise PermissionDenied('This account has no registration profile.')
    # Models verify their mobile number or email before any other step can be saved.
    if (
        require_verified_phone
        and user.role in ROLES_REQUIRING_PHONE_VERIFICATION
        and not user.contact_verified
    ):
        raise PermissionDenied('Verify your mobile number or email to continue.')
    return user


@api_view(['GET'])
@permission_classes([AllowAny])
def registration_options(request):
    specializations = {}
    for spec in Specialization.objects.filter(is_active=True):
        specializations.setdefault(spec.role, []).append({'value': spec.slug, 'label': spec.label})
    return Response(
        {
            'specializations': specializations,
            'experience_levels': options.as_options(options.EXPERIENCE_LEVELS),
            'travel_availability': options.as_options(options.TRAVEL_AVAILABILITY),
            'availability_status': options.as_options(options.AVAILABILITY_STATUS),
            'hair_colors': options.as_options(options.HAIR_COLORS),
            'eye_colors': options.as_options(options.EYE_COLORS),
            'clothing_sizes': options.as_options(options.CLOTHING_SIZES),
            'studio_availability': options.as_options(options.STUDIO_AVAILABILITY),
            'agency_types': options.as_options(options.AGENCY_TYPES),
            'agency_boards': options.as_options(options.AGENCY_BOARDS),
            'agency_business_categories': options.as_options(options.AGENCY_BUSINESS_CATEGORIES),
            'business_categories': options.as_options(options.BUSINESS_CATEGORIES),
            'country_codes': sorted(options.COUNTRY_CODES),
        }
    )


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([RegistrationThrottle])
def create_account(request):
    if request.user.is_authenticated:
        return Response(
            {'detail': 'You are already signed in. Log out to create a different account.'},
            status=status.HTTP_409_CONFLICT,
        )
    serializer = RegistrationSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        user = serializer.save()
    except IntegrityError:
        # Two simultaneous submissions with the same email: only one wins.
        raise ValidationError({'email': 'An account with this email address already exists.'})
    login(request, user, backend='django.contrib.auth.backends.ModelBackend')
    body = serialize_onboarding(user)
    # Models choose on the verify step whether their code goes by SMS or email.
    if user.role not in ROLES_REQUIRING_PHONE_VERIFICATION:
        send_verification_email(user)
    return Response(body, status=status.HTTP_201_CREATED)


@api_view(['GET'])
def onboarding_state(request):
    return Response(serialize_onboarding(_onboarding_user(request, require_verified_phone=False)))


@api_view(['PATCH'])
def save_step(request):
    """Saves one onboarding step. Body: {step, profile?, measurements?, display_name?}."""
    user = _onboarding_user(request)
    if user.onboarding_completed_at is None and request.data.get('step') not in ONBOARDING_STEPS:
        raise ValidationError({'step': 'Unknown onboarding step.'})

    profile = PROFILE_MODELS[user.role].objects.get(user=user)
    profile_serializer = PROFILE_SERIALIZERS[user.role](
        profile, data=request.data.get('profile', {}), partial=True
    )
    measurements_serializer = None
    if 'measurements' in request.data:
        if user.role != Role.MODEL:
            raise ValidationError({'measurements': 'Only model profiles have measurements.'})
        measurements_serializer = MeasurementsSerializer(
            user.measurements, data=request.data['measurements'], partial=True
        )

    errors = {}
    if not profile_serializer.is_valid():
        errors['profile'] = profile_serializer.errors
    if measurements_serializer and not measurements_serializer.is_valid():
        errors['measurements'] = measurements_serializer.errors
    display_name = request.data.get('display_name')
    if display_name is not None and len(str(display_name)) > 120:
        errors['display_name'] = ['Use 120 characters or fewer.']
    if errors:
        raise ValidationError(errors)

    with transaction.atomic():
        profile_serializer.save()
        if measurements_serializer:
            measurements_serializer.save()
        update_fields = []
        if display_name is not None:
            user.display_name = str(display_name).strip()
            update_fields.append('display_name')
        if user.onboarding_completed_at is None:
            user.onboarding_step = request.data['step']
            update_fields.append('onboarding_step')
        if update_fields:
            user.save(update_fields=update_fields)
        touch_draft(user)

    return Response(serialize_onboarding(user))


@api_view(['POST'])
def complete_onboarding(request):
    """Checks the required fields and marks onboarding complete. Safe to call twice."""
    user = _onboarding_user(request)
    profile = PROFILE_MODELS[user.role].objects.get(user=user)

    missing = [f for f in REQUIRED_PROFILE_FIELDS[user.role] if not getattr(profile, f)]
    if user.role in ROLES_REQUIRING_SPECIALIZATION and not profile.specializations.exists():
        missing.append('specializations')
    if user.role == Role.CLIENT and profile.client_type == 'company':
        missing += [f for f in ['company_name', 'business_category'] if not getattr(profile, f)]
    if missing:
        return Response(
            {'detail': 'Some required information is missing.', 'missing': missing},
            status=status.HTTP_400_BAD_REQUEST,
        )

    if user.onboarding_completed_at is None:
        user.onboarding_completed_at = timezone.now()
        user.onboarding_step = 'review'
        user.save(update_fields=['onboarding_completed_at', 'onboarding_step'])

    body = serialize_onboarding(user)
    if user.role == Role.AGENCY:
        body['agency_verification_status'] = profile.verification_status
    return Response(body)


# ---------- Media ----------


@api_view(['POST'])
def upload_media(request):
    user = _onboarding_user(request)
    kind = request.data.get('kind')
    if kind not in MEDIA_KINDS[user.role]:
        raise ValidationError({'kind': 'This type of image is not available for your account.'})
    upload = request.FILES.get('image')
    if upload is None:
        raise ValidationError({'image': 'Choose an image to upload.'})

    is_single = kind in MediaItem.SINGLE_KINDS
    if not is_single and user.media.filter(kind=kind).count() >= MAX_GALLERY_ITEMS:
        raise ValidationError({'image': f'You can add up to {MAX_GALLERY_ITEMS} images here.'})

    image = process_upload(upload)
    meta = MediaItemSerializer(data=request.data, partial=True)
    meta.is_valid(raise_exception=True)

    # Files live outside the database transaction, so: a replaced image's file is
    # deleted only after the commit, and a new file is deleted if the insert fails.
    item = MediaItem(user=user, kind=kind, **meta.validated_data)
    try:
        with transaction.atomic():
            if is_single:
                for old in user.media.filter(kind=kind):
                    old.delete()
                    # Kept if the published profile still shows it.
                    release_file(old.image.name)
            last = user.media.filter(kind=kind).aggregate(m=Max('position'))['m']
            item.position = 0 if last is None else last + 1
            item.image.save(image.name, image, save=False)
            item.save()
            touch_draft(user)
    except Exception:
        if item.image:
            item.image.delete(save=False)
        raise
    return Response(MediaItemSerializer(item).data, status=status.HTTP_201_CREATED)


@api_view(['PATCH', 'DELETE'])
def media_item(request, item_id):
    item = get_object_or_404(MediaItem, pk=item_id, user=request.user)
    if request.method == 'DELETE':
        with transaction.atomic():
            item.delete()
            # The file stays while the published profile still shows it.
            release_file(item.image.name)
            release_file(item.video)
            touch_draft(request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)
    serializer = MediaItemSerializer(item, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        if serializer.validated_data.get('is_main'):
            request.user.media.filter(kind=item.kind).exclude(pk=item.pk).update(is_main=False)
        serializer.save()
        touch_draft(request.user)
    return Response(serializer.data)


@api_view(['GET'])
def media_file(request, item_id):
    """An uploaded image, for its owner only. Draft and private images have no
    public URL; published ones are served by dashboard.views.public_media."""
    item = get_object_or_404(MediaItem, pk=item_id, user=request.user)
    return serve_stored_image(item.image.name, public=False)


@api_view(['POST'])
def reorder_media(request):
    """Body: {kind, ids: [...]} in the new order. Ids must be exactly the user's items of that kind."""
    kind = request.data.get('kind')
    ids = [str(i) for i in request.data.get('ids', [])]
    items = {str(m.pk): m for m in request.user.media.filter(kind=kind)}
    if sorted(ids) != sorted(items):
        raise ValidationError({'ids': 'The list of images is out of date. Reload and try again.'})
    with transaction.atomic():
        for position, item_id in enumerate(ids):
            items[item_id].position = position
            items[item_id].save(update_fields=['position'])
        touch_draft(request.user)
    return Response(MediaItemSerializer(request.user.media.filter(kind=kind), many=True).data)


@api_view(['POST'])
def add_video(request):
    user = _onboarding_user(request)
    if user.role != Role.VIDEOMAKER:
        raise PermissionDenied('Only videomaker profiles have video links.')
    if user.videos.count() >= MAX_VIDEO_LINKS:
        raise ValidationError({'url': f'You can add up to {MAX_VIDEO_LINKS} videos.'})
    serializer = VideoLinkSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    host = urlparse(serializer.validated_data['url']).hostname
    last = user.videos.aggregate(m=Max('position'))['m']
    video = serializer.save(
        user=user, platform=options.VIDEO_HOSTS[host], position=0 if last is None else last + 1
    )
    return Response(VideoLinkSerializer(video).data, status=status.HTTP_201_CREATED)


@api_view(['DELETE'])
def delete_video(request, video_id):
    get_object_or_404(VideoLink, pk=video_id, user=request.user).delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


# ---------- Agency invitations ----------


def _inviting_agency(request):
    """The agency account itself (also while it is still registering), or a team
    member allowed to manage talent (agency.permissions)."""
    if request.user.role == Role.AGENCY:
        return request.user
    if request.user.role == Role.STAFF:
        from agency import permissions as agency_perms  # agency imports profiles

        ws = agency_perms.workspace(request)
        ws.require(agency_perms.TALENT_VIEW if request.method == 'GET' else agency_perms.TALENT_MANAGE)
        return ws.agency
    raise PermissionDenied('Only agency accounts can invite talent.')


@api_view(['GET', 'POST'])
def agency_invitations(request):
    agency = _inviting_agency(request)
    if request.method == 'GET':
        return Response(InvitationSerializer(agency.sent_invitations.all(), many=True).data)
    serializer = InvitationSerializer(data=request.data, context={'request': request, 'agency': agency})
    serializer.is_valid(raise_exception=True)
    try:
        invitation = serializer.save(agency=agency)
    except IntegrityError:
        raise ValidationError({'email': 'There is already a pending invitation for this email.'})
    # TODO(agency module): email the invitee. Until then they see it after signing in.
    return Response(InvitationSerializer(invitation).data, status=status.HTTP_201_CREATED)


@api_view(['GET'])
def my_invitations(request):
    pending = AgencyInvitation.objects.filter(
        email__iexact=request.user.email, status=AgencyInvitation.Status.PENDING
    )
    return Response(InvitationSerializer(pending, many=True).data)


@api_view(['POST'])
def respond_to_invitation(request, invitation_id):
    """The invitee accepts or declines. Requires a verified email, so nobody can
    accept an invitation meant for an address they don't control."""
    invitation = get_object_or_404(
        AgencyInvitation,
        pk=invitation_id,
        email__iexact=request.user.email,
        status=AgencyInvitation.Status.PENDING,
    )
    if not request.user.email_verified:
        raise PermissionDenied('Verify your email address before responding to invitations.')
    if request.user.role != invitation.invited_role:
        raise PermissionDenied('This invitation is for a different type of account.')
    accept = request.data.get('accept')
    if not isinstance(accept, bool):
        raise ValidationError({'accept': 'Send true to accept or false to decline.'})
    invitation.status = AgencyInvitation.Status.ACCEPTED if accept else AgencyInvitation.Status.DECLINED
    invitation.invitee = request.user
    invitation.responded_at = timezone.now()
    invitation.save(update_fields=['status', 'invitee', 'responded_at'])
    return Response(InvitationSerializer(invitation).data)
