from django.contrib.auth import authenticate, get_user_model, login, logout, password_validation
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core import signing
from django.utils import timezone
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .models import ROLES_REQUIRING_PHONE_VERIFICATION, ROLES_WITH_VERIFIED_PROFILE_PHONE, PhoneVerificationCode, Role
from .phone import (
    RESEND_COOLDOWN,
    CodeError,
    check_code,
    mask_phone,
    normalize_phone,
    seconds_until_resend,
    send_code,
)
from .sms import SmsError
from . import password_reset
from .throttles import LoginThrottle, PasswordResetThrottle, SmsSendThrottle, SmsVerifyThrottle, VerificationThrottle
from .verification import read_token, send_verification_email


def account_summary(user):
    """What the signed-in user may see about their own account."""
    return {
        'id': str(user.pk),
        'email': user.email,
        'role': user.role,
        'first_name': user.first_name,
        'last_name': user.last_name,
        'display_name': user.display_name,
        'phone': mask_phone(user.phone) if user.phone else '',
        'phone_verified': user.phone_verified,
        'contact_verified': user.contact_verified,
        'phone_verification_required': user.role in ROLES_REQUIRING_PHONE_VERIFICATION,
        'email_verified': user.email_verified,
        'onboarding_completed': user.onboarding_completed_at is not None,
        # Agencies are greeted by their company name on the homepage.
        'agency_name': _agency_name(user),
        'agency_logo': _agency_logo(user),
    }


def _agency_of(user):
    """The agency account a user belongs to: itself, or the agency of a team member."""
    if user.role == Role.AGENCY:
        return user
    if user.role == Role.STAFF:
        membership = getattr(user, 'team_membership', None)
        return membership.agency if membership is not None else None
    return None


def _agency_name(user):
    agency = _agency_of(user)
    profile = getattr(agency, 'agencyprofile', None) if agency is not None else None
    return profile.agency_name if profile else ''


def _agency_logo(user):
    """The agency's own logo (owner-only URL), shown beside its name on the homepage."""
    if user.role != Role.AGENCY:
        return ''
    from profiles.serializers import MediaItemSerializer  # profiles imports accounts

    logo = user.media.filter(kind='logo').first()
    return MediaItemSerializer().get_url(logo) if logo else ''


@api_view(['GET'])
@permission_classes([AllowAny])
@ensure_csrf_cookie
def csrf(request):
    """Sets the CSRF cookie the SPA echoes back on every write."""
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([LoginThrottle])
def sign_in(request):
    email = str(request.data.get('email', '')).strip().lower()
    password = request.data.get('password', '')
    if not email or not password:
        raise ValidationError({'detail': 'Enter your email and password.'})
    user = authenticate(request, username=email, password=password)
    if user is None:
        # Same message whether the email exists or not.
        return Response({'detail': 'Email or password is incorrect.'}, status=status.HTTP_400_BAD_REQUEST)
    login(request, user)
    return Response(account_summary(user))


@api_view(['GET'])
def me(request):
    return Response(account_summary(request.user))


@api_view(['POST'])
@permission_classes([AllowAny])
def sign_out(request):
    logout(request)
    return Response(status=status.HTTP_204_NO_CONTENT)


# ---------- Verification code (models: by SMS or email) ----------


