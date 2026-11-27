"""
Sign-ins for team members.

The agency invites a member by email. That creates an account with role
`staff` and no usable password, linked to the member, and emails a signed
link (valid 7 days). Opening it lets the member choose a password; they are
then signed in and land on their role's workspace. Deactivating or removing
the member switches the account off, which also ends its sessions.
"""
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing
from django.core.mail import send_mail
from django.db import transaction
from django.utils import timezone

from accounts.models import Role

SALT = 'agency.team-invite'
MAX_AGE_SECONDS = 7 * 24 * 60 * 60

User = get_user_model()


class InviteError(Exception):
    pass


def make_token(member):
    return signing.dumps({'mid': str(member.pk), 'uid': str(member.user_id)}, salt=SALT)


def read_token(token):
    """The member the link is for, or InviteError."""
    from .models import TeamMember

    try:
        payload = signing.loads(token, salt=SALT, max_age=MAX_AGE_SECONDS)
    except signing.SignatureExpired:
        raise InviteError('This invitation link has expired. Ask your agency to send a new one.')
    except signing.BadSignature:
        raise InviteError('This invitation link is not valid.')
    member = (
        TeamMember.objects.select_related('user', 'agency', 'agency__agencyprofile')
        .filter(pk=payload.get('mid'), user_id=payload.get('uid'), is_active=True)
        .first()
    )
    if member is None or member.user is None:
        raise InviteError('This invitation is no longer valid.')
    if member.user.onboarding_completed_at is not None:
        raise InviteError('This invitation has already been used. Log in with your email and password.')
    return member


def agency_name(agency):
    profile = getattr(agency, 'agencyprofile', None)
    return (profile.agency_name if profile else '') or agency.first_name or 'your agency'


def invite(member):
    """Create (or reuse) the member's account and email the link."""
    email = (member.email or '').strip().lower()
    if not email:
        raise InviteError('Add an email address for this member first.')
    if not member.is_active:
        raise InviteError('Reactivate this member before inviting them.')
    with transaction.atomic():
        user = member.user
        if user is not None and user.onboarding_completed_at is not None:
            raise InviteError('This member already has access.')
        clash = User.objects.filter(email__iexact=email)
        if user is not None:
            clash = clash.exclude(pk=user.pk)
        if clash.exists():
            raise InviteError(
                'This email address already has a HIRE.MOD account. Team sign-ins need their own address.'
            )
        if user is None:
            user = User.objects.create_user(email=email, password=None, role=Role.STAFF, first_name=member.name[:150])
            member.user = user
        else:
            user.email = email
            user.first_name = member.name[:150]
            user.is_active = True
            user.save(update_fields=['email', 'first_name', 'is_active'])
        member.invited_at = timezone.now()
        member.save(update_fields=['user', 'invited_at'])
    link = f'{settings.FRONTEND_URL}/team/join?token={make_token(member)}'
    send_mail(
        subject=f'You’ve been invited to {agency_name(member.agency)} on HIRE.MOD',
        message=(
            f'Hello {member.name},\n\n'
            f'{agency_name(member.agency)} has given you access to its HIRE.MOD workspace.\n'
            f'Choose a password to sign in:\n\n{link}\n\n'
            'The link is valid for 7 days. If you were not expecting this, you can ignore this email.\n'
        ),
        from_email=None,
        recipient_list=[email],
    )
    return member


def set_active(member, active):
    """Keep the account in step with the member: an inactive member can't sign in."""
    if member.user_id is not None and member.user.is_active != active:
        member.user.is_active = active
        member.user.save(update_fields=['is_active'])


def revoke(member):
    """Remove the sign-in entirely (the member record stays)."""
    user = member.user
    if user is None:
        return
    member.user = None
    member.invited_at = None
    member.save(update_fields=['user', 'invited_at'])
    if user.role == Role.STAFF:
        user.delete()


def accept(member, password):
    user = member.user
    user.set_password(password)
    now = timezone.now()
    user.email_verified_at = user.email_verified_at or now  # the link proved the address
    user.onboarding_completed_at = now
    user.save(update_fields=['password', 'email_verified_at', 'onboarding_completed_at'])
    return user
