import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../lib/auth/AuthContext';
import { useInstituteBrand } from '../lib/brand/useInstituteBrand';

/**
 * Admin desktop-first shell (`coachingos_admin_mockup (1).png`).
 * Per D-30 & Phase 1 scope, only working Phase 1 destinations appear in navigation (no dead buttons).
 */
const ADMIN_NAV = [
  { label: 'Overview', to: '/admin', end: true },
  { label: 'Students', to: '/admin/students', end: false },
  { label: 'Teachers', to: '/admin/teachers', end: false },
  { label: 'Batches', to: '/admin/batches', end: false },
  { label: 'Courses', to: '/admin/courses', end: false },
  { label: 'Classes', to: '/admin/classes', end: false },
  { label: 'Tests & Quizzes', to: '/admin/assessments', end: false },
  { label: 'Fees', to: '/admin/fees', end: false },
  { label: 'Reports', to: '/admin/reports', end: false },
  { label: 'Feedback Forms', to: '/admin/feedback-forms', end: false },
  { label: 'Settings', to: '/admin/settings', end: false },
];

export function AdminShell() {
  const { user, logout } = useAuth();
  const { instituteName } = useInstituteBrand();

  return (
    <div className="flex min-h-screen bg-brand-beige text-brand-text">
      <aside
        aria-label="Admin navigation"
        className="flex w-64 shrink-0 flex-col bg-brand-brown px-5 py-6 text-brand-surface"
      >
        <div className="flex items-center gap-3 p-2">
          <img
            src="/brand/logo-white.png"
            alt={`${instituteName} logo`}
            width={39}
            height={40}
            className="h-10 w-auto shrink-0 object-contain"
          />
          <span className="text-lg font-bold leading-tight tracking-tight">{instituteName}</span>
        </div>
        <p className="mt-1 px-2 text-xs font-bold uppercase tracking-wider text-brand-surface/80">
          ADMIN PORTAL
        </p>

        <nav className="mt-6 flex-1 space-y-1.5">
          {ADMIN_NAV.map((item) => (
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
