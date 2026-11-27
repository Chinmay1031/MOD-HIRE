from pathlib import Path

from django.db import migrations

SOURCE = Path(__file__).resolve().parent.parent / 'content' / 'privacy-0.1.md'

TITLES = {
    'terms': 'Terms of Service',
    'privacy': 'Privacy Policy & GDPR',
    'cookies': 'Cookie Policy',
    'copyright': 'Copyright & Image Rights',
    'model-release': 'Model Release & Image Authorization',
    'nsfw': 'Nudity & NSFW Content Regulations',
    'contracts': 'Professional Contracts & Digital Signatures',
    'payments': 'Payments, Commissions & Financial Agreements',
    'disputes': 'Disputes, Refunds & Content Reporting',
}

PLACEHOLDER = (
    '## Missing content — needs review\n\n'
    'The text of this document has not been added yet. It must be copied unchanged from the '
    'official HIRE.MOD legal document and approved before publication.\n'
)

# Markers of the earlier Italian text, only used to find rows to replace.
OLD_PLACEHOLDER = 'Contenuto mancante'
OLD_PRIVACY_HEADING = '## 02 · Informativa sul trattamento'


def to_english(apps, schema_editor):
    """Databases migrated before the switch to English: titles, the empty
    placeholders and the privacy draft. Only drafts are touched."""
    Document = apps.get_model('legal', 'LegalDocument')
    Version = apps.get_model('legal', 'LegalDocumentVersion')
    for slug, title in TITLES.items():
        Document.objects.filter(slug=slug).update(title=title)
    drafts = Version.objects.filter(status='draft')
    for draft in drafts.filter(body__contains=OLD_PLACEHOLDER):
        draft.body = PLACEHOLDER
        draft.save(update_fields=['body'])
    for draft in drafts.filter(document__slug='privacy', body__contains=OLD_PRIVACY_HEADING):
        draft.body = SOURCE.read_text(encoding='utf-8')
        draft.change_note = (
            'English translation of Privacy_Immagini_Accordi_Bozza.html (draft 0.1, 31 October 2026). '
            'Translation not yet reviewed by a lawyer.'
        )
        draft.save(update_fields=['body', 'change_note'])


class Migration(migrations.Migration):
    dependencies = [('legal', '0004_english_labels')]
    operations = [migrations.RunPython(to_english, migrations.RunPython.noop)]
