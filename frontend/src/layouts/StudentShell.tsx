import { useQuery } from '@tanstack/react-query';
import { NavLink, Outlet } from 'react-router-dom';
import { apiRequest } from '../lib/api/client';
import type { BatchDto } from '../lib/api/types';
import { useAuth } from '../lib/auth/AuthContext';

/**
 * Student mobile-first shell (`coachingos_student_mockup.png`) with bottom navigation.
 * Working Phase 1–7A pages appear in navigation (Home, Courses, Schedule & Notes, Planner [Ranker only], Profile; D-30, D-30b, D-32a).
 */
const BASE_STUDENT_NAV = [
  { label: 'Home', to: '/student', end: true },
  { label: 'Courses', to: '/student/courses', end: false },
  { label: 'Schedule & Notes', to: '/student/schedule', end: false },
];

export function StudentShell() {
  const { user, logout } = useAuth();

  const batchesQuery = useQuery({
    queryKey: ['student', 'batches', 'nav-check'],
    enabled: user?.role === 'STUDENT',
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto[]>('/student/batches');
      return data;
    },
  });

  const isRankerStudent = (batchesQuery.data ?? []).some((b) => b.type === 'RANKER');

  const navItems = [
    ...BASE_STUDENT_NAV,
    ...(isRankerStudent ? [{ label: 'Planner', to: '/student/planner', end: false }] : []),
    { label: 'Profile', to: '/student/profile', end: false },
  ];

  return (
    <div className="min-h-screen bg-brand-beige pb-20 text-brand-text">
      <header className="border-b border-brand-border bg-brand-surface px-4 py-3.5">
        <div className="mx-auto flex max-w-2xl items-center justify-between">
          <div className="flex items-center gap-2">
            <span aria-hidden="true" className="inline-block h-3 w-3 rotate-45 bg-brand-brown" />
            <span className="text-lg font-bold text-brand-brown">CoachingOS</span>
          </div>
          <div className="flex items-center gap-3 text-xs">
            {isRankerStudent ? (
              <span className="rounded-full bg-brand-brown px-2.5 py-1 font-bold text-brand-surface">
                Ranker Batch
              </span>
            ) : null}
            <span className="rounded-full bg-brand-blue-pale px-2.5 py-1 font-semibold text-brand-text">
              {user?.loginId}
            </span>
            <button
              type="button"
              onClick={() => void logout()}
              className="rounded-lg border border-brand-border bg-white px-2.5 py-1 font-semibold text-brand-text hover:bg-brand-beige"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 py-6">
        <Outlet />
      </main>

      <nav
        aria-label="Student navigation"
        className="fixed inset-x-0 bottom-0 border-t border-brand-border bg-brand-surface px-4 py-2"
      >
        <div className="mx-auto flex max-w-2xl items-center justify-around">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `rounded-xl px-4 py-2 text-sm font-bold transition ${
                  isActive ? 'bg-brand-blue text-brand-text' : 'text-brand-muted hover:text-brand-text'
                }`
              }
            >
              {item.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
