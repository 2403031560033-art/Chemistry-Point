import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, CSRF_HEADER, CSRF_HEADER_VALUE, getAccessToken } from '../../lib/api/client';
import {
  ApiClientError,
  type StudentAssessmentItemDto,
  type StudentAttemptPayloadDto,
  type SubjectivePhotoDto,
} from '../../lib/api/types';
import { resizeAnswerPhoto } from '../../lib/image-resize';
import { formatIstSchedule } from '../admin/AdminClassesPage';

export function StudentAssessmentsPage() {
  const queryClient = useQueryClient();
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [activeAttempt, setActiveAttempt] = useState<StudentAttemptPayloadDto | null>(null);
  const [viewedResult, setViewedResult] = useState<StudentAttemptPayloadDto | null>(null);
  const [answers, setAnswers] = useState<Record<string, number | null>>({});
  const [uploadingQuestionId, setUploadingQuestionId] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['student', 'assessments'],
    queryFn: async () => {
      const { data } = await apiRequest<StudentAssessmentItemDto[]>('/student/assessments');
      return data;
    },
    refetchInterval: 30_000,
  });

  const startMutation = useMutation({
    mutationFn: async (assessmentId: string) => {
      return apiRequest<StudentAttemptPayloadDto>(`/student/assessments/${assessmentId}/start`, {
        method: 'POST',
      });
    },
    onSuccess: ({ data }) => {
      setBanner(null);
      setActiveAttempt(data);
      setAnswers(data.savedAnswers);
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not start assessment.',
      });
    },
  });

  const autosaveMutation = useMutation({
    mutationFn: async ({
      attemptId,
      questionId,
      selectedOptionIndex,
    }: {
      attemptId: string;
      questionId: string;
      selectedOptionIndex: number | null;
    }) => {
      return apiRequest(`/student/attempts/${attemptId}/answers`, {
        method: 'PUT',
        body: { answers: [{ questionId, selectedOptionIndex }] },
      });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not save answer.',
      });
    },
  });

  const submitMutation = useMutation({
    mutationFn: async (attemptId: string) => {
      return apiRequest<StudentAttemptPayloadDto>(`/student/attempts/${attemptId}/submit`, {
        method: 'POST',
      });
    },
    onSuccess: ({ data }) => {
      setActiveAttempt(null);
      setBanner({
        kind: 'success',
        text:
          data.resultStatus === 'PUBLISHED' && data.result
            ? `Submitted! Your score: ${data.result.totalMarks} / ${data.result.maxMarks}.`
            : 'Assessment submitted. Result is pending teacher publication.',
      });
      void queryClient.invalidateQueries({ queryKey: ['student', 'assessments'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not submit assessment.',
      });
      void queryClient.invalidateQueries({ queryKey: ['student', 'assessments'] });
    },
  });

  const handleSelectOption = (questionId: string, optionIndex: number) => {
    if (!activeAttempt) return;
    setAnswers((prev) => ({ ...prev, [questionId]: optionIndex }));
    autosaveMutation.mutate({
      attemptId: activeAttempt.attempt.id,
      questionId,
      selectedOptionIndex: optionIndex,
    });
  };

  const handleUploadPhoto = async (questionId: string, rawFile: File) => {
    if (!activeAttempt) return;
    setUploadingQuestionId(questionId);
    setBanner(null);
    try {
      const resized = await resizeAnswerPhoto(rawFile, { maxSide: 1600, quality: 0.8 });
      const form = new FormData();
      form.append('file', resized, resized.name);
      const token = getAccessToken();
      const res = await fetch(
        `/api/v1/student/attempts/${activeAttempt.attempt.id}/questions/${questionId}/photos`,
        {
          method: 'POST',
          credentials: 'include',
          headers: {
            [CSRF_HEADER]: CSRF_HEADER_VALUE,
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: form,
        },
      );
      const body = (await res.json()) as {
        success: boolean;
        message?: string;
        data?: SubjectivePhotoDto;
      };
      if (!res.ok || !body.success || !body.data) {
        throw new Error(body.message || 'Failed to upload answer photo.');
      }
      const newPhoto = body.data;
      setActiveAttempt((prev) =>
        prev ? { ...prev, photos: [...(prev.photos ?? []), newPhoto] } : prev,
      );
      setBanner({
        kind: 'success',
        text: newPhoto.isLateUpload
          ? 'Photo uploaded during the 15-minute grace period (marked as late upload).'
          : 'Answer photo uploaded.',
      });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to upload answer photo.',
      });
    } finally {
      setUploadingQuestionId(null);
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    if (!activeAttempt) return;
    try {
      await apiRequest(`/student/attempts/${activeAttempt.attempt.id}/photos/${photoId}`, {
        method: 'DELETE',
      });
      setActiveAttempt((prev) =>
        prev ? { ...prev, photos: (prev.photos ?? []).filter((p) => p.id !== photoId) } : prev,
      );
      setBanner({ kind: 'success', text: 'Answer photo deleted.' });
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to delete answer photo.',
      });
    }
  };

  const handleViewSubjectiveResult = async (attemptId: string) => {
    try {
      const { data } = await apiRequest<StudentAttemptPayloadDto>(
        `/student/attempts/${attemptId}`,
      );
      setViewedResult(data);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not load result breakdown.',
      });
    }
  };

  if (activeAttempt) {
    return (
      <div className="space-y-5">
        <div className="rounded-2xl border-2 border-brand-brown bg-brand-surface p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="rounded-full bg-brand-blue-pale px-2.5 py-0.5 text-[11px] font-bold text-brand-text">
                {activeAttempt.assessment.type} • Attempt #{activeAttempt.attempt.attemptNumber}
              </span>
              <h1 className="mt-1 text-xl font-bold text-brand-brown">
                {activeAttempt.assessment.title}
              </h1>
            </div>
            {activeAttempt.attempt.deadlineAt ? (
              <span className="rounded-xl bg-brand-warning/20 px-3 py-1.5 text-xs font-bold text-brand-brown">
                Deadline: {formatIstSchedule(activeAttempt.attempt.deadlineAt)} IST
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-brand-muted">
            {activeAttempt.assessment.type === 'SUBJECTIVE' ? (
              <>
                Upload up to 4 clear JPG or PNG photos per question (max 5 MB each; resized
                automatically before upload). Includes a 15-minute upload grace period after the
                writing window ends.
              </>
            ) : (
              <>
                Answers save automatically as you select options. Marking: +
                {activeAttempt.assessment.marksPerCorrect} correct
                {activeAttempt.assessment.negativeMarkingEnabled
                  ? `, -${activeAttempt.assessment.negativeMarksPerWrong} wrong`
                  : ', no negative marking'}
                , 0 unattempted.
              </>
            )}
          </p>
        </div>

        {banner ? (
          <div
            role={banner.kind === 'error' ? 'alert' : 'status'}
            className={`rounded-xl border px-4 py-3 text-xs font-medium ${
              banner.kind === 'success'
                ? 'border-brand-success/30 bg-brand-success/10 text-brand-success'
                : 'border-brand-error/30 bg-brand-error/10 text-brand-error'
            }`}
          >
            {banner.text}
          </div>
        ) : null}

        <div className="space-y-4">
          {activeAttempt.questions.map((q) => (
            <div
              key={q.id}
              className="space-y-3 rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-bold text-brand-brown">
                  Q{q.orderIndex}. {q.prompt}
                </p>
                <span className="shrink-0 rounded-full bg-brand-beige px-2 py-0.5 text-[11px] font-semibold text-brand-muted">
                  {q.marks} marks
                </span>
              </div>

              {q.imageUrl ? (
                <img
                  src={q.imageUrl}
                  alt={`Diagram for question ${q.orderIndex}`}
                  className="max-h-64 rounded-xl border border-brand-border object-contain"
                />
              ) : null}

              {activeAttempt.assessment.type === 'SUBJECTIVE' ? (
                <div className="space-y-3">
                  {(() => {
                    const qPhotos = (activeAttempt.photos ?? []).filter(
                      (p) => p.questionId === q.id,
                    );
                    return (
                      <>
                        {qPhotos.length > 0 ? (
                          <div className="grid gap-2 sm:grid-cols-2">
                            {qPhotos.map((p) => (
                              <div
                                key={p.id}
                                className="space-y-1.5 rounded-xl border border-brand-border bg-brand-beige/30 p-2.5 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate font-semibold text-brand-text">
                                    {p.originalName}
                                  </span>
                                  <div className="flex items-center gap-1.5">
                                    {p.isLateUpload ? (
                                      <span className="rounded-full bg-brand-warning/20 px-1.5 py-0.5 text-[10px] font-bold text-brand-brown">
                                        LATE
                                      </span>
                                    ) : null}
                                    <button
                                      type="button"
                                      onClick={() => void handleDeletePhoto(p.id)}
                                      className="inline-flex min-h-[44px] items-center rounded-lg border border-brand-border bg-white px-2.5 py-1 text-[11px] font-semibold text-brand-error hover:bg-brand-error/10"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </div>
                                <img
                                  src={p.url}
                                  alt={p.originalName}
                                  className="max-h-48 w-full rounded-lg border border-brand-border bg-white object-contain"
                                />
                              </div>
                            ))}
                          </div>
                        ) : null}

                        {qPhotos.length < 4 ? (
                          <div>
                            <label
                              htmlFor={`photo-upload-${q.id}`}
                              className="block text-xs font-bold text-brand-text"
                            >
                              Upload Answer Photo ({qPhotos.length}/4)
                            </label>
                            <input
                              id={`photo-upload-${q.id}`}
                              type="file"
                              accept="image/jpeg,image/png"
                              disabled={uploadingQuestionId === q.id}
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) void handleUploadPhoto(q.id, file);
                                e.target.value = '';
                              }}
                              className="mt-1 block min-h-[44px] w-full text-xs text-brand-muted file:mr-3 file:min-h-[44px] file:rounded-lg file:border-0 file:bg-brand-blue-pale file:px-3 file:py-2 file:text-xs file:font-bold file:text-brand-text"
                            />
                            {uploadingQuestionId === q.id ? (
                              <p className="mt-1 text-[11px] text-brand-muted">
                                Resizing & uploading photo…
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <p className="text-[11px] font-semibold text-brand-muted">
                            Maximum 4 photos uploaded for this question. Delete one to replace it.
                          </p>
                        )}
                      </>
                    );
                  })()}
                </div>
              ) : (
                <div className="space-y-2">
                  {q.options.map((opt, idx) => {
                    const checked = answers[q.id] === idx;
                    return (
                      <label
                        key={idx}
                        className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs transition ${
                          checked
                            ? 'border-brand-brown bg-brand-blue-pale font-bold text-brand-brown'
                            : 'border-brand-border bg-white text-brand-text hover:bg-brand-beige/40'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`q-${q.id}`}
                          checked={checked}
                          onChange={() => handleSelectOption(q.id, idx)}
                        />
                        <span>
                          {String.fromCharCode(65 + idx)}. {opt}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setActiveAttempt(null)}
            className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-4 py-2.5 text-xs font-semibold"
          >
            Back to list
          </button>
          <button
            type="button"
            disabled={submitMutation.isPending}
            onClick={() => submitMutation.mutate(activeAttempt.attempt.id)}
            className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-5 py-2.5 text-xs font-bold text-white hover:bg-brand-brown-hover"
          >
            {submitMutation.isPending ? 'Submitting…' : 'Submit Assessment'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-brand-brown">Tests & Quizzes</h1>
        <p className="mt-1 text-xs text-brand-muted">
          Published MCQ tests, practice quizzes, and handwritten subjective tests for your active batches.
        </p>
      </div>

      {banner ? (
        <div
          role={banner.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            banner.kind === 'success'
              ? 'border-brand-success/30 bg-brand-success/10 text-brand-success'
              : 'border-brand-error/30 bg-brand-error/10 text-brand-error'
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      {listQuery.isLoading ? (
        <p className="text-xs text-brand-muted">Loading tests & quizzes…</p>
      ) : (listQuery.data ?? []).length === 0 ? (
        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 text-xs text-brand-muted">
          No tests or quizzes published for your batches yet.
        </div>
      ) : (
        <div className="space-y-3">
          {(listQuery.data ?? []).map((a) => {
            const canStartOrResume =
              a.status === 'PUBLISHED' &&
              (a.resultStatus === 'NOT_ATTEMPTED' ||
                a.resultStatus === 'IN_PROGRESS' ||
                a.hasActiveReattemptGrant);

            return (
              <div
                key={a.id}
                className="space-y-2.5 rounded-2xl border border-brand-border bg-brand-surface p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-brand-blue-pale px-2.5 py-0.5 text-[11px] font-bold text-brand-text">
                      {a.type}
                    </span>
                    <span className="text-sm font-bold text-brand-brown">{a.title}</span>
                  </div>
                  <span className="rounded-full bg-brand-beige px-2.5 py-0.5 text-[11px] font-semibold text-brand-muted">
                    {a.batch.code} ({a.batch.examTrack})
                  </span>
                </div>

                <p className="text-xs text-brand-muted">
                  {a.questionCount} question(s)
                  {a.type === 'SUBJECTIVE'
                    ? ' • Handwritten photo upload (+15 min grace)'
                    : ` • +${a.marksPerCorrect} correct${a.negativeMarkingEnabled ? `, -${a.negativeMarksPerWrong} wrong` : ''}`}
                  {a.startAt ? ` • Starts ${formatIstSchedule(a.startAt)} IST` : ''}
                  {a.durationMinutes ? ` • ${a.durationMinutes} min` : ''}
                </p>

                {a.resultStatus === 'PENDING' ? (
                  <p className="rounded-xl bg-brand-warning/15 px-3 py-2 text-xs font-semibold text-brand-brown">
                    {a.type === 'SUBJECTIVE'
                      ? 'Submitted — result pending teacher grading & publication.'
                      : 'Submitted — result pending teacher publication.'}
                  </p>
                ) : null}

                {a.resultStatus === 'PUBLISHED' && a.myResult ? (
                  <div className="space-y-2 rounded-xl border border-brand-success/30 bg-brand-success/10 p-3 text-xs">
                    <p className="font-bold text-brand-brown">
                      Your Score: {a.myResult.totalMarks} / {a.myResult.maxMarks}
                      {a.myResult.isNotAttempted ? ' (NOT ATTEMPTED)' : ''}
                    </p>
                    {a.type === 'SUBJECTIVE' ? (
                      a.myLatestAttempt ? (
                        <button
                          type="button"
                          onClick={() => void handleViewSubjectiveResult(a.myLatestAttempt!.id)}
                          className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-brown bg-white px-3.5 py-2 text-xs font-bold text-brand-brown hover:bg-brand-beige"
                        >
                          View Per-Question Marks & Comments
                        </button>
                      ) : null
                    ) : (
                      <p className="mt-0.5 text-[11px] text-brand-text">
                        Correct: {a.myResult.correctCount} • Wrong: {a.myResult.wrongCount} •
                        Unattempted: {a.myResult.unattemptedCount} • Negative deducted:{' '}
                        {a.myResult.negativeMarksDeducted}
                      </p>
                    )}
                  </div>
                ) : null}

                {canStartOrResume ? (
                  <div>
                    <button
                      type="button"
                      disabled={startMutation.isPending}
                      onClick={() => startMutation.mutate(a.id)}
                      className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-white transition hover:bg-brand-brown-hover"
                    >
                      {a.resultStatus === 'IN_PROGRESS'
                        ? 'Resume Attempt'
                        : a.hasActiveReattemptGrant
                          ? 'Start Re-attempt'
                          : 'Start Assessment'}
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {viewedResult && viewedResult.result ? (
        <div
          role="dialog"
          aria-label="Subjective Result Breakdown"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-brand-surface p-6 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-brand-brown">
                  {viewedResult.assessment.title} — Your Marks
                </h2>
                <p className="text-xs font-bold text-brand-success">
                  Total: {viewedResult.result.totalMarks} / {viewedResult.result.maxMarks}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewedResult(null)}
                className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-3.5 py-2 text-xs font-semibold"
              >
                Close
              </button>
            </div>
            <div className="space-y-2.5">
              {(viewedResult.result.questionGrades ?? []).map((g) => (
                <div
                  key={g.questionId}
                  className="rounded-xl border border-brand-border bg-white p-3.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-brand-brown">
                      Q{g.orderIndex}. {g.prompt}
                    </p>
                    <span className="shrink-0 rounded-full bg-brand-success/15 px-2.5 py-0.5 font-bold text-brand-success">
                      {g.marksAwarded} / {g.maxMarks}
                    </span>
                  </div>
                  {g.comment ? (
                    <p className="mt-1.5 text-brand-text">
                      <span className="font-semibold text-brand-muted">Teacher comment:</span>{' '}
                      {g.comment}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
