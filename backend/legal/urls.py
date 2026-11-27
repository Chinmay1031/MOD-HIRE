from django.urls import path

from . import views

urlpatterns = [
    path('legal/', views.document_list, name='legal-documents'),
    path('legal/consents/', views.my_consents, name='legal-consents'),
    path('legal/<slug:slug>/', views.document_detail, name='legal-document'),
]