@api_view(['POST'])
@throttle_classes([SmsSendThrottle])
def send_phone_code(request):
    """{channel: 'sms' | 'email'} (default sms). For sms, an optional {phone}
    sets or corrects the number before it's verified."""
    user = request.user
    if user.role not in ROLES_REQUIRING_PHONE_VERIFICATION:
        raise PermissionDenied('This account does not use code verification.')
    if user.contact_verified:
        return Response({'contact_verified': True})

    channel = request.data.get('channel') or PhoneVerificationCode.Channel.SMS
    if channel not in PhoneVerificationCode.Channel.values:
        raise ValidationError({'channel': 'Choose text message or email.'})
    by_sms = channel == PhoneVerificationCode.Channel.SMS

    new_phone = request.data.get('phone') if by_sms else None
    if new_phone:
        normalized = normalize_phone(str(new_phone))
        if normalized is None:
            raise ValidationError({'phone': 'Enter the full number with country code, e.g. +39 333 123 4567.'})
        if normalized != user.phone:
            user.phone = normalized
            user.save(update_fields=['phone'])
            profile = getattr(user, f'{user.role}profile', None)
            if user.role in ROLES_WITH_VERIFIED_PROFILE_PHONE and profile is not None:
                profile.phone = normalized
                profile.save(update_fields=['phone'])
            # A new number gets a code straight away, without the resend wait.
            user.phone_codes.filter(used_at__isnull=True).update(used_at=timezone.now())
            user.phone_codes.update(created_at=timezone.now() - RESEND_COOLDOWN)

    if by_sms and not user.phone:
        raise ValidationError({'phone': 'Add your mobile number to receive a code.'})
    last = user.phone_codes.first()
    # Switching channel (e.g. the text didn't arrive) sends straight away;
    # the hourly send throttle still applies.
    wait = seconds_until_resend(user) if last is None or last.channel == channel else 0
    if wait:
        return Response(
            {'detail': f'Please wait {wait} seconds before requesting a new code.', 'resend_in': wait},
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )
    try:
        send_code(user, channel)
    except (SmsError, OSError):
        # OSError covers SMTP failures (smtplib.SMTPException subclasses it).
        how = 'text message' if by_sms else 'email'
        return Response(
            {'detail': f'We could not send the {how}. Please try again in a moment.'},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    return Response(
        {
            'channel': channel,
            'sent_to': mask_phone(user.phone) if by_sms else user.email,
            'resend_in': seconds_until_resend(user),
        }
    )


@api_view(['POST'])
@throttle_classes([SmsVerifyThrottle])
def verify_phone_code(request):
    """Verifies the number or email the last code went to. On success the
    session ends: the user signs in again on the login page."""
    user = request.user
    if user.role not in ROLES_REQUIRING_PHONE_VERIFICATION:
        raise PermissionDenied('This account does not use code verification.')
    channel = None
    if not user.contact_verified:
        try:
            record = check_code(user, str(request.data.get('code', '')))
        except CodeError as exc:
            raise ValidationError({'code': str(exc)})
        channel = record.channel
        if channel == PhoneVerificationCode.Channel.EMAIL:
            user.email_verified_at = timezone.now()
            user.save(update_fields=['email_verified_at'])
        else:
            # The same number may be verified on several accounts (one per role).
            user.phone_verified_at = timezone.now()
            user.save(update_fields=['phone_verified_at'])
    logout(request)
    return Response({'contact_verified': True, 'channel': channel})


# ---------- Email verification (non-model roles) ----------


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([VerificationThrottle])
def verify_email(request):
    token = request.data.get('token', '')
    try:
        payload = read_token(token)
    except signing.SignatureExpired:
        return Response({'detail': 'This verification link has expired.'}, status=400)
    except signing.BadSignature:
        return Response({'detail': 'This verification link is not valid.'}, status=400)

    User = get_user_model()
    user = User.objects.filter(pk=payload['uid'], email__iexact=payload['email']).first()
    if user is None:
        return Response({'detail': 'This verification link is not valid.'}, status=400)
    if not user.email_verified:
        user.email_verified_at = timezone.now()
        user.save(update_fields=['email_verified_at'])
    return Response({'email_verified': True})


@api_view(['POST'])
@throttle_classes([VerificationThrottle])
def resend_verification(request):
    if request.user.email_verified:
        return Response({'email_verified': True})
    send_verification_email(request.user)
    return Response({'email_verified': False, 'sent': True})


# ---------- Forgot password (every role) ----------

RESET_SENT = 'If an account exists for this address, we’ve sent it a link to reset the password.'


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([PasswordResetThrottle])
def request_password_reset(request):
    """{email}. The answer is the same whether or not the address has an account."""
    email = str(request.data.get('email', '')).strip()
    if not email or '@' not in email:
        raise ValidationError({'email': 'Enter your email address.'})
    user = password_reset.user_for_email(email)
    if user is not None:
        try:
            password_reset.send_link(user)
        except OSError:
            return Response(
                {'detail': 'We could not send the email. Please try again in a moment.'},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
    return Response({'detail': RESET_SENT})


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([VerificationThrottle])
def confirm_password_reset(request):
    """{uid, token, password?}. Without a password it only checks the link."""
    user = password_reset.user_for_link(str(request.data.get('uid', '')), str(request.data.get('token', '')))
    if user is None:
        return Response(
            {'detail': 'This reset link is not valid or has expired. Ask for a new one.'},
            status=status.HTTP_400_BAD_REQUEST,
        )
    password = request.data.get('password')
    if password is None:
        return Response({'valid': True, 'email': user.email})
    try:
        password_validation.validate_password(str(password), user)
    except DjangoValidationError as exc:
        raise ValidationError({'password': list(exc.messages)})
    user.set_password(str(password))
    user.save(update_fields=['password'])
    # The old password's sessions are invalid from here on; the user logs in again.
    logout(request)
    return Response({'reset': True})

