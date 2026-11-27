"""
Deletes stored images that neither a draft (MediaItem) nor a published profile
(PublishedMedia) refers to. Normal use cleans up as it goes; this catches files
left behind by interrupted requests. Run with --dry-run first.
"""
from django.core.files.storage import default_storage
from django.core.management.base import BaseCommand

from dashboard.models import PublishedMedia
from profiles.models import MediaItem


def stored_files(directory='portfolio'):
    dirs, files = default_storage.listdir(directory) if default_storage.exists(directory) else ([], [])
    for name in files:
        yield f'{directory}/{name}'
    for sub in dirs:
        yield from stored_files(f'{directory}/{sub}')


class Command(BaseCommand):
    help = 'Delete uploaded images that no draft or published profile uses.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true', help='List the files without deleting them.')

    def handle(self, *args, dry_run=False, **options):
        in_use = set(MediaItem.objects.values_list('image', flat=True))
        in_use |= set(PublishedMedia.objects.values_list('file', flat=True))
        orphans = [name for name in stored_files() if name not in in_use]
        for name in orphans:
            self.stdout.write(('Would delete ' if dry_run else 'Deleting ') + name)
            if not dry_run:
                default_storage.delete(name)
        self.stdout.write(self.style.SUCCESS(f'{len(orphans)} unused file(s).'))
