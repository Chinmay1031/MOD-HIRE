"""
Sending SMS. Pick a backend with the SMS_BACKEND setting:

  accounts.sms.ConsoleBackend  (default) prints messages to the server log
  accounts.sms.LocmemBackend   keeps them in `outbox` (tests)
  accounts.sms.TwilioBackend   sends through Twilio's REST API; needs
                               TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and
                               TWILIO_FROM_NUMBER
"""
import base64
import json
import logging
import sys
from urllib import error, parse, request

from django.conf import settings
from django.utils.module_loading import import_string

logger = logging.getLogger(__name__)

# Messages "sent" by LocmemBackend: list of (to, body).
outbox: list[tuple[str, str]] = []


class SmsError(Exception):
    """The provider refused or could not be reached."""


class ConsoleBackend:
    def send(self, to: str, body: str) -> None:
        sys.stdout.write(f'\n--- SMS to {to} ---\n{body}\n' + '-' * 40 + '\n')
        sys.stdout.flush()


class LocmemBackend:
    def send(self, to: str, body: str) -> None:
        outbox.append((to, body))


class TwilioBackend:
    def send(self, to: str, body: str) -> None:
        sid = settings.TWILIO_ACCOUNT_SID
        token = settings.TWILIO_AUTH_TOKEN
        sender = settings.TWILIO_FROM_NUMBER
        if not (sid and token and sender):
            raise SmsError('Twilio is not configured.')
        req = request.Request(
            f'https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json',
            data=parse.urlencode({'To': to, 'From': sender, 'Body': body}).encode(),
            headers={'Authorization': 'Basic ' + base64.b64encode(f'{sid}:{token}'.encode()).decode()},
            method='POST',
        )
        try:
            with request.urlopen(req, timeout=15) as res:
                json.load(res)
        except error.HTTPError as exc:
            # Log the provider's reason; never include the message body (it holds the code).
            logger.warning('Twilio refused an SMS to %s: %s', to[:-4] + '****', exc.read()[:300])
            raise SmsError('The SMS provider refused the message.') from exc
        except (error.URLError, TimeoutError) as exc:
            raise SmsError('The SMS provider could not be reached.') from exc


def send_sms(to: str, body: str) -> None:
    import_string(settings.SMS_BACKEND)().send(to, body)
