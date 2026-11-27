from django.core.management.base import BaseCommand

from community.newsfeed import sync


class Command(BaseCommand):
    help = 'Fetch live fashion headlines once. Schedule every 3 minutes: */3 * * * *'

    def handle(self, *args, **options):
        run = sync()
        self.stdout.write(
            f'{run.get_status_display()}: {run.new_articles} new, {run.sources_ok} ok, '
            f'{run.sources_failed} failed, {run.sources_skipped} not due'
        )
        if run.message:
            self.stdout.write(run.message)
