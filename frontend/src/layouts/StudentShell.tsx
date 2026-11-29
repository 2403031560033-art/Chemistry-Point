import { useQuery } from '@tanstack/react-query';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { apiRequest } from '../lib/api/client';
import type { BatchDto, NotificationDto } from '../lib/api/types';
import { useAuth } from '../lib/auth/AuthContext';
import { useInstituteBrand } from '../lib/brand/useInstituteBrand';

/**
 * Student mobile-first shell (`coachingos_student_mockup.png`) with bottom navigation.
 * Working Phase 1–7B pages appear in navigation (Home, Courses, Schedule & Notes, Planner [Ranker only], Profile; D-30, D-30b, D-32a).
 * Phase 7B (D-26c): Header contains a bell icon with unread notification count badge (polls every 45s).
 */
const BASE_STUDENT_NAV = [
  { label: 'Home', to: '/student', end: true },
  { label: 'Courses', to: '/student/courses', end: false },
  { label: 'Schedule & Notes', to: '/student/schedule', end: false },
];

export function StudentShell() {
  const { user, logout } = useAuth();
  const { instituteName } = useInstituteBrand();

  const batchesQuery = useQuery({
    queryKey: ['student', 'batches', 'nav-check'],
    enabled: user?.role === 'STUDENT',
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto[]>('/student/batches');
      return data;
    },
  });

  const notificationsQuery = useQuery({
    queryKey: ['student', 'notifications'],
    enabled: user?.role === 'STUDENT',
    queryFn: async () => {
      const { data } = await apiRequest<{
        unreadCount: number;
        notifications: NotificationDto[];
      }>('/student/notifications');
      return data;
    },
    refetchInterval: 45_000,
  });

  const isRankerStudent = (batchesQuery.data ?? []).some((b) => b.type === 'RANKER');
  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;

  const navItems = [
    ...BASE_STUDENT_NAV,
    ...(isRankerStudent ? [{ label: 'Planner', to: '/student/planner', end: false }] : []),
    { label: 'Profile', to: '/student/profile', end: false },
  ];

  return (
    <div className="min-h-screen bg-brand-beige pb-20 text-brand-text">
      <header className="border-b border-brand-border bg-brand-surface px-4 py-3">
        <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 p-2">
            <img
              src="/brand/logo-brown.png"
              alt={`${instituteName} logo`}
              width={31}
              height={32}
              className="h-8 w-auto shrink-0 object-contain"
            />
            <span className="text-base font-bold leading-tight text-brand-brown">
              {instituteName}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {isRankerStudent ? (
              <span className="rounded-full bg-brand-brown px-2.5 py-1 font-bold text-brand-surface">
                Ranker Batch
              </span>
            ) : null}
            <Link
              to="/student/notifications"
              aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
              className="relative inline-flex items-center gap-1 rounded-lg border border-brand-border bg-white px-2.5 py-1 font-semibold text-brand-brown hover:bg-brand-beige"
            >
              <span aria-hidden="true">🔔</span>
              <span>Alerts</span>
              {unreadCount > 0 ? (
                <span
                  data-testid="unread-notification-badge"
                  className="ml-0.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-brand-brown px-1.5 py-0.2 text-[10px] font-bold text-brand-surface"
                >
                  {unreadCount}
                </span>
              ) : null}
            </Link>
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
