import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../lib/auth/AuthContext';

/**
 * Teacher desktop-first shell (`coachingos_teacher_mockup.png`).
 * Only working Phase 1–3 pages appear in navigation (D-30).
 */
const TEACHER_NAV = [
  { label: 'Dashboard', to: '/teacher', end: true },
  { label: 'Live classes', to: '/teacher/schedule', end: false },
  { label: 'Recorded lectures', to: '/teacher/lectures', end: false },
  { label: 'Upload notes', to: '/teacher/materials', end: false },
  { label: 'Tests & quizzes', to: '/teacher/assessments', end: false },
  { label: 'My batches', to: '/teacher/batches', end: false },
  { label: 'My students', to: '/teacher/students', end: false },
  { label: 'My courses', to: '/teacher/courses', end: false },
  { label: 'My profile', to: '/teacher/profile', end: false },
];

export function TeacherShell() {
  const { user, logout } = useAuth();

  return (
    <div className="flex min-h-screen bg-brand-beige text-brand-text">
      <aside
        aria-label="Teacher navigation"
        className="flex w-64 shrink-0 flex-col bg-brand-brown px-5 py-6 text-brand-surface"
      >
        <div className="flex items-center gap-2.5">
          <span aria-hidden="true" className="inline-block h-3.5 w-3.5 rotate-45 bg-brand-surface" />
          <span className="text-xl font-bold tracking-tight">CoachingOS</span>
        </div>
        <p className="mt-2 text-xs font-bold uppercase tracking-wider text-brand-surface/80">
          TEACHER PORTAL
        </p>

        <nav className="mt-6 flex-1 space-y-1.5">
          {TEACHER_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  isActive
                    ? 'bg-brand-blue text-brand-text'
                    : 'text-brand-surface/90 hover:bg-brand-brown-hover'
                }`
              }
            >
              <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-current" />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-6 border-t border-brand-surface/15 pt-4 text-xs">
          <p className="font-semibold text-brand-surface">{user?.name}</p>
          <p className="text-brand-surface/75">{user?.loginId}</p>
          <button
            type="button"
            onClick={() => void logout()}
            className="mt-3 w-full rounded-lg bg-brand-surface/10 px-3 py-1.5 text-left font-semibold text-brand-surface hover:bg-brand-surface/20"
          >
            Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 p-6 lg:p-8">
        <Outlet />
      </main>
    </div>
  );
}
