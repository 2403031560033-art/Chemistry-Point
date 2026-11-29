import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../lib/api/client';
import type {
  BatchDto,
  ClassSessionDto,
  CourseDto,
  FeedbackFormLinkDto,
  StudentFeesViewDto,
} from '../../lib/api/types';
import { formatIstSchedule } from '../admin/AdminClassesPage';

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

  const tomorrowQuery = useQuery({
    queryKey: ['student', 'schedule', 'tomorrow'],
    queryFn: async () => {
      const { data } = await apiRequest<ClassSessionDto[]>('/student/schedule?day=tomorrow');
      return data;
    },
    refetchInterval: 45_000,
  });

  const feesQuery = useQuery({
    queryKey: ['student', 'fees', 'home-warnings'],
    queryFn: async () => {
      const { data } = await apiRequest<StudentFeesViewDto>('/student/fees');
      return data;
    },
    refetchInterval: 60_000,
  });

  const feedbackFormsQuery = useQuery({
    queryKey: ['student', 'feedback-forms'],
    queryFn: async () => {
      const { data } = await apiRequest<{ forms: FeedbackFormLinkDto[] }>(
        '/student/feedback-forms',
      );
      return data.forms;
    },
  });

  const tomorrowClasses = tomorrowQuery.data ?? [];
  const feeWarnings = feesQuery.data?.activeWarnings ?? [];
  const feedbackForms = feedbackFormsQuery.data ?? [];

  return (
    <div className="space-y-5">
      {feeWarnings.length > 0 ? (
        <section
          aria-label="Fee reminder warnings"
          className="space-y-2 rounded-2xl border border-brand-warning/40 bg-brand-warning/15 p-4 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wide text-brand-brown">
              Fee Reminder
            </p>
            <Link
              to="/student/fees"
              className="text-xs font-bold text-brand-brown underline hover:text-brand-brown-hover"
            >
              View Fees &amp; Receipts →
            </Link>
          </div>
          {feeWarnings.map((w) => (
            <div
              key={w.instalmentId}
              role="status"
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                w.kind === 'OVERDUE'
                  ? 'border-brand-error/30 bg-brand-error/10 text-brand-error'
                  : 'border-brand-warning/30 bg-white/80 text-brand-brown'
              }`}
            >
              {w.message}
            </div>
          ))}
        </section>
      ) : null}

      <section className="rounded-2xl bg-brand-blue-pale p-6">
        <h1 className="text-2xl font-bold text-brand-brown">Welcome to your learning space</h1>
        <p className="mt-1 text-sm text-brand-muted">
          Your classes, resources and study plan in one place.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            to="/student/assessments"
            className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-white transition hover:bg-brand-brown-hover"
          >
            Tests & Quizzes
          </Link>
          <Link
            to="/student/schedule"
            className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-4 py-2 text-xs font-bold text-brand-brown transition hover:bg-brand-beige"
          >
            Schedule, Notes & Attendance
          </Link>
          <Link
            to="/student/fees"
            className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-4 py-2 text-xs font-bold text-brand-brown transition hover:bg-brand-beige"
          >
            Fees & Receipts
          </Link>
        </div>
      </section>

      <section className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-brand-text">Tomorrow&apos;s class</h2>
            <p className="text-xs text-brand-muted">Next scheduled session (IST)</p>
          </div>
          <Link to="/student/schedule" className="text-xs font-bold text-brand-brown underline">
            View schedule & notes
          </Link>
        </div>

        {tomorrowQuery.isLoading ? (
          <p className="mt-4 text-sm text-brand-muted">Checking tomorrow&apos;s schedule…</p>
        ) : tomorrowClasses.length === 0 ? (
          <>
            <p className="mt-4 text-sm font-semibold text-brand-muted">No upcoming class found.</p>
            <div className="mt-3 rounded-xl bg-brand-blue-pale px-4 py-2.5 text-xs font-medium text-brand-text">
              Your next class will appear here when scheduled.
            </div>
          </>
        ) : (
          <div className="mt-3 space-y-2.5">
            {tomorrowClasses.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-brand-border bg-brand-blue-pale/70 p-3.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-brand-brown">{c.title}</span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 font-bold text-brand-text">
                    {c.classType}
                  </span>
                </div>
                <p className="mt-1 font-semibold text-brand-text">
                  {formatIstSchedule(c.scheduledStart)} ({c.durationMinutes} min)
                </p>
                <p className="mt-0.5 text-brand-muted">
                  {c.batch.name} ({c.batch.code}) • {c.course.title} • {c.teacher.name}
                </p>
              </div>
            ))}
          </div>
        )}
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

      {feedbackForms.length > 0 ? (
        <section
          aria-label="Feedback Forms"
          className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm space-y-3"
        >
          <div>
            <h2 className="text-base font-bold text-brand-text">Feedback Forms</h2>
            <p className="text-xs text-brand-muted">
              Share your feedback with Chemistry Point using the official Google Forms below.
            </p>
          </div>
          <ul className="space-y-2 text-xs">
            {feedbackForms.map((f) => (
              <li
                key={f.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-border bg-brand-beige/40 px-3.5 py-2.5"
              >
                <div>
                  <span className="font-bold text-brand-brown">{f.title}</span>
                  {f.description ? (
                    <p className="mt-0.5 text-brand-muted">{f.description}</p>
                  ) : null}
                </div>
                <a
                  href={f.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl bg-brand-brown px-3 py-1.5 font-bold text-brand-surface hover:bg-brand-brown-hover"
                >
                  Open feedback form ↗
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
