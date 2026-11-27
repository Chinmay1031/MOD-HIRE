"""Email verification links, signed so they can't be forged or reused for another address."""
from django.conf import settings
from django.core import signing
from django.core.mail import send_mail

SALT = 'accounts.email-verification'
MAX_AGE_SECONDS = 3 * 24 * 60 * 60


def make_token(user) -> str:
    return signing.dumps({'uid': str(user.pk), 'email': user.email}, salt=SALT)


def read_token(token: str) -> dict:
    """Returns the payload, or raises signing.BadSignature / SignatureExpired."""
    return signing.loads(token, salt=SALT, max_age=MAX_AGE_SECONDS)


def send_verification_email(user) -> None:
    link = f'{settings.FRONTEND_URL}/register/verify?token={make_token(user)}'
    send_mail(
        subject='Verify your HIRE.MOD email address',
        message=(
            f'Hello {user.first_name or ""},\n\n'
            f'Please confirm your email address to activate your HIRE.MOD account:\n\n'
            f'{link}\n\n'
            'The link is valid for 3 days. If you did not create this account, '
            'you can ignore this email.\n'
        ),
        from_email=None,
        recipient_list=[user.email],
    )
