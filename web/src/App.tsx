import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ROLES, type UserRole } from '@nec-elite/constants';
import { AuthProvider, useAuth } from './app/AuthContext';
import { DashboardShell } from './layouts/DashboardShell';
import { LoginPage } from './features/shared/LoginPage';
import { StudentsManagementPage } from './features/shared/StudentsManagementPage';
import { ExcelImportPage } from './features/shared/ExcelImportPage';
import { TimetableCalendarPage } from './features/shared/TimetableCalendarPage';
import { AdminDashboardPage } from './features/admin/AdminDashboardPage';
import { AdminProfilePage } from './features/admin/AdminProfilePage';
import { BatchesDepartmentsPage } from './features/admin/BatchesDepartmentsPage';
import { CoordinatorsPage } from './features/admin/CoordinatorsPage';
import { ContestsManagementPage } from './features/admin/ContestsManagementPage';
import { StudentLoginActivityPage } from './features/admin/StudentLoginActivityPage';
import { InvigilatorDashboardPage } from './features/shared/InvigilatorDashboardPage';
import {
  CoordinatorContestsPage,
  CoordinatorDashboardPage,
  CoordinatorNotificationsPage,
} from './features/coordinator/CoordinatorPages';
import { StudentDashboardPage } from './features/student/StudentDashboardPage';
import { StudentRoadmapPage } from './features/student/StudentRoadmapPage';
import { StudentAssessmentsPage } from './features/student/StudentAssessmentsPage';
import { ContestIdePage, StudentContestsPage } from './features/student/StudentContestsPage';
import {
  NotificationsPage,
  StudentAnalyticsPage,
  StudentProfilePage,
  StudentSubmissionsPage,
} from './features/student/StudentOtherPages';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
});

function RoleHomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <div className="page-content">Restoring session...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === ROLES.ADMIN) return <Navigate to="/admin/dashboard" replace />;
  if (user.role === ROLES.COORDINATOR) return <Navigate to="/coordinator/dashboard" replace />;
  return <Navigate to="/student/dashboard" replace />;
}

function RequireRole({ role, children }: { role: UserRole; children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="page-content">Loading...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== role) return <RoleHomeRedirect />;
  return <>{children}</>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<RoleHomeRedirect />} />

            <Route
              path="/admin"
              element={
                <RequireRole role={ROLES.ADMIN}>
                  <DashboardShell />
                </RequireRole>
              }
            >
              <Route path="dashboard" element={<AdminDashboardPage />} />
              <Route path="batches" element={<BatchesDepartmentsPage />} />
              <Route path="coordinators" element={<CoordinatorsPage />} />
              <Route path="students" element={<StudentsManagementPage rolePrefix="admin" />} />
              <Route path="import" element={<ExcelImportPage rolePrefix="admin" />} />
              <Route path="timetable" element={<TimetableCalendarPage rolePrefix="admin" />} />
              <Route path="questions" element={<Navigate to="/admin/timetable" replace />} />
              <Route path="contests" element={<ContestsManagementPage />} />
              <Route path="invigilation" element={<InvigilatorDashboardPage rolePrefix="admin" />} />
              <Route path="login-activity" element={<StudentLoginActivityPage />} />
              <Route path="profile" element={<AdminProfilePage />} />
              <Route path="audit-logs" element={<Navigate to="/admin/login-activity" replace />} />
            </Route>

            <Route
              path="/coordinator"
              element={
                <RequireRole role={ROLES.COORDINATOR}>
                  <DashboardShell />
                </RequireRole>
              }
            >
              <Route path="dashboard" element={<CoordinatorDashboardPage />} />
              <Route
                path="students"
                element={<StudentsManagementPage rolePrefix="coordinator" />}
              />
              <Route path="import" element={<ExcelImportPage rolePrefix="coordinator" />} />
              <Route path="timetable" element={<TimetableCalendarPage rolePrefix="coordinator" />} />
              <Route path="contests" element={<CoordinatorContestsPage />} />
              <Route
                path="invigilation"
                element={<InvigilatorDashboardPage rolePrefix="coordinator" />}
              />
              <Route path="notifications" element={<CoordinatorNotificationsPage />} />
            </Route>

            <Route
              path="/student"
              element={
                <RequireRole role={ROLES.STUDENT}>
                  <DashboardShell />
                </RequireRole>
              }
            >
              <Route path="dashboard" element={<StudentDashboardPage />} />
              <Route path="roadmap" element={<StudentRoadmapPage />} />
              <Route path="assessments" element={<StudentAssessmentsPage />} />
              <Route path="contests" element={<StudentContestsPage />} />
              <Route path="contests/:contestId" element={<ContestIdePage />} />
              <Route path="submissions" element={<StudentSubmissionsPage />} />
              <Route path="analytics" element={<StudentAnalyticsPage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="profile" element={<StudentProfilePage />} />
            </Route>

            <Route path="*" element={<RoleHomeRedirect />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
