"""Phone number normalisation and one-time verification codes, sent by SMS or email."""
import hashlib
import hmac
import math
import re
import secrets
from datetime import timedelta

from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone

from .models import PhoneVerificationCode
from .sms import send_sms

E164_RE = re.compile(r'^\+[1-9]\d{7,14}$')

CODE_LENGTH = 6
CODE_TTL = timedelta(minutes=10)
MAX_ATTEMPTS = 5
RESEND_COOLDOWN = timedelta(seconds=60)


def normalize_phone(raw: str) -> str | None:
    """'+39 333 123-4567' → '+393331234567'. Returns None unless it's a full
    international number (country code required)."""
    cleaned = re.sub(r'[\s().\-]', '', raw or '')
    if cleaned.startswith('00'):
        cleaned = '+' + cleaned[2:]
    return cleaned if E164_RE.match(cleaned) else None


def mask_phone(phone: str) -> str:
    return phone[:3] + ' ••• ••• ' + phone[-4:] if len(phone) > 7 else phone


def _hash(code_id: int, code: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), f'{code_id}:{code}'.encode(), hashlib.sha256).hexdigest()


def seconds_until_resend(user) -> int:
    last = user.phone_codes.first()
    if last is None:
        return 0
    remaining = (last.created_at + RESEND_COOLDOWN - timezone.now()).total_seconds()
    return max(0, math.ceil(remaining))


def send_code(user, channel: str = PhoneVerificationCode.Channel.SMS) -> PhoneVerificationCode:
    """Creates a new code (older ones stop working) and sends it by SMS to
    user.phone or by email to user.email."""
    code = ''.join(secrets.choice('0123456789') for _ in range(CODE_LENGTH))
    by_sms = channel == PhoneVerificationCode.Channel.SMS
    user.phone_codes.filter(used_at__isnull=True).update(used_at=timezone.now())
    record = PhoneVerificationCode.objects.create(
        user=user,
        channel=channel,
        phone=user.phone if by_sms else '',
        code_hash='',
        expires_at=timezone.now() + CODE_TTL,
    )
    record.code_hash = _hash(record.pk, code)
    record.save(update_fields=['code_hash'])
    minutes = int(CODE_TTL.total_seconds() // 60)
    if by_sms:
        send_sms(
            user.phone,
            f'Your HIRE.MOD verification code is {code}. It expires in {minutes} minutes. Never share this code.',
        )
    else:
        send_mail(
            subject='Your HIRE.MOD verification code',
            message=(
                f'Hello {user.first_name or ""},\n\n'
                f'Your HIRE.MOD verification code is {code}.\n\n'
                f'It expires in {minutes} minutes. Never share this code. If you did not '
                'create a HIRE.MOD account, you can ignore this email.\n'
            ),
            from_email=None,
            recipient_list=[user.email],
        )
    return record


class CodeError(Exception):
    pass


def check_code(user, code: str) -> PhoneVerificationCode:
    """Returns the code record, or raises CodeError with a user-facing message
    unless `code` is the current, unexpired, unused code (for SMS: sent to the
    user's current number)."""
    record = user.phone_codes.filter(used_at__isnull=True).first()
    if record is None or (record.channel == PhoneVerificationCode.Channel.SMS and record.phone != user.phone):
        raise CodeError('Request a new code to continue.')
    if record.expires_at <= timezone.now():
        raise CodeError('This code has expired. Request a new one.')
    if record.attempts >= MAX_ATTEMPTS:
        raise CodeError('Too many incorrect attempts. Request a new code.')

    record.attempts += 1
    if not hmac.compare_digest(record.code_hash, _hash(record.pk, (code or '').strip())):
        record.save(update_fields=['attempts'])
        left = MAX_ATTEMPTS - record.attempts
        raise CodeError(
            f'That code is not correct. {left} attempt{"s" if left != 1 else ""} left.'
            if left
            else 'Too many incorrect attempts. Request a new code.'
        )
    record.used_at = timezone.now()
    record.save(update_fields=['attempts', 'used_at'])
    return record
