import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import { CompactBatchChips } from '../../components/ui/ActionMenu';
import {
  ApiClientError,
  type BatchDto,
  type RankerCandidateDto,
  type RankerRecommendationDto,
  type RankerWeekSummaryDto,
  type RankerWeeklyPlanBundleDto,
} from '../../lib/api/types';

export function StaffRankerSection({
  mode,
  batches,
}: {
  mode: 'admin' | 'teacher';
  batches: BatchDto[];
}) {
  const queryClient = useQueryClient();

  const [batchFilter, setBatchFilter] = useState<string>('');
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // Teacher recommendation modal state
  const [recStudent, setRecStudent] = useState<RankerCandidateDto | null>(null);
  const [recNote, setRecNote] = useState('');

  // Admin decision state
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});

  // Student weekly report viewer state
  const [reportStudent, setReportStudent] = useState<{
    id: string;
    name: string;
    loginId: string;
  } | null>(null);
  const [reportWeek, setReportWeek] = useState<string>('');

  const candidatesQuery = useQuery({
    queryKey: ['ranker', 'candidates', mode, batchFilter],
    queryFn: async () => {
      const qs = batchFilter ? `?batchId=${encodeURIComponent(batchFilter)}` : '';
      const { data } = await apiRequest<{ candidates: RankerCandidateDto[] }>(
        `/ranker/candidates${qs}`,
      );
      return data.candidates;
    },
  });

  const recommendationsQuery = useQuery({
    queryKey: ['ranker', 'recommendations', mode],
    queryFn: async () => {
      const { data } = await apiRequest<{ recommendations: RankerRecommendationDto[] }>(
        '/ranker/recommendations',
      );
      return data.recommendations;
    },
  });

  const studentWeeksQuery = useQuery({
    queryKey: ['ranker', 'student-weeks', reportStudent?.id],
    enabled: Boolean(reportStudent?.id),
    queryFn: async () => {
      const { data } = await apiRequest<{
        student: { id: string; name: string; loginId: string };
        weeks: RankerWeekSummaryDto[];
      }>(`/ranker/students/${reportStudent!.id}/weeks`);
      return data;
    },
  });

  const activeReportWeek = reportWeek || studentWeeksQuery.data?.weeks[0]?.weekStartDate || '';

  const studentReportQuery = useQuery({
    queryKey: ['ranker', 'student-report', reportStudent?.id, activeReportWeek],
    enabled: Boolean(reportStudent?.id && activeReportWeek),
    queryFn: async () => {
      const qs = activeReportWeek ? `?weekStartDate=${encodeURIComponent(activeReportWeek)}` : '';
      const { data } = await apiRequest<RankerWeeklyPlanBundleDto>(
        `/ranker/students/${reportStudent!.id}/report${qs}`,
      );
      return data;
    },
  });

  const recommendMutation = useMutation({
    mutationFn: async (payload: { studentUserId: string; batchId?: string; note: string }) => {
      const { data } = await apiRequest<{ recommendation: RankerRecommendationDto }>(
        '/teacher/ranker/recommendations',
        {
          method: 'POST',
          body: payload,
        },
      );
      return data.recommendation;
    },
    onSuccess: (rec) => {
      setBanner({
        kind: 'success',
        text: `Recommendation submitted for ${rec.student.name} (${rec.student.loginId}).`,
      });
      setRecStudent(null);
      setRecNote('');
      void queryClient.invalidateQueries({ queryKey: ['ranker'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not submit recommendation.',
      });
    },
  });

  const decideMutation = useMutation({
    mutationFn: async (payload: {
      id: string;
      status: 'APPROVED' | 'DECLINED';
      decisionNote?: string;
    }) => {
      const { data } = await apiRequest<{ recommendation: RankerRecommendationDto }>(
        `/admin/ranker/recommendations/${payload.id}/decision`,
        {
          method: 'PATCH',
          body: {
            status: payload.status,
            decisionNote: payload.decisionNote || null,
          },
        },
      );
      return data.recommendation;
    },
    onSuccess: (rec) => {
      setBanner({
        kind: 'success',
        text: `Recommendation for ${rec.student.name} marked ${rec.status}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['ranker'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update recommendation.',
      });
    },
  });

  return (
    <section
      aria-label="Ranker Batch candidates, recommendations & weekly reports"
      className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm space-y-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-block rounded-full bg-brand-brown px-2.5 py-0.5 text-xs font-bold text-brand-surface">
            Ranker Batch
          </span>
          <h2 className="mt-1 text-xl font-bold text-brand-brown">
            Ranker Candidates, Teacher Recommendations & Weekly Reports
          </h2>
          <p className="text-xs text-brand-muted">
            Candidates ranked by average percentage over published assessment results.{' '}
            {mode === 'admin'
              ? 'Approve or decline teacher recommendations and inspect Ranker student weekly reports.'
              : 'Recommend deserving students from your assigned batches and inspect Ranker weekly reports.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="ranker-batch-filter" className="text-xs font-semibold text-brand-text">
            Filter by batch:
          </label>
          <select
            id="ranker-batch-filter"
            aria-label="Filter Ranker candidates by batch"
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            className="rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs text-brand-text"
          >
            <option value="">All batches</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code} • {b.type})
              </option>
            ))}
          </select>
        </div>
      </div>

      {banner ? (
        <div
          role={banner.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm ${
            banner.kind === 'error'
              ? 'border-brand-error/40 bg-brand-error/10 text-brand-error'
              : 'border-brand-success/40 bg-brand-success/10 text-brand-success'
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      {/* 1. Ranker Candidates Table */}
      <div>
        <h3 className="text-sm font-bold text-brand-brown">
          Ranker Candidates (Sorted by Published Result Average)
        </h3>
        {candidatesQuery.isLoading ? (
          <p className="mt-2 text-xs text-brand-muted">Loading candidates…</p>
        ) : (candidatesQuery.data ?? []).length === 0 ? (
          <p className="mt-2 text-xs text-brand-muted">No students found for this filter.</p>
        ) : (
          <div className="mt-2 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-brand-border uppercase tracking-wider text-brand-muted">
                  <th className="py-2 pr-3">Student</th>
                  <th className="py-2 pr-3">Active Batches</th>
                  <th className="py-2 pr-3">Published Avg %</th>
                  <th className="py-2 pr-3">Published Results</th>
                  <th className="py-2 pr-3">Ranker Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {(candidatesQuery.data ?? []).map((c) => (
                  <tr key={c.studentUserId}>
                    <td className="py-2.5 pr-3">
                      <span className="font-bold text-brand-text">{c.studentName}</span>{' '}
                      <span className="text-brand-muted">({c.studentLoginId})</span>
                    </td>
                    <td className="py-2.5 pr-3 text-brand-muted">
                      <CompactBatchChips
                        personName={c.studentName}
                        batches={c.batches.map((b) => ({
                          id: b.id,
                          name: b.name,
                          code: b.code,
                          type: b.type,
                        }))}
                        emptyLabel="—"
                      />
                    </td>
                    <td className="py-2.5 pr-3 font-bold text-brand-brown">
                      {c.publishedResultCount > 0 ? `${c.averagePercentage}%` : '0% (No results)'}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-brand-text">
                      {c.publishedResultCount}
                    </td>
                    <td className="py-2.5 pr-3">
                      {c.isInRankerBatch ? (
                        <span className="rounded-full bg-brand-brown px-2.5 py-0.5 text-[11px] font-bold text-brand-surface">
                          In Ranker Batch
                        </span>
                      ) : (
                        <span className="rounded-full bg-brand-blue-pale px-2.5 py-0.5 text-[11px] font-semibold text-brand-text">
                          Candidate
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {mode === 'teacher' && !c.isInRankerBatch ? (
                          <button
                            type="button"
                            onClick={() => {
                              setRecStudent(c);
                              setRecNote('');
                            }}
                            className="rounded-lg bg-brand-brown px-2.5 py-1 text-xs font-semibold text-brand-surface"
                          >
                            Recommend for Ranker
                          </button>
                        ) : null}

                        {(mode === 'admin' || c.isInRankerBatch) ? (
                          <button
                            type="button"
                            onClick={() => {
                              setReportStudent({
                                id: c.studentUserId,
                                name: c.studentName,
                                loginId: c.studentLoginId,
                              });
                              setReportWeek('');
                            }}
                            className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold text-brand-brown hover:bg-brand-beige"
                          >
                            View weekly report
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Teacher Recommendation Modal / Inline Box */}
      {recStudent ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Recommend student for Ranker Batch"
          className="rounded-xl border-2 border-brand-brown bg-brand-beige/50 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-brand-brown">
              Recommend {recStudent.studentName} ({recStudent.studentLoginId}) for Ranker Batch
            </h4>
            <button
              type="button"
              onClick={() => setRecStudent(null)}
              className="text-xs font-semibold text-brand-muted underline"
            >
              Cancel
            </button>
          </div>
          <div>
            <label htmlFor="rec-note-input" className="block text-xs font-semibold text-brand-text">
              Recommendation note (required — e.g. offline performance, problem-solving consistency)
            </label>
            <textarea
              id="rec-note-input"
              rows={2}
              maxLength={1000}
              value={recNote}
              onChange={(e) => setRecNote(e.target.value)}
              placeholder="Explain why this student is ready for the Ranker Batch…"
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs text-brand-text"
            />
          </div>
          <button
            type="button"
            disabled={!recNote.trim() || recommendMutation.isPending}
            onClick={() =>
              recommendMutation.mutate({
                studentUserId: recStudent.studentUserId,
                batchId: recStudent.batches[0]?.id,
                note: recNote.trim(),
              })
            }
            className="rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-brand-surface disabled:opacity-60"
          >
            {recommendMutation.isPending ? 'Submitting…' : 'Submit recommendation'}
          </button>
        </div>
      ) : null}

      {/* 2. Teacher Recommendations List */}
      <div className="border-t border-brand-border pt-4">
        <h3 className="text-sm font-bold text-brand-brown">
          {mode === 'admin' ? 'All Teacher Recommendations' : 'My Submitted Recommendations'}
        </h3>
        {recommendationsQuery.isLoading ? (
          <p className="mt-2 text-xs text-brand-muted">Loading recommendations…</p>
        ) : (recommendationsQuery.data ?? []).length === 0 ? (
          <p className="mt-2 text-xs text-brand-muted">No recommendations submitted yet.</p>
        ) : (
          <div className="mt-2 space-y-2">
            {(recommendationsQuery.data ?? []).map((rec) => (
              <div
                key={rec.id}
                className="rounded-xl border border-brand-border bg-brand-beige/30 p-3.5 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong className="text-brand-text">
                      {rec.student.name} ({rec.student.loginId})
                    </strong>{' '}
                    • Avg Score:{' '}
                    <strong className="text-brand-brown">
                      {rec.currentAveragePercentage ?? rec.averagePercentage}%
                    </strong>{' '}
                    ({rec.currentPublishedResultCount ?? rec.publishedResultCount} published results)
                    <div className="text-brand-muted">
                      Recommended by {rec.teacher.name} ({rec.teacher.loginId})
                      {rec.batch ? ` • Batch: ${rec.batch.name} (${rec.batch.code})` : ''}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      rec.status === 'APPROVED'
                        ? 'bg-brand-success/15 text-brand-success'
                        : rec.status === 'DECLINED'
                          ? 'bg-brand-error/15 text-brand-error'
                          : 'bg-brand-warning/20 text-brand-warning'
                    }`}
                  >
                    {rec.status}
                  </span>
                </div>

                <p className="rounded-lg bg-white px-3 py-2 text-brand-text">
                  <strong>Teacher note:</strong> {rec.note}
                </p>

                {rec.decisionNote ? (
                  <p className="text-brand-muted">
                    <strong>Admin decision note:</strong> {rec.decisionNote}
                  </p>
                ) : null}

                {mode === 'admin' && rec.status === 'PENDING' ? (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      aria-label={`Decision note for ${rec.student.name}`}
                      placeholder="Decision note (optional)"
                      value={decisionNotes[rec.id] ?? ''}
                      onChange={(e) =>
                        setDecisionNotes((prev) => ({ ...prev, [rec.id]: e.target.value }))
                      }
                      className="flex-1 rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs"
                    />
                    <button
                      type="button"
                      disabled={decideMutation.isPending}
                      onClick={() =>
                        decideMutation.mutate({
                          id: rec.id,
                          status: 'APPROVED',
                          decisionNote: decisionNotes[rec.id],
                        })
                      }
                      className="rounded-lg bg-brand-success px-3 py-1 text-xs font-bold text-white"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={decideMutation.isPending}
                      onClick={() =>
                        decideMutation.mutate({
                          id: rec.id,
                          status: 'DECLINED',
                          decisionNote: decisionNotes[rec.id],
                        })
                      }
                      className="rounded-lg border border-brand-error/40 bg-white px-3 py-1 text-xs font-bold text-brand-error"
                    >
                      Decline
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Student Weekly Report Viewer Panel */}
      {reportStudent ? (
        <div
          aria-label="Ranker student weekly report viewer"
          className="rounded-2xl border-2 border-brand-brown bg-white p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-brand-brown">
                Weekly Study Report — {reportStudent.name} ({reportStudent.loginId})
              </h3>
              <p className="text-xs text-brand-muted">
                Read-only view of the student&apos;s weekly check-in, planned vs completed study time, and topic completion.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {(studentWeeksQuery.data?.weeks ?? []).length > 0 ? (
                <select
                  aria-label="Select report week"
                  value={activeReportWeek}
                  onChange={(e) => setReportWeek(e.target.value)}
                  className="rounded-xl border border-brand-border bg-white px-3 py-1 text-xs font-semibold text-brand-text"
                >
                  {(studentWeeksQuery.data?.weeks ?? []).map((w) => (
                    <option key={w.id} value={w.weekStartDate}>
                      {w.weekStartDate} to {w.weekEndDate}
                    </option>
                  ))}
                </select>
              ) : null}
              <button
                type="button"
                onClick={() => setReportStudent(null)}
                className="rounded-xl border border-brand-border px-3 py-1 text-xs font-semibold text-brand-text"
              >
                Close report
              </button>
            </div>
          </div>

          {studentWeeksQuery.isLoading || studentReportQuery.isLoading ? (
            <p className="text-xs text-brand-muted">Loading weekly report…</p>
          ) : studentWeeksQuery.isError ? (
            <p role="alert" className="text-xs text-brand-error">
              {studentWeeksQuery.error instanceof ApiClientError
                ? studentWeeksQuery.error.message
                : 'Could not load student weekly report.'}
            </p>
          ) : (studentWeeksQuery.data?.weeks ?? []).length === 0 ? (
            <p className="text-xs text-brand-muted">
              This student has not submitted any weekly check-ins yet.
            </p>
          ) : studentReportQuery.data ? (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-brand-blue-pale/50 p-3">
                <div>
                  <strong>Week:</strong> {studentReportQuery.data.report.weekStartDate} to{' '}
                  {studentReportQuery.data.report.weekEndDate}
                  {studentReportQuery.data.checkIn.goalText ? (
                    <div>
                      <strong>Goal:</strong> {studentReportQuery.data.checkIn.goalText}
                    </div>
                  ) : null}
                </div>
                <div className="text-right">
                  <div className="text-base font-bold text-brand-brown">
                    {studentReportQuery.data.report.overall.completionPercentage}% Completed
                  </div>
                  <div className="text-brand-muted">
                    {studentReportQuery.data.report.overall.completedMinutes} /{' '}
                    {studentReportQuery.data.report.overall.plannedMinutes} min •{' '}
                    {studentReportQuery.data.report.overall.skippedCount} skipped
                  </div>
                </div>
              </div>

              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-brand-border text-brand-muted">
                    <th className="py-1.5 pr-3">Topic</th>
                    <th className="py-1.5 pr-3">Level</th>
                    <th className="py-1.5 pr-3">Planned</th>
                    <th className="py-1.5 pr-3">Completed</th>
                    <th className="py-1.5 pr-3">Skipped</th>
                    <th className="py-1.5 text-right">Completion %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-border">
                  {studentReportQuery.data.report.perTopic.map((tp) => (
                    <tr key={tp.topicName}>
                      <td className="py-1.5 pr-3 font-bold text-brand-text">{tp.topicName}</td>
                      <td className="py-1.5 pr-3">{tp.level}</td>
                      <td className="py-1.5 pr-3">{tp.plannedMinutes} min</td>
                      <td className="py-1.5 pr-3">{tp.completedMinutes} min</td>
                      <td className="py-1.5 pr-3">{tp.skippedCount}</td>
                      <td className="py-1.5 text-right font-bold text-brand-brown">
                        {tp.completionPercentage}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
