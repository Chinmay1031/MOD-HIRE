from django.urls import path

from . import views

urlpatterns = [
    path('home/', views.home, name='community-home'),
    path('community/options/', views.content_options, name='community-options'),
    path('news/live/', views.live_news, name='community-live-news'),
    path('news/', views.news_list, name='community-news'),
    path('news/<uuid:news_id>/', views.news_detail, name='community-news-detail'),
    path('news/<uuid:news_id>/cover/', views.news_cover, name='community-news-cover'),
    path('events/calendar/', views.event_calendar, name='community-event-calendar'),
    path('events/', views.event_list, name='community-events'),
    path('events/<uuid:event_id>/', views.event_detail, name='community-event-detail'),
    path('events/<uuid:event_id>/image/', views.event_image, name='community-event-image'),
    path('jobs/', views.job_list, name='community-jobs'),
    path('jobs/mine/', views.my_jobs, name='community-my-jobs'),
    path('jobs/<uuid:job_id>/', views.job_detail, name='community-job-detail'),
]
