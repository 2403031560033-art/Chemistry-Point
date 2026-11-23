import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, CSRF_HEADER, CSRF_HEADER_VALUE, getAccessToken } from '../../lib/api/client';
import {
  ApiClientError,
  type AssessmentType,
  type BatchDto,
  type StaffAssessmentDetailDto,
  type StaffAssessmentDto,
  type StaffAssessmentResultsDto,
  type StaffGradingSheetDto,
} from '../../lib/api/types';
import { formatIstSchedule } from '../admin/AdminClassesPage';

interface Props {
  mode: 'admin' | 'teacher';
}

function defaultStartIstLocal(): string {
  // 2 minutes ago in IST so a newly created test can be attempted immediately in demos/E2E
  const d = new Date(Date.now() - 2 * 60_000 + 330 * 60_000);
  return d.toISOString().slice(0, 16);
}

export function StaffAssessmentsPage({ mode }: Props) {
  const queryClient = useQueryClient();
  const basePrefix = mode === 'admin' ? '/admin' : '/teacher';

  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [resultsId, setResultsId] = useState<string | null>(null);
  const [gradingTarget, setGradingTarget] = useState<{
    assessmentId: string;
    attemptId: string;
  } | null>(null);
  const [gradingIndex, setGradingIndex] = useState(0);
  const [gradeMarks, setGradeMarks] = useState('');
  const [gradeComment, setGradeComment] = useState('');

  // Create form state
  const [type, setType] = useState<AssessmentType>('TEST');
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [batchId, setBatchId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [startAt, setStartAt] = useState(defaultStartIstLocal);
  const [durationMinutes, setDurationMinutes] = useState('30');
  const [marksPerCorrect, setMarksPerCorrect] = useState('4');
  const [negativeMarkingEnabled, setNegativeMarkingEnabled] = useState(false);
  const [negativeMarksPerWrong, setNegativeMarksPerWrong] = useState('1');

  // Add MCQ question form state
  const [qPrompt, setQPrompt] = useState('');
  const [qOpt0, setQOpt0] = useState('');
  const [qOpt1, setQOpt1] = useState('');
  const [qOpt2, setQOpt2] = useState('');
  const [qOpt3, setQOpt3] = useState('');
  const [qCorrectIndex, setQCorrectIndex] = useState('0');

  // Add Subjective question form state
  const [sqPrompt, setSqPrompt] = useState('');
  const [sqMaxMarks, setSqMaxMarks] = useState('5');
  const [sqModelAnswer, setSqModelAnswer] = useState('');
  const [sqChecklist, setSqChecklist] = useState('');

  const batchesQuery = useQuery({
    queryKey: [mode, 'batches', 'for-assessments'],
    queryFn: async () => {
      const path = mode === 'admin' ? '/admin/batches?page=1&pageSize=100' : '/teacher/batches';
      const { data } = await apiRequest<BatchDto[]>(path);
      return data;
    },
  });

  const assessmentsQuery = useQuery({
    queryKey: [mode, 'assessments'],
    queryFn: async () => {
      const { data } = await apiRequest<StaffAssessmentDto[]>(`${basePrefix}/assessments`);
      return data;
    },
  });

  const detailQuery = useQuery({
    queryKey: [mode, 'assessments', selectedId],
    enabled: Boolean(selectedId),
    queryFn: async () => {
      const { data } = await apiRequest<StaffAssessmentDetailDto>(
        `${basePrefix}/assessments/${selectedId}`,
      );
      return data;
    },
  });

  const resultsQuery = useQuery({
    queryKey: [mode, 'assessments', resultsId, 'results'],
    enabled: Boolean(resultsId),
    queryFn: async () => {
      const { data } = await apiRequest<StaffAssessmentResultsDto>(
        `${basePrefix}/assessments/${resultsId}/results`,
      );
      return data;
    },
  });

  const gradingQuery = useQuery({
    queryKey: [mode, 'assessments', gradingTarget?.assessmentId, 'grading', gradingTarget?.attemptId],
    enabled: Boolean(gradingTarget),
    queryFn: async () => {
      const { data } = await apiRequest<StaffGradingSheetDto>(
        `${basePrefix}/assessments/${gradingTarget!.assessmentId}/grading/${gradingTarget!.attemptId}`,
      );
      return data;
    },
  });

  const selectedBatch = (batchesQuery.data ?? []).find((b) => b.id === batchId);
  const isBoardsBatch = (selectedBatch?.examTrack ?? 'BOARDS') === 'BOARDS';

  const createMutation = useMutation({
    mutationFn: async () => {
      const resolvedCourseId = courseId || selectedBatch?.courses[0]?.id || '';
      const isTimed = type === 'TEST' || type === 'SUBJECTIVE';
      const allowNeg = type !== 'SUBJECTIVE' && !isBoardsBatch;
      return apiRequest<StaffAssessmentDto>(`${basePrefix}/assessments`, {
        method: 'POST',
        body: {
          type,
          title,
          topic: type === 'QUIZ' ? topic || null : null,
          batchId,
          courseId: resolvedCourseId,
          startAt: isTimed ? startAt : null,
          durationMinutes: durationMinutes ? Number(durationMinutes) : null,
          marksPerCorrect: type === 'SUBJECTIVE' ? 5 : Number(marksPerCorrect) || 4,
          negativeMarkingEnabled: allowNeg ? negativeMarkingEnabled : false,
          negativeMarksPerWrong:
            allowNeg && negativeMarkingEnabled ? Number(negativeMarksPerWrong) || 0 : 0,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Created draft ${data.type} "${data.title}". Add questions below before publishing.`,
      });
      setShowCreate(false);
      setTitle('');
      setTopic('');
      setSelectedId(data.id);
      void queryClient.invalidateQueries({ queryKey: [mode, 'assessments'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to create assessment.',
      });
    },
  });

  const addSubjectiveQuestionMutation = useMutation({
    mutationFn: async () => {
      if (!selectedId) throw new Error('No assessment selected.');
      return apiRequest(`${basePrefix}/assessments/${selectedId}/subjective-questions`, {
        method: 'POST',
        body: {
          prompt: sqPrompt,
          maxMarks: Number(sqMaxMarks) || 5,
          modelAnswer: sqModelAnswer.trim() || null,
          markingChecklist: sqChecklist.trim() || null,
        },
      });
    },
    onSuccess: () => {
      setBanner({ kind: 'success', text: 'Subjective question added.' });
      setSqPrompt('');
      setSqMaxMarks('5');
      setSqModelAnswer('');
      setSqChecklist('');
      void queryClient.invalidateQueries({ queryKey: [mode, 'assessments'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to add subjective question.',
      });
    },
  });

  const saveGradeMutation = useMutation({
    mutationFn: async ({
      assessmentId,
      attemptId,
      questionId,
      marksAwarded,
      comment,
    }: {
      assessmentId: string;
      attemptId: string;
      questionId: string;
      marksAwarded: number;
      comment: string | null;
    }) =>
      apiRequest(
        `${basePrefix}/assessments/${assessmentId}/grading/${attemptId}/questions/${questionId}`,
        {
          method: 'PUT',
          body: { marksAwarded, comment },
        },
      ),
    onSuccess: () => {
      setBanner({ kind: 'success', text: 'Grade saved and audit-logged.' });
      void queryClient.invalidateQueries({ queryKey: [mode, 'assessments'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to save grade.',
      });
    },
  });

  const addQuestionMutation = useMutation({
    mutationFn: async () => {
      if (!selectedId) throw new Error('No assessment selected.');
      return apiRequest(`${basePrefix}/assessments/${selectedId}/questions`, {
        method: 'POST',
        body: {
          prompt: qPrompt,
          options: [qOpt0, qOpt1, qOpt2, qOpt3],
          correctOptionIndex: Number(qCorrectIndex),
        },
      });
    },
    onSuccess: () => {
      setBanner({ kind: 'success', text: 'Question added.' });
      setQPrompt('');
      setQOpt0('');
      setQOpt1('');
      setQOpt2('');
      setQOpt3('');
      setQCorrectIndex('0');
      void queryClient.invalidateQueries({ queryKey: [mode, 'assessments'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to add question.',
      });
    },
  });

  const publishMutation = useMutation({
    mutationFn: async (id: string) =>
      apiRequest<StaffAssessmentDto>(`${basePrefix}/assessments/${id}/publish`, {
        method: 'POST',
      }),
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Published "${data.title}" to enrolled students.` });
      void queryClient.invalidateQueries({ queryKey: [mode, 'assessments'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to publish assessment.',
      });
    },
  });

  const publishResultsMutation = useMutation({
    mutationFn: async (id: string) =>
      apiRequest<StaffAssessmentDto>(`${basePrefix}/assessments/${id}/publish-results`, {
        method: 'POST',
      }),
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Published results for "${data.title}". Students can now see their own marks.`,
      });
      void queryClient.invalidateQueries({ queryKey: [mode, 'assessments'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to publish results.',
      });
    },
  });

  const grantReattemptMutation = useMutation({
    mutationFn: async ({
      assessmentId,
      studentUserId,
      reason,
    }: {
      assessmentId: string;
      studentUserId: string;
      reason: string;
    }) =>
      apiRequest(`${basePrefix}/assessments/${assessmentId}/reattempt-grants`, {
        method: 'POST',
        body: { studentUserId, reason, windowHours: 24 },
      }),
    onSuccess: () => {
      setBanner({ kind: 'success', text: 'Re-attempt granted (24-hour window) and audit-logged.' });
      void queryClient.invalidateQueries({ queryKey: [mode, 'assessments'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to grant re-attempt.',
      });
    },
  });

  const handleExportCsv = async (assessmentId: string) => {
    try {
      const token = getAccessToken();
      const res = await fetch(`/api/v1${basePrefix}/assessments/${assessmentId}/results.csv`, {
        credentials: 'include',
        headers: {
          [CSRF_HEADER]: CSRF_HEADER_VALUE,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!res.ok) throw new Error('Could not export results CSV.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `assessment-results-${assessmentId.slice(0, 8)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to export CSV.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-brown">Tests, Quizzes & Subjective</h1>
          <p className="mt-1 text-sm text-brand-muted">
            Create MCQ tests, topic-wise quizzes (JEE/NEET only), and handwritten subjective tests (15-min upload grace + manual grading).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="rounded-xl bg-brand-blue px-4 py-2.5 text-sm font-bold text-brand-text shadow-sm hover:bg-brand-blue-dark"
        >
          + Create Assessment
        </button>
      </div>

      {banner ? (
        <div
          role={banner.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm font-medium ${
            banner.kind === 'success'
              ? 'border-brand-success/30 bg-brand-success/10 text-brand-success'
              : 'border-brand-error/30 bg-brand-error/10 text-brand-error'
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      {/* Assessments table */}
      <div className="overflow-hidden rounded-2xl border border-brand-border bg-brand-surface shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-brand-border bg-brand-beige/60 text-xs font-bold uppercase text-brand-muted">
            <tr>
              <th className="px-4 py-3">Assessment & Window</th>
              <th className="px-4 py-3">Batch & Track</th>
              <th className="px-4 py-3">Marking</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-brand-border">
            {assessmentsQuery.isLoading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-brand-muted">
                  Loading assessments…
                </td>
              </tr>
            ) : (assessmentsQuery.data ?? []).length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-brand-muted">
                  No tests or quizzes created yet.
                </td>
              </tr>
            ) : (
              (assessmentsQuery.data ?? []).map((a) => (
                <tr key={a.id} className="hover:bg-brand-beige/30">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-brand-blue-pale px-2 py-0.5 text-[11px] font-bold text-brand-text">
                        {a.type}
                      </span>
                      <span className="font-bold text-brand-brown">{a.title}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-brand-muted">
                      {a.questionCount} question(s) • {a.attemptCount} attempt(s)
                      {a.startAt ? ` • Starts ${formatIstSchedule(a.startAt)} IST` : ''}
                      {a.durationMinutes ? ` (${a.durationMinutes} min)` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className="font-semibold text-brand-text">
                      {a.batch.code} — {a.batch.name}
                    </span>
                    <p className="text-brand-muted">{a.batch.examTrack}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {a.type === 'SUBJECTIVE' ? (
                      <span>Subjective (+{a.graceMinutes ?? 15}m grace)</span>
                    ) : (
                      <>
                        +{a.marksPerCorrect} /{' '}
                        {a.negativeMarkingEnabled ? `-${a.negativeMarksPerWrong}` : '0'}
                      </>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className="inline-block rounded-full bg-brand-beige px-2.5 py-0.5 font-bold text-brand-brown">
                      {a.status}
                    </span>
                    {a.type === 'TEST' || a.type === 'SUBJECTIVE' ? (
                      <p className="mt-1 text-[11px] text-brand-muted">
                        Results: {a.resultsPublished ? 'PUBLISHED' : 'PENDING'}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedId(a.id)}
                        className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold text-brand-text hover:bg-brand-beige"
                      >
                        Questions
                      </button>
                      {a.status === 'DRAFT' ? (
                        <button
                          type="button"
                          onClick={() => publishMutation.mutate(a.id)}
                          className="rounded-lg bg-brand-brown px-2.5 py-1 text-xs font-bold text-white hover:bg-brand-brown-hover"
                        >
                          Publish
                        </button>
                      ) : null}
                      {(a.type === 'TEST' || a.type === 'SUBJECTIVE') &&
                      a.status !== 'DRAFT' &&
                      !a.resultsPublished ? (
                        <button
                          type="button"
                          onClick={() => publishResultsMutation.mutate(a.id)}
                          className="rounded-lg bg-brand-blue px-2.5 py-1 text-xs font-bold text-brand-text hover:bg-brand-blue-dark"
                        >
                          Publish Results
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setResultsId(a.id)}
                        className="rounded-lg bg-brand-blue-pale px-2.5 py-1 text-xs font-bold text-brand-text hover:bg-brand-blue"
                      >
                        Results
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Question Builder Drawer/Panel */}
      {selectedId && detailQuery.data ? (
        <section className="space-y-4 rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-brand-brown">
                Questions — {detailQuery.data.title}
              </h2>
              <p className="text-xs text-brand-muted">
                {detailQuery.data.isLocked
                  ? 'Locked: at least one student has attempted this assessment, so questions and marks cannot be modified.'
                  : detailQuery.data.type === 'SUBJECTIVE'
                    ? 'Add subjective questions with max marks, optional model answer, and marking checklist (visible to teachers/Admin only).'
                    : 'Add single-correct MCQ questions (4 options).'}
              </p>
            </div>
            <div className="flex gap-2">
              {detailQuery.data.status === 'DRAFT' ? (
                <button
                  type="button"
                  onClick={() => publishMutation.mutate(detailQuery.data!.id)}
                  className="rounded-xl bg-brand-brown px-3.5 py-2 text-xs font-bold text-white"
                >
                  Publish Assessment
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="rounded-xl border border-brand-border bg-white px-3 py-2 text-xs font-semibold"
              >
                Close
              </button>
            </div>
          </div>

          {detailQuery.data.questions.length > 0 ? (
            <ol className="space-y-2 text-xs">
              {detailQuery.data.questions.map((q) => (
                <li
                  key={q.id}
                  className="rounded-xl border border-brand-border bg-white p-3.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-brand-brown">
                      Q{q.orderIndex}. {q.prompt}
                    </p>
                    <span className="shrink-0 rounded-full bg-brand-beige px-2 py-0.5 text-[11px] font-semibold text-brand-muted">
                      {q.marks ?? detailQuery.data.marksPerCorrect} marks
                    </span>
                  </div>
                  {detailQuery.data.type === 'SUBJECTIVE' ? (
                    <div className="mt-2 space-y-1 text-[11px] text-brand-muted">
                      {q.modelAnswer ? (
                        <p>
                          <span className="font-bold text-brand-text">Model Answer (Staff only):</span>{' '}
                          {q.modelAnswer}
                        </p>
                      ) : null}
                      {q.markingChecklist ? (
                        <p>
                          <span className="font-bold text-brand-text">Marking Checklist:</span>{' '}
                          {q.markingChecklist}
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <ul className="mt-1.5 grid gap-1 sm:grid-cols-2">
                      {q.options.map((opt, idx) => (
                        <li
                          key={idx}
                          className={`rounded-lg px-2 py-1 ${
                            idx === q.correctOptionIndex
                              ? 'bg-brand-success/15 font-bold text-brand-success'
                              : 'bg-brand-beige/40 text-brand-text'
                          }`}
                        >
                          {String.fromCharCode(65 + idx)}. {opt}
                          {idx === q.correctOptionIndex ? ' ✓' : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ol>
          ) : null}

          {!detailQuery.data.isLocked && detailQuery.data.type === 'SUBJECTIVE' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addSubjectiveQuestionMutation.mutate();
              }}
              className="space-y-3 rounded-xl border border-brand-border bg-brand-beige/40 p-4"
            >
              <h3 className="text-sm font-bold text-brand-brown">Add Subjective Question</h3>
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="sm:col-span-3">
                  <label htmlFor="sq-prompt" className="block text-xs font-bold text-brand-text">
                    Question Prompt
                  </label>
                  <input
                    id="sq-prompt"
                    required
                    value={sqPrompt}
                    onChange={(e) => setSqPrompt(e.target.value)}
                    placeholder="e.g. Derive the Nernst equation for a single electrode."
                    className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sq-marks" className="block text-xs font-bold text-brand-text">
                    Max Marks
                  </label>
                  <input
                    id="sq-marks"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={sqMaxMarks}
                    onChange={(e) => setSqMaxMarks(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="sq-model" className="block text-xs font-bold text-brand-text">
                  Model Answer (Optional — Teacher/Admin only, never shown to students)
                </label>
                <textarea
                  id="sq-model"
                  rows={2}
                  value={sqModelAnswer}
                  onChange={(e) => setSqModelAnswer(e.target.value)}
                  placeholder="Reference solution for grading…"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label htmlFor="sq-checklist" className="block text-xs font-bold text-brand-text">
                  Marking Checklist / Keywords (Optional — Teacher/Admin only)
                </label>
                <textarea
                  id="sq-checklist"
                  rows={2}
                  value={sqChecklist}
                  onChange={(e) => setSqChecklist(e.target.value)}
                  placeholder="e.g. 2 marks formula, 2 marks derivation, 1 mark units"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={addSubjectiveQuestionMutation.isPending}
                className="rounded-xl bg-brand-blue px-4 py-2 text-xs font-bold text-brand-text"
              >
                {addSubjectiveQuestionMutation.isPending ? 'Adding…' : 'Add Subjective Question'}
              </button>
            </form>
          ) : null}

          {!detailQuery.data.isLocked && detailQuery.data.type !== 'SUBJECTIVE' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addQuestionMutation.mutate();
              }}
              className="space-y-3 rounded-xl border border-brand-border bg-brand-beige/40 p-4"
            >
              <h3 className="text-sm font-bold text-brand-brown">Add MCQ Question</h3>
              <div>
                <label htmlFor="q-prompt" className="block text-xs font-bold text-brand-text">
                  Question Prompt
                </label>
                <input
                  id="q-prompt"
                  required
                  value={qPrompt}
                  onChange={(e) => setQPrompt(e.target.value)}
                  placeholder="e.g. What is the atomic number of Carbon?"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor="q-opt-0" className="block text-xs font-semibold">Option A</label>
                  <input id="q-opt-0" required value={qOpt0} onChange={(e) => setQOpt0(e.target.value)} className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs" />
                </div>
                <div>
                  <label htmlFor="q-opt-1" className="block text-xs font-semibold">Option B</label>
                  <input id="q-opt-1" required value={qOpt1} onChange={(e) => setQOpt1(e.target.value)} className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs" />
                </div>
                <div>
                  <label htmlFor="q-opt-2" className="block text-xs font-semibold">Option C</label>
                  <input id="q-opt-2" required value={qOpt2} onChange={(e) => setQOpt2(e.target.value)} className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs" />
                </div>
                <div>
                  <label htmlFor="q-opt-3" className="block text-xs font-semibold">Option D</label>
                  <input id="q-opt-3" required value={qOpt3} onChange={(e) => setQOpt3(e.target.value)} className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs" />
                </div>
              </div>
              <div>
                <label htmlFor="q-correct" className="block text-xs font-bold text-brand-text">
                  Correct Option
                </label>
                <select
                  id="q-correct"
                  value={qCorrectIndex}
                  onChange={(e) => setQCorrectIndex(e.target.value)}
                  className="mt-1 rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs"
                >
                  <option value="0">Option A</option>
                  <option value="1">Option B</option>
                  <option value="2">Option C</option>
                  <option value="3">Option D</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={addQuestionMutation.isPending}
                className="rounded-xl bg-brand-blue px-4 py-2 text-xs font-bold text-brand-text"
              >
                {addQuestionMutation.isPending ? 'Adding…' : 'Add Question'}
              </button>
            </form>
          ) : null}
        </section>
      ) : null}

      {/* Results Modal */}
      {resultsId && resultsQuery.data ? (
        <div
          role="dialog"
          aria-label="Assessment Results"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-4xl space-y-4 overflow-y-auto rounded-2xl bg-brand-surface p-6 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-brand-brown">
                Results — {resultsQuery.data.assessment.title}
              </h2>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleExportCsv(resultsId)}
                  className="rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs font-bold"
                >
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={() => setResultsId(null)}
                  className="rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs font-semibold"
                >
                  Close
                </button>
              </div>
            </div>

            <table className="w-full text-left text-xs">
              <thead className="border-b border-brand-border bg-brand-beige/60 font-bold uppercase text-brand-muted">
                <tr>
                  <th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Marks</th>
                  <th className="px-3 py-2">
                    {resultsQuery.data.assessment.type === 'SUBJECTIVE'
                      ? 'Photos / Grading'
                      : 'C / W / U'}
                  </th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border bg-white">
                {resultsQuery.data.rows.map((r) => (
                  <tr key={r.studentUserId}>
                    <td className="px-3 py-2 font-semibold">
                      {r.name} ({r.loginId})
                    </td>
                    <td className="px-3 py-2">
                      {r.status}
                      {r.hasLateUpload ? (
                        <span className="ml-1.5 rounded-full bg-brand-warning/20 px-1.5 py-0.5 text-[10px] font-bold text-brand-brown">
                          LATE UPLOAD
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 font-bold text-brand-brown">
                      {r.totalMarks !== null ? `${r.totalMarks} / ${r.maxMarks}` : '—'}
                    </td>
                    <td className="px-3 py-2">
                      {resultsQuery.data.assessment.type === 'SUBJECTIVE' ? (
                        <span>
                          {r.photoCount ?? 0} photo(s) •{' '}
                          {r.status === 'NOT_ATTEMPTED'
                            ? 'Not attempted'
                            : r.isGraded
                              ? 'Graded'
                              : 'Needs grading'}
                        </span>
                      ) : (
                        `${r.correctCount} / ${r.wrongCount} / ${r.unattemptedCount}`
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex justify-end gap-1.5">
                        {resultsQuery.data.assessment.type === 'SUBJECTIVE' &&
                        r.attemptId &&
                        r.status !== 'NOT_ATTEMPTED' &&
                        r.status !== 'IN_PROGRESS' ? (
                          <button
                            type="button"
                            onClick={() => {
                              setGradingTarget({
                                assessmentId: resultsId,
                                attemptId: r.attemptId!,
                              });
                              setGradingIndex(0);
                              setGradeMarks('');
                              setGradeComment('');
                            }}
                            className="rounded-lg bg-brand-brown px-2.5 py-1 text-[11px] font-bold text-white hover:bg-brand-brown-hover"
                          >
                            {r.isGraded ? 'Review Grade' : 'Grade'}
                          </button>
                        ) : null}
                        {r.status !== 'NOT_ATTEMPTED' ? (
                          <button
                            type="button"
                            onClick={() => {
                              const reason = window.prompt(
                                'Reason for granting a 24h re-attempt (audit-logged):',
                              );
                              if (reason && reason.trim()) {
                                grantReattemptMutation.mutate({
                                  assessmentId: resultsId,
                                  studentUserId: r.studentUserId,
                                  reason: reason.trim(),
                                });
                              }
                            }}
                            className="rounded-lg border border-brand-border px-2 py-1 text-[11px] font-semibold hover:bg-brand-beige"
                          >
                            Grant Re-attempt
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {/* One-Question-At-A-Time Manual Grading Modal (Phase 5C) */}
      {gradingTarget && gradingQuery.data ? (
        (() => {
          const sheet = gradingQuery.data;
          const currentQ = sheet.questions[gradingIndex] ?? sheet.questions[0];
          const displayMarks =
            gradeMarks !== ''
              ? gradeMarks
              : currentQ?.grade
                ? String(currentQ.grade.marksAwarded)
                : '';
          const displayComment =
            gradeComment !== '' ? gradeComment : (currentQ?.grade?.comment ?? '');

          return (
            <div
              role="dialog"
              aria-label="Manual Subjective Grading"
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            >
              <div className="max-h-[92vh] w-full max-w-5xl space-y-4 overflow-y-auto rounded-2xl bg-brand-surface p-6 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-border pb-3">
                  <div>
                    <h2 className="text-lg font-bold text-brand-brown">
                      Manual Grading — {sheet.attempt.student.name} ({sheet.attempt.student.loginId})
                    </h2>
                    <p className="text-xs text-brand-muted">
                      {sheet.assessment.title} • Total: {sheet.attempt.totalMarks} /{' '}
                      {sheet.attempt.maxMarks} •{' '}
                      {sheet.attempt.isGraded ? 'Fully Graded' : 'Grading In Progress'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={gradingIndex <= 0}
                      onClick={() => {
                        setGradingIndex((i) => Math.max(0, i - 1));
                        setGradeMarks('');
                        setGradeComment('');
                      }}
                      className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold disabled:opacity-40"
                    >
                      ← Prev
                    </button>
                    <span className="text-xs font-bold text-brand-brown">
                      Q{gradingIndex + 1} / {sheet.questions.length}
                    </span>
                    <button
                      type="button"
                      disabled={gradingIndex >= sheet.questions.length - 1}
                      onClick={() => {
                        setGradingIndex((i) => Math.min(sheet.questions.length - 1, i + 1));
                        setGradeMarks('');
                        setGradeComment('');
                      }}
                      className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold disabled:opacity-40"
                    >
                      Next →
                    </button>
                    <button
                      type="button"
                      onClick={() => setGradingTarget(null)}
                      className="rounded-lg border border-brand-border bg-white px-3 py-1 text-xs font-semibold"
                    >
                      Close
                    </button>
                  </div>
                </div>

                {currentQ ? (
                  <div className="grid gap-5 md:grid-cols-2">
                    {/* Left: Question + Student Answer Photos */}
                    <div className="space-y-3">
                      <div className="rounded-xl border border-brand-border bg-white p-4">
                        <p className="text-sm font-bold text-brand-brown">
                          Q{currentQ.orderIndex}. {currentQ.prompt}
                        </p>
                        <p className="mt-1 text-xs font-semibold text-brand-muted">
                          Max Marks: {currentQ.maxMarks}
                        </p>
                      </div>

                      <div className="space-y-2">
                        <h3 className="text-xs font-bold uppercase text-brand-muted">
                          Student Answer Photos ({currentQ.photos.length})
                        </h3>
                        {currentQ.photos.length === 0 ? (
                          <p className="rounded-xl border border-brand-border bg-white p-3 text-xs text-brand-muted">
                            No answer photos uploaded for this question.
                          </p>
                        ) : (
                          currentQ.photos.map((p) => (
                            <div
                              key={p.id}
                              className="space-y-1.5 rounded-xl border border-brand-border bg-white p-3"
                            >
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-semibold text-brand-text">
                                  {p.originalName}
                                </span>
                                {p.isLateUpload ? (
                                  <span className="rounded-full bg-brand-warning/20 px-2 py-0.5 font-bold text-brand-brown">
                                    LATE UPLOAD (Grace)
                                  </span>
                                ) : null}
                              </div>
                              <img
                                src={p.url}
                                alt={p.originalName}
                                className="max-h-96 w-full rounded-lg border border-brand-border object-contain"
                              />
                            </div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Right: Model Answer, Checklist & Grade Entry */}
                    <div className="space-y-4">
                      {currentQ.modelAnswer ? (
                        <div className="rounded-xl border border-brand-border bg-brand-beige/40 p-3.5 text-xs">
                          <p className="font-bold text-brand-brown">Model Answer (Teacher Only)</p>
                          <p className="mt-1 whitespace-pre-wrap text-brand-text">
                            {currentQ.modelAnswer}
                          </p>
                        </div>
                      ) : null}

                      {currentQ.markingChecklist ? (
                        <div className="rounded-xl border border-brand-border bg-brand-blue-pale/40 p-3.5 text-xs">
                          <p className="font-bold text-brand-brown">
                            Marking Checklist (Teacher Only)
                          </p>
                          <p className="mt-1 whitespace-pre-wrap text-brand-text">
                            {currentQ.markingChecklist}
                          </p>
                        </div>
                      ) : null}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          saveGradeMutation.mutate({
                            assessmentId: gradingTarget.assessmentId,
                            attemptId: gradingTarget.attemptId,
                            questionId: currentQ.questionId,
                            marksAwarded: Number(displayMarks),
                            comment: displayComment.trim() || null,
                          });
                        }}
                        className="space-y-3 rounded-xl border border-brand-border bg-white p-4"
                      >
                        <h3 className="text-sm font-bold text-brand-brown">Enter Marks</h3>
                        <div>
                          <label
                            htmlFor="grade-marks"
                            className="block text-xs font-bold text-brand-text"
                          >
                            Marks Awarded (0 to {currentQ.maxMarks}, whole number)
                          </label>
                          <input
                            id="grade-marks"
                            type="number"
                            min={0}
                            max={currentQ.maxMarks}
                            step={1}
                            required
                            value={displayMarks}
                            onChange={(e) => setGradeMarks(e.target.value)}
                            className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm font-bold"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="grade-comment"
                            className="block text-xs font-bold text-brand-text"
                          >
                            Teacher Comment (Optional — visible to student after result publish)
                          </label>
                          <textarea
                            id="grade-comment"
                            rows={3}
                            value={displayComment}
                            onChange={(e) => setGradeComment(e.target.value)}
                            placeholder="e.g. Good derivation, remember units."
                            className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={saveGradeMutation.isPending}
                          className="rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-white hover:bg-brand-brown-hover"
                        >
                          {saveGradeMutation.isPending ? 'Saving…' : 'Save Grade'}
                        </button>
                      </form>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          );
        })()
      ) : null}

      {/* Create Assessment Modal */}
      {showCreate ? (
        <div
          role="dialog"
          aria-label="Create Assessment"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="w-full max-w-lg space-y-4 rounded-2xl bg-brand-surface p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-brand-brown">Create Assessment</h2>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="asm-batch" className="block text-xs font-bold text-brand-text">
                  Batch
                </label>
                <select
                  id="asm-batch"
                  required
                  value={batchId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setBatchId(nextId);
                    const b = (batchesQuery.data ?? []).find((x) => x.id === nextId);
                    setCourseId(b?.courses[0]?.id ?? '');
                    if ((b?.examTrack ?? 'BOARDS') === 'BOARDS') {
                      if (type === 'QUIZ') setType('TEST');
                      setNegativeMarkingEnabled(false);
                    }
                  }}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select batch…</option>
                  {(batchesQuery.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name} ({b.examTrack ?? 'BOARDS'})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="asm-course" className="block text-xs font-bold text-brand-text">
                  Course
                </label>
                <select
                  id="asm-course"
                  required
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select course…</option>
                  {(selectedBatch?.courses ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="asm-type" className="block text-xs font-bold text-brand-text">
                  Assessment Type
                </label>
                <select
                  id="asm-type"
                  value={type}
                  onChange={(e) => setType(e.target.value as AssessmentType)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="TEST">TEST (Timed MCQ Window)</option>
                  {!isBoardsBatch ? <option value="QUIZ">QUIZ (JEE/NEET Practice)</option> : null}
                  <option value="SUBJECTIVE">SUBJECTIVE (Handwritten Photo Upload)</option>
                </select>
              </div>
              <div>
                <label htmlFor="asm-title" className="block text-xs font-bold text-brand-text">
                  Title
                </label>
                <input
                  id="asm-title"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Unit Test 1 — Solutions"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>

            {type === 'TEST' || type === 'SUBJECTIVE' ? (
              <div className="space-y-2">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="asm-start" className="block text-xs font-bold text-brand-text">
                      Start Time (IST)
                    </label>
                    <input
                      id="asm-start"
                      type="datetime-local"
                      required
                      value={startAt}
                      onChange={(e) => setStartAt(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="asm-dur" className="block text-xs font-bold text-brand-text">
                      Duration (minutes)
                    </label>
                    <input
                      id="asm-dur"
                      type="number"
                      min={1}
                      max={480}
                      required
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                {type === 'SUBJECTIVE' ? (
                  <p className="text-[11px] font-medium text-brand-muted">
                    Includes an automatic 15-minute photo upload grace period after the writing duration ends.
                  </p>
                ) : null}
              </div>
            ) : (
              <div>
                <label htmlFor="asm-topic" className="block text-xs font-bold text-brand-text">
                  Topic Label
                </label>
                <input
                  id="asm-topic"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. Electrochemistry"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                />
              </div>
            )}

            {type !== 'SUBJECTIVE' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="asm-marks" className="block text-xs font-bold text-brand-text">
                    Marks per Correct
                  </label>
                  <input
                    id="asm-marks"
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={marksPerCorrect}
                    onChange={(e) => setMarksPerCorrect(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                  />
                </div>
                {!isBoardsBatch ? (
                  <div className="space-y-1">
                    <label className="flex items-center gap-2 pt-5 text-xs font-semibold">
                      <input
                        type="checkbox"
                        checked={negativeMarkingEnabled}
                        onChange={(e) => setNegativeMarkingEnabled(e.target.checked)}
                      />
                      Enable negative marking (JEE/NEET)
                    </label>
                    {negativeMarkingEnabled ? (
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={negativeMarksPerWrong}
                        onChange={(e) => setNegativeMarksPerWrong(e.target.value)}
                        placeholder="Negative marks per wrong"
                        className="w-full rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs"
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="rounded-xl bg-brand-blue px-4 py-2 text-sm font-bold text-brand-text"
              >
                {createMutation.isPending ? 'Creating…' : 'Save Draft'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
