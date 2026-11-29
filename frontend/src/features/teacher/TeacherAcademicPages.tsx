import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import { CompactBatchChips } from '../../components/ui/ActionMenu';
import type { BatchDto, CourseDto, StudentDto } from '../../lib/api/types';
import { StaffRankerSection } from '../ranker/StaffRankerSection';

/** Teacher "My batches" page (D-08: sees only assigned batches and their students). */
export function TeacherBatchesPage() {
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['teacher', 'batches'],
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto[]>('/teacher/batches');
      return data;
    },
  });

  const detailQuery = useQuery({
    queryKey: ['teacher', 'batches', 'detail', selectedBatchId],
    enabled: Boolean(selectedBatchId),
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto>(`/teacher/batches/${selectedBatchId}`);
      return data;
    },
  });

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-brand-brown">My batches</h1>
        <p className="mt-0.5 text-sm text-brand-muted">
          Batches assigned to you by the institute administrator.
        </p>
      </header>

      {batchesQuery.isLoading ? (
        <p className="text-sm text-brand-muted">Loading assigned batches…</p>
      ) : batchesQuery.isError ? (
        <p role="alert" className="text-sm text-brand-error">
          Could not load assigned batches.
        </p>
      ) : !batchesQuery.data || batchesQuery.data.length === 0 ? (
        <div className="rounded-2xl border border-brand-border bg-brand-surface p-6 text-sm text-brand-muted">
          You have not been assigned to any batches yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {batchesQuery.data.map((b) => (
            <article
              key={b.id}
              className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-brand-brown">{b.name}</h2>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      b.type === 'RANKER'
                        ? 'bg-brand-brown text-brand-surface'
                        : 'bg-brand-blue-pale text-brand-text'
                    }`}
                  >
                    {b.type}
                  </span>
                </div>
                <p className="text-xs text-brand-muted">
                  Code: {b.code}
                  {b.academicYear ? ` • ${b.academicYear}` : ''} • Status: {b.status}
                </p>
                {b.description ? (
                  <p className="mt-2 text-xs text-brand-text">{b.description}</p>
                ) : null}
                <p className="mt-3 text-xs text-brand-muted">
                  <strong>Courses:</strong>{' '}
                  {b.courses.length > 0 ? b.courses.map((c) => c.title).join(', ') : '—'}
                </p>
                <p className="mt-1 text-xs text-brand-muted">
                  <strong>Active students:</strong> {b.activeStudentCount ?? 0}
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-brand-border">
                <button
                  type="button"
                  onClick={() => setSelectedBatchId(b.id)}
                  className="rounded-xl bg-brand-blue-pale px-3.5 py-1.5 text-xs font-bold text-brand-text hover:bg-brand-blue"
                >
                  View student roster
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {selectedBatchId && detailQuery.data ? (
        <section
          aria-label="Batch student roster"
          className="rounded-2xl border-2 border-brand-brown/40 bg-brand-surface p-6 shadow-md"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-brand-brown">
              Roster — {detailQuery.data.name} ({detailQuery.data.code})
            </h2>
            <button
              type="button"
              onClick={() => setSelectedBatchId(null)}
              className="rounded-xl border border-brand-border bg-white px-3 py-1 text-xs font-semibold text-brand-text"
            >
              Close
            </button>
          </div>
          {!detailQuery.data.activeStudents || detailQuery.data.activeStudents.length === 0 ? (
            <p className="mt-4 text-sm text-brand-muted">No active students in this batch.</p>
          ) : (
            <ul className="mt-4 divide-y divide-brand-border text-sm">
              {detailQuery.data.activeStudents.map((s) => (
                <li key={s.enrolmentId} className="flex flex-wrap items-center justify-between py-2.5">
                  <div>
                    <span className="font-bold text-brand-text">{s.name}</span>{' '}
                    <span className="text-xs text-brand-muted">({s.loginId})</span>
                  </div>
                  <span className="text-xs text-brand-muted">Joined {s.startDate ?? '—'}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/* Phase 7A: Ranker Candidates, Teacher Recommendations & Ranker Student Weekly Reports */}
      <StaffRankerSection mode="teacher" batches={batchesQuery.data ?? []} />
    </div>
  );
}

/** Teacher "My students" page (D-08: sees ALL students of their assigned batches). */
export function TeacherStudentsPage() {
  const [search, setSearch] = useState('');

  const studentsQuery = useQuery({
    queryKey: ['teacher', 'students', { search }],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set('q', search.trim());
      const { data } = await apiRequest<StudentDto[]>(`/teacher/students?${params.toString()}`);
      return data;
    },
  });

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-brand-brown">My students</h1>
        <p className="mt-0.5 text-sm text-brand-muted">
          Students enrolled in your assigned batches.
        </p>
      </header>

      <section className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
        <div className="max-w-md">
          <label htmlFor="teacher-search-students" className="sr-only">
            Search assigned students
          </label>
          <input
            id="teacher-search-students"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Student ID or name…"
            className="w-full rounded-xl border border-brand-border bg-white px-3.5 py-2 text-sm text-brand-text"
          />
        </div>

        {studentsQuery.isLoading ? (
          <p className="mt-6 text-sm text-brand-muted">Loading students…</p>
        ) : studentsQuery.isError ? (
          <p role="alert" className="mt-6 text-sm text-brand-error">
            Could not load students.
          </p>
        ) : !studentsQuery.data || studentsQuery.data.length === 0 ? (
          <div className="mt-6 rounded-xl bg-brand-blue-pale/60 px-4 py-6 text-center text-sm text-brand-muted">
            No students found in your assigned batches.
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-brand-border text-xs uppercase tracking-wider text-brand-muted">
                  <th className="py-2.5 pr-4">Student ID</th>
                  <th className="py-2.5 pr-4">Name</th>
                  <th className="py-2.5 pr-4">Assigned batches</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {studentsQuery.data.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 pr-4 font-bold text-brand-text">{s.loginId}</td>
                    <td className="py-3 pr-4 font-semibold text-brand-text">{s.name}</td>
                    <td className="py-3 pr-4 text-xs">
                      <CompactBatchChips
                        personName={s.name}
                        batches={s.activeBatches.map((b) => ({
                          id: b.batchId,
                          name: b.name,
                          code: b.code,
                          type: b.type,
                        }))}
                        emptyLabel="—"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/** Teacher "My courses" page (D-08 & D-19: read-only courses linked to the teacher's assigned batches). */
export function TeacherCoursesPage() {
  const coursesQuery = useQuery({
    queryKey: ['teacher', 'courses'],
    queryFn: async () => {
      const { data } = await apiRequest<CourseDto[]>('/teacher/courses');
      return data;
    },
  });

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-brand-brown">My courses</h1>
        <p className="mt-0.5 text-sm text-brand-muted">
          Courses linked to your assigned batches.
        </p>
      </header>

      {coursesQuery.isLoading ? (
        <p className="text-sm text-brand-muted">Loading courses…</p>
      ) : coursesQuery.isError ? (
        <p role="alert" className="text-sm text-brand-error">
          Could not load courses.
        </p>
      ) : !coursesQuery.data || coursesQuery.data.length === 0 ? (
        <div className="rounded-2xl border border-brand-border bg-brand-surface p-6 text-sm text-brand-muted">
          No courses are linked to your assigned batches yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {coursesQuery.data.map((c) => (
            <article
              key={c.id}
              className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-brand-brown">{c.title}</h2>
                <span className="rounded-full bg-brand-blue-pale px-2.5 py-0.5 text-xs font-semibold text-brand-text">
                  {c.subject.name}
                </span>
              </div>
              {c.description ? (
                <p className="mt-2 text-xs text-brand-muted">{c.description}</p>
              ) : null}
              <p className="mt-3 text-xs text-brand-muted">
                <strong>Batches:</strong>{' '}
                {(c.batches ?? []).map((b) => `${b.name} (${b.code})`).join(', ') || '—'}
              </p>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
