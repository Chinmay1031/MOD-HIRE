from pathlib import Path

from django.db import migrations

SOURCE = Path(__file__).resolve().parent.parent / 'content' / 'privacy-0.1.md'
PLACEHOLDER_MARKER = 'Missing content — needs review'
CHANGE_NOTE = (
    'English translation of Privacy_Immagini_Accordi_Bozza.html (draft 0.1, 31 October 2026). '
    'Translation not yet reviewed by a lawyer.'
)


def load(apps, schema_editor):
    """Puts the supplied privacy draft (Privacy_Immagini_Accordi_Bozza.html,
    draft 0.1 of 31 October 2026, in its English translation) into the privacy
    draft. Still a draft: nothing becomes public."""
    Version = apps.get_model('legal', 'LegalDocumentVersion')
    draft = Version.objects.filter(document__slug='privacy', version='0.1', status='draft').first()
    if draft and PLACEHOLDER_MARKER in draft.body:
        draft.body = SOURCE.read_text(encoding='utf-8')
        draft.change_note = CHANGE_NOTE
        draft.save(update_fields=['body', 'change_note'])


class Migration(migrations.Migration):
    dependencies = [('legal', '0002_seed_documents')]
    operations = [migrations.RunPython(load, migrations.RunPython.noop)]
