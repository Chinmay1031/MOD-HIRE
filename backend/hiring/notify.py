"""
Tell participants when it's their turn. Emails go through Django's email
settings (printed to the console until a provider is configured). The
interface also shows "action needed" on the applications themselves.
"""
import logging

from django.conf import settings
from django.core.mail import send_mail

log = logging.getLogger(__name__)


def _name(user):
    return user.display_name or user.first_name or 'there'


def _send(user, subject, lines, path):
    body = f'Hello {_name(user)},\n\n' + '\n'.join(lines) + f'\n\n{settings.FRONTEND_URL}{path}\n'
    try:
        send_mail(subject=subject, message=body, from_email=None, recipient_list=[user.email])
    except OSError:  # never let a mail failure undo a negotiation step
        log.exception('Could not send the hiring notification to %s', user.pk)


def to_poster(app):
    """The professional acted: the poster may need to answer."""
    from .models import Application

    job = app.job
    S = Application.Status
    who = _name(app.professional)
    if app.status == S.REQUESTED:
        lines = [f'{who} asked for {app.current_price} {job.currency} for “{job.title}”.',
                 'You can accept, make a counteroffer, or turn the request down.']
    elif app.status == S.AGREED:
        lines = [f'{who} agreed to {app.agreed_price} {job.currency} for “{job.title}”.',
                 'They are not hired yet: confirm them, or add them to the waiting list.']
    elif app.status == S.DECLINED:
        lines = [f'{who} declined your offer for “{job.title}”.']
    else:
        return
    _send(job.posted_by, f'HIRE.MOD: update on “{job.title}”', lines, f'/work/{job.pk}/candidates')


def to_professional(app):
    """The poster acted: the professional may need to answer, or was hired."""
    from .models import Application

    job = app.job
    S = Application.Status
    if app.status == S.INVITED:
        lines = [f'You’ve been invited to “{job.title}”.', 'You can accept the offered price, negotiate, or decline.']
    elif app.status == S.COUNTERED:
        final = app.client_counteroffers >= Application.MAX_CLIENT_COUNTEROFFERS
        lines = [f'New {"final " if final else ""}offer for “{job.title}”: {app.current_price} {job.currency}.',
                 'This is the final offer: accept or decline.' if final else 'You can accept, negotiate or decline.']
    elif app.status == S.HIRED:
        lines = [f'You’ve been hired for “{job.title}” at {app.agreed_price} {job.currency}.',
                 'The booking is confirmed on your HIRE.MOD homepage.']
    elif app.status == S.NOT_SELECTED:
        lines = [f'You were not selected for “{job.title}”. Thank you for applying.']
    else:
        return  # waiting list and price agreements don't promise anything
    _send(app.professional, f'HIRE.MOD: “{job.title}”', lines, f'/work/{job.pk}')
