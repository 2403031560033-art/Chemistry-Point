import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../lib/api/client';
import type {
  BatchDto,
  ClassSessionDto,
  RecordedLectureDto,
  StudentDto,
  StudyMaterialDto,
} from '../../lib/api/types';
import { useAuth } from '../../lib/auth/AuthContext';

export function TeacherDashboardPage() {
  const { user } = useAuth();

  const batchesQuery = useQuery({
    queryKey: ['teacher', 'batches'],
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto[]>('/teacher/batches');
      return data;
    },
  });

  const studentsQuery = useQuery({
    queryKey: ['teacher', 'students', { batchId: '' }],
    queryFn: async () => {
      const { data } = await apiRequest<StudentDto[]>('/teacher/students');
      return data;
    },
  });

  const classesQuery = useQuery({
    queryKey: ['teacher', 'classes'],
    queryFn: async () => {
      const { data } = await apiRequest<ClassSessionDto[]>('/teacher/classes');
      return data;
    },
  });

  const materialsQuery = useQuery({
    queryKey: ['teacher', 'materials'],
    queryFn: async () => {
      const { data } = await apiRequest<StudyMaterialDto[]>('/teacher/materials');
      return data;
    },
  });

  const lecturesQuery = useQuery({
    queryKey: ['teacher', 'lectures'],
    queryFn: async () => {
      const { data } = await apiRequest<RecordedLectureDto[]>('/teacher/lectures');
      return data;
    },
  });

  const batches = batchesQuery.data ?? [];
  const students = studentsQuery.data ?? [];
  const classes = classesQuery.data ?? [];
  const materials = materialsQuery.data ?? [];
  const lectures = lecturesQuery.data ?? [];

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-brand-brown p-6 text-brand-surface">
        <p className="text-xs font-bold uppercase tracking-wider text-brand-surface/80">
          TEACHER PORTAL
        </p>
        <h1 className="mt-1 text-2xl font-bold">Teacher dashboard</h1>
        <p className="mt-1 text-sm text-brand-surface/85">
          Welcome, {user?.name} ({user?.loginId}). Manage your assigned batches, live/offline classes, study materials, and recorded lectures.
        </p>
      </section>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-xs font-semibold text-brand-muted">Assigned batches</p>
          <p className="mt-1 text-2xl font-bold text-brand-brown">{batches.length}</p>
          <Link
            to="/teacher/batches"
            className="mt-2 inline-block text-xs font-bold text-brand-brown underline"
          >
            View my batches →
          </Link>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-xs font-semibold text-brand-muted">Students in my batches</p>
          <p className="mt-1 text-2xl font-bold text-brand-brown">{students.length}</p>
          <Link
            to="/teacher/students"
            className="mt-2 inline-block text-xs font-bold text-brand-brown underline"
          >
            View student roster →
          </Link>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-xs font-semibold text-brand-muted">Scheduled classes</p>
          <p className="mt-1 text-2xl font-bold text-brand-brown">{classes.length}</p>
          <Link
            to="/teacher/schedule"
            className="mt-2 inline-block text-xs font-bold text-brand-brown underline"
          >
            Manage class schedule →
          </Link>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-xs font-semibold text-brand-muted">Notes & Recorded Lectures</p>
          <p className="mt-1 text-2xl font-bold text-brand-brown">
            {materials.length} / {lectures.length}
          </p>
          <div className="mt-2 flex gap-3 text-xs font-bold text-brand-brown underline">
            <Link to="/teacher/materials">Upload notes →</Link>
            <Link to="/teacher/lectures">Lectures →</Link>
          </div>
        </div>
      </div>

      <section className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
        <h2 className="text-base font-bold text-brand-brown">My assigned batches</h2>
        {batches.length === 0 ? (
          <p className="mt-2 text-sm text-brand-muted">
            No batches assigned yet. The institute administrator will assign batches to your profile.
          </p>
        ) : (
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {batches.map((b) => (
              <li
                key={b.id}
                className="rounded-xl border border-brand-border bg-brand-beige/40 p-4 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-brand-brown">{b.name}</span>
                  <span className="rounded-full bg-brand-blue-pale px-2.5 py-0.5 font-bold text-brand-text">
                    {b.type}
                  </span>
                </div>
                <p className="mt-1 font-mono text-brand-muted">{b.code}</p>
                <p className="mt-1 text-brand-text">
                  Active students: <strong>{b.activeStudentCount ?? 0}</strong>
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
