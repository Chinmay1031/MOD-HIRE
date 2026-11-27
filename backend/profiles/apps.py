from django.apps import AppConfig
from django.db.models.signals import post_migrate


def seed_specializations(sender, **kwargs):
    """Adds any default specialization that doesn't exist yet. Never re-enables
    or renames rows an admin has changed."""
    from .models import Specialization
    from .options import DEFAULT_SPECIALIZATIONS

    for role, pairs in DEFAULT_SPECIALIZATIONS.items():
        for position, (slug, label) in enumerate(pairs):
            Specialization.objects.get_or_create(
                role=role, slug=slug, defaults={'label': label, 'position': position}
            )


class ProfilesConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'profiles'

    def ready(self):
        post_migrate.connect(seed_specializations, sender=self)
