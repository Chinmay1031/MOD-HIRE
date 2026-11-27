from django.db import migrations, models

# The old single answer becomes a one-item list; "location-only" is now "outside-locations".
RENAMED = {'location-only': 'outside-locations'}


def to_list(apps, schema_editor):
    Profile = apps.get_model('profiles', 'PhotographerProfile')
    for profile in Profile.objects.exclude(studio_availability_old=''):
        value = profile.studio_availability_old
        profile.studio_availability = [RENAMED.get(value, value)]
        profile.save(update_fields=['studio_availability'])


def to_single(apps, schema_editor):
    Profile = apps.get_model('profiles', 'PhotographerProfile')
    back = {new: old for old, new in RENAMED.items()}
    for profile in Profile.objects.all():
        first = (profile.studio_availability or [''])[0]
        profile.studio_availability_old = back.get(first, first)
        profile.save(update_fields=['studio_availability_old'])


class Migration(migrations.Migration):
    dependencies = [('profiles', '0004_modelprofile_second_nationality')]

    operations = [
        migrations.RenameField('photographerprofile', 'studio_availability', 'studio_availability_old'),
        migrations.AddField('photographerprofile', 'studio_availability', models.JSONField(blank=True, default=list)),
        migrations.RunPython(to_list, to_single),
        migrations.RemoveField('photographerprofile', 'studio_availability_old'),
    ]
