import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { PATHS, publicModelPath, publicPhotographerPath, publicVideographerPath } from '@/routes/paths';
import { StartPage } from '@/pages/Start/StartPage';
import { RegisterPage } from '@/pages/Register/RegisterPage';
import { RegisterFlowPage } from '@/pages/RegisterFlow/RegisterFlowPage';
import { VerifyEmailPage } from '@/pages/VerifyEmail/VerifyEmailPage';
import { LoginPage } from '@/pages/Login/LoginPage';
import { AccountPage } from '@/pages/Account/AccountPage';
import { DashboardPage } from '@/pages/Dashboard/DashboardPage';
import { PublicProfilePage } from '@/pages/PublicProfile/PublicProfilePage';
import { CommunityLayout } from '@/features/community/components/CommunityLayout';
import { HomePage } from '@/pages/Home/HomePage';
import { WorkPage } from '@/pages/Work/WorkPage';
import { JobDetailPage } from '@/pages/Work/JobDetailPage';
import { JobFormPage } from '@/pages/Work/JobFormPage';
import { MyJobsPage } from '@/pages/Work/MyJobsPage';
import { CandidatesPage } from '@/pages/Work/CandidatesPage';
import { MyApplicationsPage } from '@/pages/Work/MyApplicationsPage';
import { FindHirePage } from '@/pages/Hire/FindHirePage';
import { WorkPaymentsPage } from '@/pages/Hire/WorkPaymentsPage';
import { NewsPage } from '@/pages/News/NewsPage';
import { NewsDetailPage } from '@/pages/News/NewsDetailPage';
import { EventsPage } from '@/pages/Events/EventsPage';
import { EventDetailPage } from '@/pages/Events/EventDetailPage';
import { AgencyProfilePage } from '@/pages/Agency/AgencyProfilePage';
import { AgencySummaryPage } from '@/pages/Agency/AgencySummaryPage';
import { HiringPage } from '@/pages/Agency/HiringPage';
import { ManageTeamPage } from '@/pages/Agency/ManageTeamPage';
import { BookingsPage } from '@/pages/Agency/BookingsPage';
import { TalentPage } from '@/pages/Agency/TalentPage';
import { AgencyEventsPage } from '@/pages/Agency/AgencyEventsPage';
import { ProductionsPage } from '@/pages/Agency/ProductionsPage';
import { FinancePage } from '@/pages/Agency/FinancePage';
import { TasksPage } from '@/pages/Agency/TasksPage';
import { MySchedulePage } from '@/pages/Agency/MySchedulePage';
import { TeamJoinPage } from '@/pages/TeamJoin/TeamJoinPage';
import { ForgotPasswordPage, ResetPasswordPage } from '@/pages/PasswordReset/PasswordResetPages';
import { LegalLayout } from '@/features/legal/components/LegalLayout';
import { LegalHomePage } from '@/pages/Legal/LegalHomePage';
import { LegalDocumentPage } from '@/pages/Legal/LegalDocumentPage';

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path={PATHS.start} element={<StartPage />} />
        <Route path={PATHS.register} element={<RegisterPage />} />
        <Route path={PATHS.verifyEmail} element={<VerifyEmailPage />} />
        <Route path={`${PATHS.register}/:role`} element={<RegisterFlowPage />} />
        <Route path={PATHS.login} element={<LoginPage />} />
        <Route path={PATHS.teamJoin} element={<TeamJoinPage />} />
        <Route path={PATHS.forgotPassword} element={<ForgotPasswordPage />} />
        <Route path={PATHS.resetPassword} element={<ResetPasswordPage />} />
        <Route path={PATHS.account} element={<AccountPage />} />
        <Route path={PATHS.dashboard} element={<DashboardPage />} />
        <Route path={`${PATHS.dashboard}/:section`} element={<DashboardPage />} />
        <Route path={publicModelPath(':id')} element={<PublicProfilePage />} />
        <Route path={publicPhotographerPath(':id')} element={<PublicProfilePage />} />
        <Route path={publicVideographerPath(':id')} element={<PublicProfilePage />} />
        {/* Public Legal Center. */}
        <Route element={<LegalLayout />}>
          <Route path={PATHS.legal} element={<LegalHomePage />} />
          <Route path={`${PATHS.legal}/:slug`} element={<LegalDocumentPage />} />
        </Route>
        {/* Shared homepage area: the same for every signed-in role. */}
        <Route element={<CommunityLayout />}>
          <Route path={PATHS.home} element={<HomePage />} />
          <Route path={PATHS.work} element={<WorkPage />} />
          <Route path={PATHS.postJob} element={<JobFormPage />} />
          <Route path={PATHS.myJobs} element={<MyJobsPage />} />
          <Route path={PATHS.myApplications} element={<MyApplicationsPage />} />
          <Route path={`${PATHS.work}/:id/candidates`} element={<CandidatesPage />} />
          <Route path={PATHS.findHire} element={<FindHirePage />} />
          <Route path={PATHS.workPayments} element={<WorkPaymentsPage />} />
          <Route path={`${PATHS.work}/:id`} element={<JobDetailPage />} />
          <Route path={`${PATHS.work}/:id/edit`} element={<JobFormPage />} />
          <Route path={PATHS.news} element={<NewsPage />} />
          <Route path={`${PATHS.news}/:id`} element={<NewsDetailPage />} />
          <Route path={PATHS.events} element={<EventsPage />} />
          <Route path={`${PATHS.events}/:id`} element={<EventDetailPage />} />
          {/* Agency management, opened from the dashboard cards on /home. */}
          <Route path={PATHS.agencySummary} element={<AgencySummaryPage />} />
          <Route path={PATHS.agencyModels} element={<HiringPage key="models" group="models" />} />
          <Route path={PATHS.agencyCreatives} element={<HiringPage key="creatives" group="creatives" />} />
          <Route path={PATHS.agencyTeam} element={<ManageTeamPage />} />
          <Route path={PATHS.agencyProfile} element={<AgencyProfilePage />} />
          {/* Role workspaces: each page checks its permission; the API enforces it. */}
          <Route path={PATHS.agencyBookings} element={<BookingsPage />} />
          <Route path={PATHS.agencyTalent} element={<TalentPage />} />
          <Route path={PATHS.agencyEvents} element={<AgencyEventsPage />} />
          <Route path={PATHS.agencyProductions} element={<ProductionsPage />} />
          <Route path={PATHS.agencyFinance} element={<FinancePage />} />
          <Route path={PATHS.agencyTasks} element={<TasksPage />} />
          <Route path={PATHS.agencyMe} element={<MySchedulePage />} />
        </Route>
        <Route path="*" element={<Navigate to={PATHS.register} replace />} />
      </Routes>
    </BrowserRouter>
  );
}
