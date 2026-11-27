from rest_framework import serializers

from .models import LegalDocumentVersion


class VersionSerializer(serializers.ModelSerializer):
    slug = serializers.CharField(source='document.slug')
    title = serializers.CharField(source='document.title')
    summary = serializers.CharField(source='document.summary')

    class Meta:
        model = LegalDocumentVersion
        fields = ['slug', 'title', 'summary', 'version', 'status', 'effective_at', 'updated_at', 'body']
