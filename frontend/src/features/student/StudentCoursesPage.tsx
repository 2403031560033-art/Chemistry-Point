import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import type { BatchDto, CourseDto } from '../../lib/api/types';

/**
 * Student "Courses" page (mobile-first, D-07, D-09, D-33):
 * Displays the student's active batches (including Ranker Batch if enrolled) and the courses derived from those batches.
 */
export function StudentCoursesPage() {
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
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-brand-brown">My courses & batches</h1>
        <p className="mt-1 text-sm text-brand-muted">
          Courses and batches for your active enrolments.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-base font-bold text-brand-brown">Enrolled batches</h2>
        {batchesQuery.isLoading ? (
          <p className="text-sm text-brand-muted">Loading batches…</p>
        ) : batchesQuery.isError ? (
          <p role="alert" className="text-sm text-brand-error">
            Could not load batches.
          </p>
        ) : !batchesQuery.data || batchesQuery.data.length === 0 ? (
          <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 text-sm text-brand-muted">
            You do not have an active batch enrolment yet.
          </div>
        ) : (
          <div className="space-y-3">
            {batchesQuery.data.map((b) => (
              <article
                key={b.id}
                className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="min-w-0 truncate text-base font-bold text-brand-brown">{b.name}</h3>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      b.type === 'RANKER'
                        ? 'bg-brand-brown text-brand-surface'
                        : 'bg-brand-blue-pale text-brand-text'
                    }`}
                  >
                    {b.type === 'RANKER' ? 'Ranker Batch' : 'Normal Batch'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-brand-muted">
                  Code: {b.code}
                  {b.academicYear ? ` • ${b.academicYear}` : ''}
                </p>
                {b.teachers && b.teachers.length > 0 ? (
                  <p className="mt-2 text-xs text-brand-muted">
                    <strong>Teachers:</strong>{' '}
                    {b.teachers
                      .map((t) => `${t.name}${t.subject ? ` (${t.subject.name})` : ''}`)
                      .join(', ')}
                  </p>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-bold text-brand-brown">Enrolled courses</h2>
        {coursesQuery.isLoading ? (
          <p className="text-sm text-brand-muted">Loading courses…</p>
        ) : coursesQuery.isError ? (
          <p role="alert" className="text-sm text-brand-error">
            Could not load courses.
          </p>
        ) : !coursesQuery.data || coursesQuery.data.length === 0 ? (
          <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 text-sm text-brand-muted">
            No courses are linked to your active batches yet.
          </div>
        ) : (
          <div className="space-y-3">
            {coursesQuery.data.map((c) => (
              <article
                key={c.id}
                className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="min-w-0 truncate text-base font-bold text-brand-brown">{c.title}</h3>
                  <span className="shrink-0 rounded-full bg-brand-blue-pale px-2.5 py-0.5 text-xs font-semibold text-brand-text">
                    {c.subject.name}
                  </span>
                </div>
                {c.description ? (
                  <p className="mt-1.5 text-xs text-brand-muted">{c.description}</p>
                ) : null}
                {c.fromBatches && c.fromBatches.length > 0 ? (
                  <p className="mt-2 text-xs text-brand-muted">
                    Batch: {c.fromBatches.map((b) => `${b.name} (${b.code})`).join(', ')}
                  </p>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
