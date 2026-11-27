from django.db import migrations

# Fixed structure of the Legal Center. Titles only: the text must come from the
# official HIRE.MOD legal document, so each starts as an unapprovable draft.
DOCUMENTS = [
    ('terms', 'Terms of Service'),
    ('privacy', 'Privacy Policy & GDPR'),
    ('cookies', 'Cookie Policy'),
    ('copyright', 'Copyright & Image Rights'),
    ('model-release', 'Model Release & Image Authorization'),
    ('nsfw', 'Nudity & NSFW Content Regulations'),
    ('contracts', 'Professional Contracts & Digital Signatures'),
    ('payments', 'Payments, Commissions & Financial Agreements'),
    ('disputes', 'Disputes, Refunds & Content Reporting'),
]

PLACEHOLDER = (
    '## Missing content — needs review\n\n'
    'The text of this document has not been added yet. It must be copied unchanged from the '
    'official HIRE.MOD legal document and approved before publication.\n'
)


def seed(apps, schema_editor):
    Document = apps.get_model('legal', 'LegalDocument')
    Version = apps.get_model('legal', 'LegalDocumentVersion')
    for position, (slug, title) in enumerate(DOCUMENTS, start=1):
        document, _ = Document.objects.get_or_create(slug=slug, defaults={'title': title, 'position': position})
        if not Version.objects.filter(document=document).exists():
            Version.objects.create(document=document, version='0.1', body=PLACEHOLDER, status='draft')


class Migration(migrations.Migration):
    dependencies = [('legal', '0001_initial')]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
