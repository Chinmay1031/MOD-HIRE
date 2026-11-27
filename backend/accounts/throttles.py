from rest_framework.throttling import SimpleRateThrottle


class _PerUserOrIpThrottle(SimpleRateThrottle):
    def get_cache_key(self, request, view):
        ident = request.user.pk if request.user.is_authenticated else self.get_ident(request)
        return self.cache_format % {'scope': self.scope, 'ident': ident}


class RegistrationThrottle(_PerUserOrIpThrottle):
    """Limits account creation attempts (rate in settings: 'registration')."""

    scope = 'registration'


class VerificationThrottle(_PerUserOrIpThrottle):
    """Limits verification-email checks and resends (rate in settings: 'verification')."""

    scope = 'verification'


class SmsSendThrottle(_PerUserOrIpThrottle):
    """Limits how many SMS codes one account can request (rate: 'sms_send')."""

    scope = 'sms_send'


class SmsVerifyThrottle(_PerUserOrIpThrottle):
    """Limits code guesses across all codes (rate: 'sms_verify')."""

    scope = 'sms_verify'


class PasswordResetThrottle(SimpleRateThrottle):
    """Limits "send me a reset link" requests per IP address (rate: 'password_reset')."""

    scope = 'password_reset'

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': self.scope, 'ident': self.get_ident(request)}


class LoginThrottle(SimpleRateThrottle):
    """Limits login attempts per IP address (rate: 'login')."""

    scope = 'login'

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': self.scope, 'ident': self.get_ident(request)}
