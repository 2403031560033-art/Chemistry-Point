import { useQuery } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { ActionMenu } from '../components/ui/ActionMenu';
import { apiRequest } from '../lib/api/client';
import type { BatchDto, NotificationDto } from '../lib/api/types';
import { useAuth } from '../lib/auth/AuthContext';
import { useInstituteBrand } from '../lib/brand/useInstituteBrand';

/**
 * Student mobile-first shell (`coachingos_student_mockup.png`) with single-row header and bottom navigation.
 * Working Phase 1–7B pages appear in navigation (Home, Courses, Schedule, Planner [Ranker only], Profile; D-30, D-30b, D-32a).
 * Phase 7B (D-26c): Header contains a bell icon button with unread notification count badge (polls every 45s) and an account menu button.
 */
const BASE_STUDENT_NAV = [
  { label: 'Home', to: '/student', end: true },
  { label: 'Courses', to: '/student/courses', end: false },
  { label: 'Schedule', to: '/student/schedule', end: false },
];

export function getStudentInitials(name: string | undefined, loginId: string | undefined): string {
  const cleaned = (name ?? '').trim();
  if (cleaned) {
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
    }
    return cleaned.slice(0, 2).toUpperCase();
  }
  return (loginId ?? 'ST').slice(0, 2).toUpperCase();
}

export function StudentShell() {
  const { user, logout } = useAuth();
  const { instituteName } = useInstituteBrand();
  const navigate = useNavigate();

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
  const initials = getStudentInitials(user?.name, user?.loginId);

  const navItems = [
    ...BASE_STUDENT_NAV,
    ...(isRankerStudent ? [{ label: 'Planner', to: '/student/planner', end: false }] : []),
    { label: 'Profile', to: '/student/profile', end: false },
  ];

  return (
    <div className="min-h-screen overflow-x-hidden bg-brand-beige pb-24 text-brand-text">
      <header className="border-b border-brand-border bg-brand-surface px-3 py-2 sm:px-4">
        <div className="mx-auto flex max-w-2xl flex-nowrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2 p-2">
            <img
              src="/brand/logo-brown.png"
              alt={`${instituteName} logo`}
              width={31}
              height={32}
              className="h-8 w-auto shrink-0 object-contain"
            />
            <span
              title={instituteName}
              className="truncate text-base font-bold leading-tight text-brand-brown"
            >
              {instituteName}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              to="/student/notifications"
              aria-label={`Notifications, ${unreadCount} unread`}
              className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-brand-border bg-white text-brand-brown transition hover:bg-brand-beige focus:outline-none focus:ring-2 focus:ring-brand-brown/40"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-5 w-5"
              >
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {unreadCount > 0 ? (
                <span
                  data-testid="unread-notification-badge"
                  className="absolute -right-1 -top-1 inline-flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand-brown px-1 text-[10px] font-bold leading-none text-brand-surface shadow-sm"
                >
                  {unreadCount}
                </span>
              ) : null}
            </Link>

            <ActionMenu
              personName={user?.name ?? user?.loginId ?? 'Student'}
              triggerAriaLabel={`Account menu for ${user?.name ?? user?.loginId ?? 'Student'}`}
              triggerClassName="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-brand-border bg-brand-blue-pale text-xs font-bold text-brand-brown transition hover:bg-brand-blue focus:outline-none focus:ring-2 focus:ring-brand-brown/40"
              triggerContent={<span aria-hidden="true">{initials}</span>}
              header={
                <div className="space-y-0.5">
                  <p className="truncate font-bold text-brand-brown">{user?.name ?? 'Student'}</p>
                  <p className="truncate font-mono text-[11px] text-brand-muted">
                    {user?.loginId ?? ''}
                  </p>
                  {isRankerStudent ? (
                    <span className="mt-1 inline-block rounded-full bg-brand-brown px-2 py-0.5 text-[10px] font-bold text-brand-surface">
                      Ranker Batch
                    </span>
                  ) : null}
                </div>
              }
              items={[
                {
                  key: 'my-profile',
                  label: 'My profile',
                  onSelect: () => navigate('/student/profile'),
                },
                {
                  key: 'sign-out',
                  label: 'Sign out',
                  dividerBefore: true,
                  onSelect: () => void logout(),
                },
              ]}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-3 py-5 sm:px-4 sm:py-6">
        <Outlet />
      </main>

      <nav
        aria-label="Student navigation"
        style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-brand-border bg-brand-surface px-1.5 pt-1.5 sm:px-4"
      >
        <div
          className={`mx-auto grid max-w-2xl gap-1 ${
            navItems.length === 5 ? 'grid-cols-5' : 'grid-cols-4'
          }`}
        >
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex min-h-[44px] w-full items-center justify-center whitespace-nowrap rounded-xl px-1.5 py-2 text-center text-xs font-bold transition sm:text-sm ${
                  isActive
                    ? 'bg-brand-blue text-brand-text'
                    : 'text-brand-muted hover:text-brand-text'
                }`
              }
            >
              <span className="truncate">{item.label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
