"""
"Forgot password" for every kind of account (models, photographers,
videomakers, agencies, clients, agency team members).

- Asking for a link never reveals whether an address has an account.
- Links use Django's reset tokens: they expire (PASSWORD_RESET_TIMEOUT), and
  stop working as soon as the password changes, so each link works once.
- Inactive accounts, and team members who haven't accepted their invitation
  yet (no usable password), get no link.
- Choosing a new password ends every existing session of that account.
"""
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode

User = get_user_model()


def user_for_email(email):
    user = User.objects.filter(email__iexact=email.strip()).first()
    if user is None or not user.is_active or not user.has_usable_password():
        return None
    return user


def send_link(user):
    uid = urlsafe_base64_encode(force_bytes(user.pk))
    token = default_token_generator.make_token(user)
    link = f'{settings.FRONTEND_URL}/reset-password?uid={uid}&token={token}'
    minutes = settings.PASSWORD_RESET_TIMEOUT // 60
    send_mail(
        subject='Reset your HIRE.MOD password',
        message=(
            f'Hello {user.display_name or user.first_name or ""},\n\n'
            'Someone asked to reset the password of your HIRE.MOD account. '
            'To choose a new password, open this link:\n\n'
            f'{link}\n\n'
            f'The link works once and expires in {minutes} minutes. '
            'If you didn’t ask for this, ignore this email: your password stays the same.\n'
        ),
        from_email=None,
        recipient_list=[user.email],
    )


def user_for_link(uid, token):
    """The account a reset link is for, or None if the link isn't valid (any more)."""
    try:
        pk = force_str(urlsafe_base64_decode(uid))
        user = User.objects.get(pk=pk)
    except (TypeError, ValueError, OverflowError, ValidationError, User.DoesNotExist):
        return None
    if not user.is_active or not default_token_generator.check_token(user, token):
        return None
    return user
