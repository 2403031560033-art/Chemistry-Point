import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../lib/api/client';
import type { BatchDto } from '../../lib/api/types';

/**
 * Matches the Teacher mockup layout (`coachingos_teacher_mockup.png`) with the Global Rules brown/beige palette.
 * Shows real assigned batch counts and list from `/api/v1/teacher/batches`.
 */
export function TeacherDashboardPage() {
  const batchesQuery = useQuery({
    queryKey: ['teacher', 'batches'],
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto[]>('/teacher/batches');
      return data;
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-brand-brown">Teacher dashboard</h1>
        <p className="mt-1 text-sm text-brand-muted">
          Manage assigned classes, learning content and assessments.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-sm font-bold text-brand-text">Assigned batches</p>
          <p className="mt-3 text-2xl font-bold text-brand-brown">
            {batchesQuery.isLoading ? '…' : (batchesQuery.data?.length ?? '—')}
          </p>
        </div>
        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-sm font-bold text-brand-text">Today&apos;s classes</p>
          <p className="mt-3 text-2xl font-bold text-brand-brown">—</p>
        </div>
        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-sm font-bold text-brand-text">Pending uploads</p>
          <p className="mt-3 text-2xl font-bold text-brand-brown">—</p>
        </div>
        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-sm font-bold text-brand-text">Attendance to submit</p>
          <p className="mt-3 text-2xl font-bold text-brand-brown">—</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2 rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
          <h2 className="text-base font-bold text-brand-text">Today&apos;s schedule</h2>
          <p className="text-xs text-brand-muted">Only classes from teacher&apos;s assigned batches</p>
          <p className="mt-4 text-sm font-semibold text-brand-muted">No classes scheduled.</p>
          <div className="mt-4 rounded-xl bg-brand-blue-pale px-4 py-3 text-xs font-medium text-brand-text">
            Class scheduling is enabled in Phase 3.
          </div>
        </section>

        <section className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-brand-text">My batches</h2>
            <Link to="/teacher/batches" className="text-xs font-bold text-brand-brown underline">
              View all
            </Link>
          </div>
          {batchesQuery.isLoading ? (
            <p className="mt-4 text-sm text-brand-muted">Loading batches…</p>
          ) : !batchesQuery.data || batchesQuery.data.length === 0 ? (
            <p className="mt-4 text-sm text-brand-muted">Assigned batch list will appear here.</p>
          ) : (
            <ul className="mt-3 space-y-2 text-xs">
              {batchesQuery.data.map((b) => (
                <li
                  key={b.id}
                  className="flex items-center justify-between rounded-xl bg-brand-beige/60 px-3 py-2"
                >
                  <span className="font-bold text-brand-text">
                    {b.name} ({b.code})
                  </span>
                  <span className="rounded-full bg-brand-blue-pale px-2 py-0.5 font-semibold text-brand-text">
                    {b.activeStudentCount ?? 0} students
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
        <h2 className="text-base font-bold text-brand-text">Recent uploads</h2>
        <p className="text-xs text-brand-muted">Published materials linked to assigned courses</p>
        <p className="mt-4 text-sm text-brand-muted">No lectures or notes uploaded yet.</p>
      </section>
    </div>
  );
}
