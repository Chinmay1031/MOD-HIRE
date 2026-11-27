from django.urls import path

from . import views

urlpatterns = [
    path('jobs/<uuid:job_id>/apply/', views.apply, name='job-apply'),
    path('jobs/<uuid:job_id>/applications/', views.job_applications, name='job-applications'),
    path('applications/mine/', views.my_applications, name='my-applications'),
    path('applications/<uuid:app_id>/', views.application_detail, name='application-detail'),
    path('applications/<uuid:app_id>/respond/', views.respond, name='application-respond'),
    path('applications/<uuid:app_id>/decide/', views.decide, name='application-decide'),
    path('hire/options/', views.hire_options, name='hire-options'),
    path('hire/professionals/', views.professionals, name='hire-professionals'),
    path('hire/requests/', views.hire_request, name='hire-request'),
    path('hire/overview/', views.work_overview, name='hire-overview'),
    path('hire/bookings/<uuid:booking_id>/payment/', views.record_payment, name='hire-record-payment'),
]
