import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from community.newsfeed import sync


class Command(BaseCommand):
    help = 'Keep live fashion news fresh: runs the aggregator every N seconds (for hosts without cron).'

    def add_arguments(self, parser):
        parser.add_argument('--interval', type=int, default=180, help='Seconds between runs (default 180).')

    def handle(self, *args, interval, **options):
        self.stdout.write(f'News worker started; syncing every {interval} s. Ctrl+C to stop.')
        while True:
            started = time.monotonic()
            try:
                run = sync()
                self.stdout.write(f'{run.started_at:%H:%M:%S} {run.status}: {run.new_articles} new, {run.sources_failed} failed')
            except Exception as err:  # keep the worker alive; the next run retries
                self.stderr.write(f'Sync crashed: {err}')
            finally:
                close_old_connections()
            time.sleep(max(5, interval - (time.monotonic() - started)))
