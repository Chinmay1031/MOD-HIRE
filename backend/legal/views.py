"""
Public Legal Center API. Anyone can read approved documents; drafts are only
returned to staff who ask for a preview, so nothing unapproved is published.
"""
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from accounts.models import Consent

from . import consents
from .models import LegalDocument, VersionStatus
from .serializers import VersionSerializer


@api_view(['GET'])
@permission_classes([AllowAny])
def document_list(request):
    now = timezone.now()
    documents = []
    for document in LegalDocument.objects.all():
        current = document.current_version(now)
        documents.append({
            'slug': document.slug,
            'title': document.title,
            'summary': document.summary,
            'published': current is not None,
            'version': current.version if current else None,
            'effective_at': current.effective_at if current else None,
        })
    return Response({'documents': documents})


@api_view(['GET'])
@permission_classes([AllowAny])
def document_detail(request, slug):
    document = get_object_or_404(LegalDocument, slug=slug)
    if request.query_params.get('preview') == 'draft':
        # Unapproved text: staff only, and never cached.
        if not (request.user.is_authenticated and request.user.is_staff):
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        version = document.versions.filter(status=VersionStatus.DRAFT).order_by('-created_at').first()
        if version is None:
            return Response({'detail': 'No draft.'}, status=status.HTTP_404_NOT_FOUND)
        response = Response({**VersionSerializer(version).data, 'preview': True})
        response['Cache-Control'] = 'private, no-store'
        return response

    version = document.current_version()
    if version is None:
        return Response({'detail': 'Not published yet.', 'title': document.title}, status=status.HTTP_404_NOT_FOUND)
    return Response({**VersionSerializer(version).data, 'preview': False})


@api_view(['GET', 'POST'])
def my_consents(request):
    """GET: the signed-in user's current consents and what needs re-accepting.
    POST {kind, granted}: records a new consent row (history is kept)."""
    if request.method == 'POST':
        kind = request.data.get('kind')
        granted = request.data.get('granted')
        if kind not in Consent.Kind.values:
            raise ValidationError({'kind': 'Unknown consent.'})
        if not isinstance(granted, bool):
            raise ValidationError({'granted': 'Send true or false.'})
        if kind in consents.REQUIRED and not granted:
            raise ValidationError({'granted': 'Terms and privacy can’t be withdrawn here; request account deletion instead.'})
        consents.record(request.user, kind, granted)

    latest = consents.latest_by_kind(request.user)
    return Response({
        'consents': {
            kind: {
                'granted': c.granted,
                'document_version': c.document_version,
                'recorded_at': c.recorded_at,
            }
            for kind, c in latest.items()
        },
        'pending': consents.pending_acceptance(request.user),
    })
