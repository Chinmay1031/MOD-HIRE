from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError

from legal.models import LegalDocumentVersion, VersionStatus, unfilled_fields


class Command(BaseCommand):
    help = (
        'Approve and publish one legal document version, e.g. `approve_legal_version privacy 0.1`. '
        'Text with unfilled template fields ([EMAIL], [____]) is refused unless --allow-unfilled is given.'
    )

    def add_arguments(self, parser):
        parser.add_argument('slug')
        parser.add_argument('version')
        parser.add_argument('--approved-by', help='Email of the account recorded as approver.')
        parser.add_argument('--allow-unfilled', action='store_true', help='Publish even though template fields are empty.')

    def handle(self, slug, version, approved_by=None, allow_unfilled=False, **options):
        try:
            draft = LegalDocumentVersion.objects.get(document__slug=slug, version=version)
        except LegalDocumentVersion.DoesNotExist:
            raise CommandError(f'No version {version} of "{slug}".')
        if draft.status == VersionStatus.APPROVED:
            self.stdout.write(f'{slug} v{version} is already published.')
            return

        approver = None
        if approved_by:
            approver = get_user_model().objects.filter(email__iexact=approved_by).first()
            if approver is None:
                raise CommandError(f'No account with email {approved_by}.')

        blanks = unfilled_fields(draft.body)
        if blanks:
            self.stdout.write(self.style.WARNING(f'{len(blanks)} unfilled fields will be visible to everyone:'))
            for blank in blanks:
                self.stdout.write(f'  {blank}')
        try:
            draft.approve(approver, allow_unfilled=allow_unfilled)
        except ValidationError as err:
            raise CommandError(f'{err.messages[0]} Add --allow-unfilled to publish anyway.')
        self.stdout.write(self.style.SUCCESS(f'Published {slug} v{version} (effective {draft.effective_at:%Y-%m-%d %H:%M} UTC).'))
