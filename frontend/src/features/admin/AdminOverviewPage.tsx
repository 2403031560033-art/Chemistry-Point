import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../lib/api/client';
import type { BatchDto, StudentDto, TeacherDto } from '../../lib/api/types';

/**
 * Matches the Admin mockup layout (`coachingos_admin_mockup (1).png`) with the Global Rules brown/beige palette.
 * Shows real database counts for Students, Teachers and Active Batches, and honest empty states for modules built in Phases 3–8.
 */
export function AdminOverviewPage() {
  const studentsQuery = useQuery({
    queryKey: ['admin', 'students', 'count'],
    queryFn: async () => {
      const { meta } = await apiRequest<StudentDto[]>('/admin/students?page=1&pageSize=1');
      return Number(meta.total ?? 0);
    },
  });

  const teachersQuery = useQuery({
    queryKey: ['admin', 'teachers', 'count'],
    queryFn: async () => {
      const { meta } = await apiRequest<TeacherDto[]>('/admin/teachers?page=1&pageSize=1');
      return Number(meta.total ?? 0);
    },
  });

  const batchesQuery = useQuery({
    queryKey: ['admin', 'batches', 'count', 'ACTIVE'],
    queryFn: async () => {
      const { meta } = await apiRequest<BatchDto[]>('/admin/batches?status=ACTIVE&page=1&pageSize=1');
      return Number(meta.total ?? 0);
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-brand-brown">Institute overview</h1>
          <p className="mt-1 text-sm text-brand-muted">
            Manage institute operations from one place.
          </p>
        </div>
      </div>

      {/* 4 KPI cards matching the Admin mockup */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-sm font-bold text-brand-text">Students</p>
          <p className="mt-3 text-2xl font-bold text-brand-brown">
            {studentsQuery.isLoading ? '…' : (studentsQuery.data ?? '—')}
          </p>
          <p className="mt-1 text-xs text-brand-muted">Student records</p>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-sm font-bold text-brand-text">Teachers</p>
          <p className="mt-3 text-2xl font-bold text-brand-brown">
            {teachersQuery.isLoading ? '…' : (teachersQuery.data ?? '—')}
          </p>
          <p className="mt-1 text-xs text-brand-muted">Teacher records</p>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-sm font-bold text-brand-text">Active batches</p>
          <p className="mt-3 text-2xl font-bold text-brand-brown">
            {batchesQuery.isLoading ? '…' : (batchesQuery.data ?? '—')}
          </p>
          <p className="mt-1 text-xs text-brand-muted">Batch records</p>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-sm font-bold text-brand-text">Fees outstanding</p>
          <p className="mt-3 text-2xl font-bold text-brand-brown">₹ —</p>
          <p className="mt-1 text-xs text-brand-muted">Live fee ledger</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2 rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
          <h2 className="text-base font-bold text-brand-text">Today&apos;s classes</h2>
          <p className="text-xs text-brand-muted">Live schedule from published class records</p>
          <p className="mt-4 text-sm text-brand-muted">No classes scheduled for today.</p>
          <div className="mt-4 rounded-xl bg-brand-blue-pale px-4 py-3 text-xs font-medium text-brand-text">
            Class scheduling is enabled in Phase 3 once batches and courses are configured.
          </div>
        </section>

        <section className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
          <h2 className="text-base font-bold text-brand-text">Fee collection</h2>
          <p className="text-xs text-brand-muted">Calculated from posted transactions</p>
          <p className="mt-4 text-base font-bold text-brand-muted">No payment data yet</p>
          <p className="mt-1 text-xs text-brand-muted">
            Fee summaries appear after fee plans and payment entries are configured.
          </p>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="lg:col-span-2 rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
          <h2 className="text-base font-bold text-brand-text">Recent administrative activity</h2>
          <p className="text-xs text-brand-muted">Audit-backed events only</p>
          <p className="mt-4 text-sm text-brand-muted">
            Account creation, password resets, status changes and sign-in events are recorded in the append-only audit log.
          </p>
        </section>

        <section className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
          <h2 className="text-base font-bold text-brand-text">Quick actions</h2>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Link
              to="/admin/students"
              className="rounded-xl bg-brand-blue-pale px-3.5 py-3 text-xs font-bold text-brand-text hover:bg-brand-blue"
            >
              Add student
            </Link>
            <Link
              to="/admin/batches"
              className="rounded-xl bg-brand-blue-pale px-3.5 py-3 text-xs font-bold text-brand-text hover:bg-brand-blue"
            >
              Create batch
            </Link>
            <Link
              to="/admin/teachers"
              className="rounded-xl bg-brand-blue-pale px-3.5 py-3 text-xs font-bold text-brand-text hover:bg-brand-blue"
            >
              Add teacher
            </Link>
            <Link
              to="/admin/courses"
              className="rounded-xl bg-brand-blue-pale px-3.5 py-3 text-xs font-bold text-brand-text hover:bg-brand-blue"
            >
              Create course
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
