import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../lib/api/client';
import type { BatchDto, CourseDto } from '../../lib/api/types';

/**
 * Matches the Student mobile-first mockup (`coachingos_student_mockup.png`) with the Global Rules brown/beige palette.
 * Shows real enrolled batches and courses from `/api/v1/student/batches` and `/api/v1/student/courses`.
 */
export function StudentHomePage() {
  const batchesQuery = useQuery({
    queryKey: ['student', 'batches'],
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto[]>('/student/batches');
      return data;
    },
  });

  const coursesQuery = useQuery({
    queryKey: ['student', 'courses'],
    queryFn: async () => {
      const { data } = await apiRequest<CourseDto[]>('/student/courses');
      return data;
    },
  });

  return (
    <div className="space-y-5">
      <section className="rounded-2xl bg-brand-blue-pale p-6">
        <h1 className="text-2xl font-bold text-brand-brown">Welcome to your learning space</h1>
        <p className="mt-1 text-sm text-brand-muted">
          Your classes, resources and study plan in one place.
        </p>
      </section>

      <section className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
        <h2 className="text-base font-bold text-brand-text">Tomorrow&apos;s class</h2>
        <p className="text-xs text-brand-muted">Published schedule for your enrolled batch</p>
        <p className="mt-4 text-sm font-semibold text-brand-muted">No upcoming class found.</p>
        <div className="mt-3 rounded-xl bg-brand-blue-pale px-4 py-2.5 text-xs font-medium text-brand-text">
          Your next class will appear here when scheduled.
        </div>
      </section>

      <section className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-brand-text">Your batches & courses</h2>
          <Link to="/student/courses" className="text-xs font-bold text-brand-brown underline">
            View details
          </Link>
        </div>
        {batchesQuery.isLoading || coursesQuery.isLoading ? (
          <p className="mt-2 text-sm text-brand-muted">Loading enrolment details…</p>
        ) : !batchesQuery.data || batchesQuery.data.length === 0 ? (
          <p className="mt-2 text-sm text-brand-muted">
            Your account is active. Courses and batch details will appear here once the administrator enrols you in a batch.
          </p>
        ) : (
          <div className="mt-3 space-y-2 text-xs">
            <div className="flex flex-wrap gap-1.5">
              {batchesQuery.data.map((b) => (
                <span
                  key={b.id}
                  className={`rounded-full px-3 py-1 font-bold ${
                    b.type === 'RANKER'
                      ? 'bg-brand-brown text-brand-surface'
                      : 'bg-brand-blue-pale text-brand-text'
                  }`}
                >
                  {b.name} ({b.code})
                </span>
              ))}
            </div>
            <p className="text-brand-muted">
              <strong>Enrolled courses:</strong>{' '}
              {(coursesQuery.data ?? []).map((c) => c.title).join(', ') || 'None linked yet'}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
