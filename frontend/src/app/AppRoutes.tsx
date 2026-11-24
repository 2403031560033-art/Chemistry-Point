import { Navigate, Route, Routes } from 'react-router-dom';
import { AdminBatchesPage } from '../features/admin/AdminBatchesPage';
import { AdminClassesPage } from '../features/admin/AdminClassesPage';
import { AdminCoursesPage } from '../features/admin/AdminCoursesPage';
import { AdminFeedbackFormsPage } from '../features/admin/AdminFeedbackFormsPage';
import { AdminOverviewPage } from '../features/admin/AdminOverviewPage';
import { AdminSettingsPage } from '../features/admin/AdminSettingsPage';
import { AdminStudentsPage } from '../features/admin/AdminStudentsPage';
import { AdminTeachersPage } from '../features/admin/AdminTeachersPage';
import { StaffAssessmentsPage } from '../features/assessments/StaffAssessmentsPage';
import { StudentAssessmentsPage } from '../features/assessments/StudentAssessmentsPage';
import { ChangePasswordPage } from '../features/auth/ChangePasswordPage';
import { ProfileSettingsPage } from '../features/auth/ProfileSettingsPage';
import { SignInPage } from '../features/auth/SignInPage';
import { StaffFeesPage } from '../features/fees/StaffFeesPage';
import { StudentFeesPage } from '../features/fees/StudentFeesPage';
import { StudentPlannerPage } from '../features/ranker/StudentPlannerPage';
import { StaffReportsPage } from '../features/reports/StaffReportsPage';
import { StudentCoursesPage } from '../features/student/StudentCoursesPage';
import { StudentHomePage } from '../features/student/StudentHomePage';
import { StudentNotificationsPage } from '../features/student/StudentNotificationsPage';
import { StudentSchedulePage } from '../features/student/StudentSchedulePage';
import {
  TeacherBatchesPage,
  TeacherCoursesPage,
  TeacherStudentsPage,
} from '../features/teacher/TeacherAcademicPages';
import { TeacherDashboardPage } from '../features/teacher/TeacherDashboardPage';
import {
  TeacherLecturesPage,
  TeacherMaterialsPage,
  TeacherSchedulePage,
} from '../features/teacher/TeacherPhase3Pages';
import { AdminShell } from '../layouts/AdminShell';
import { ManagerShell } from '../layouts/ManagerShell';
import { StudentShell } from '../layouts/StudentShell';
import { TeacherShell } from '../layouts/TeacherShell';
import { homePathForRole, useAuth } from '../lib/auth/AuthContext';
import { ProtectedRoute } from '../lib/auth/ProtectedRoute';
import {
  NotFoundPage,
  SessionExpiredPage,
  SignedInElsewherePage,
  UnauthorizedPage,
} from '../pages/errors/StatusPages';

function RootRedirect() {
  const { user, isBootstrapping } = useAuth();
  if (isBootstrapping) return null;
  if (!user) return <Navigate to="/sign-in" replace />;
  if (user.mustChangePassword) return <Navigate to="/change-password" replace />;
  return <Navigate to={homePathForRole(user.role)} replace />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<RootRedirect />} />
      <Route path="/sign-in" element={<SignInPage />} />
      <Route path="/session-expired" element={<SessionExpiredPage />} />
      <Route path="/signed-in-elsewhere" element={<SignedInElsewherePage />} />
      <Route path="/unauthorized" element={<UnauthorizedPage />} />

      <Route
        path="/change-password"
        element={
          <ProtectedRoute allowDuringPasswordChange>
            <ChangePasswordPage />
          </ProtectedRoute>
        }
      />

      {/* Admin Portal */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute allowedRoles={['ADMIN']}>
            <AdminShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<AdminOverviewPage />} />
        <Route path="students" element={<AdminStudentsPage />} />
        <Route path="teachers" element={<AdminTeachersPage />} />
        <Route path="batches" element={<AdminBatchesPage />} />
        <Route path="courses" element={<AdminCoursesPage />} />
        <Route path="classes" element={<AdminClassesPage />} />
        <Route path="assessments" element={<StaffAssessmentsPage mode="admin" />} />
        <Route path="fees" element={<StaffFeesPage mode="admin" />} />
        <Route path="reports" element={<StaffReportsPage mode="admin" />} />
        <Route path="feedback-forms" element={<AdminFeedbackFormsPage />} />
        <Route path="settings" element={<AdminSettingsPage />} />
      </Route>

      {/* Manager Portal (Fees Only — D-39b, plus Fee Collection Report — D-35a) */}
      <Route
        path="/manager"
        element={
          <ProtectedRoute allowedRoles={['MANAGER']}>
            <ManagerShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<StaffFeesPage mode="manager" />} />
        <Route path="reports" element={<StaffReportsPage mode="manager" />} />
        <Route path="profile" element={<ProfileSettingsPage />} />
      </Route>

      {/* Teacher Portal */}
      <Route
        path="/teacher"
        element={
          <ProtectedRoute allowedRoles={['TEACHER']}>
            <TeacherShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<TeacherDashboardPage />} />
        <Route path="batches" element={<TeacherBatchesPage />} />
        <Route path="students" element={<TeacherStudentsPage />} />
        <Route path="courses" element={<TeacherCoursesPage />} />
        <Route path="lectures" element={<TeacherLecturesPage />} />
        <Route path="materials" element={<TeacherMaterialsPage />} />
        <Route path="schedule" element={<TeacherSchedulePage />} />
        <Route path="assessments" element={<StaffAssessmentsPage mode="teacher" />} />
        <Route path="profile" element={<ProfileSettingsPage />} />
      </Route>

      {/* Student Portal */}
      <Route
        path="/student"
        element={
          <ProtectedRoute allowedRoles={['STUDENT']}>
            <StudentShell />
          </ProtectedRoute>
        }
      >
        <Route index element={<StudentHomePage />} />
        <Route path="schedule" element={<StudentSchedulePage />} />
        <Route path="assessments" element={<StudentAssessmentsPage />} />
        <Route path="fees" element={<StudentFeesPage />} />
        <Route path="planner" element={<StudentPlannerPage />} />
        <Route path="notifications" element={<StudentNotificationsPage />} />
        <Route path="courses" element={<StudentCoursesPage />} />
        <Route path="profile" element={<ProfileSettingsPage />} />
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
