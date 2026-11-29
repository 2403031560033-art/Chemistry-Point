import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import { ActionMenu, buildClassActionMenuItems } from '../../components/ui/ActionMenu';
import {
  ApiClientError,
  type BatchDto,
  type ClassJoinsListDto,
  type ClassSessionDto,
  type ClassStatus,
  type ClassType,
  type RecordedLectureDto,
  type SignedFileAccessDto,
  type StudyMaterialDto,
} from '../../lib/api/types';
import { formatFileSize, formatIstSchedule } from '../admin/AdminClassesPage';
import { AttendanceSheetModal } from '../attendance/AttendanceSheetModal';

/**
 * Teacher Live Classes & Schedule page (`coachingos_teacher_mockup.png` menu item: "Live classes").
 */
export function TeacherSchedulePage() {
  const queryClient = useQueryClient();
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [batchId, setBatchId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [classType, setClassType] = useState<ClassType>('LIVE');
  const [scheduledStart, setScheduledStart] = useState(
    () => `${new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)}T10:00`,
  );
  const [scheduledEnd, setScheduledEnd] = useState(
    () => `${new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)}T11:30`,
  );
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [isPublished, setIsPublished] = useState(false);
  const [joinsClassId, setJoinsClassId] = useState<string | null>(null);
  const [attendanceClassId, setAttendanceClassId] = useState<string | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['teacher', 'batches'],
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto[]>('/teacher/batches');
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

  const joinsQuery = useQuery({
    queryKey: ['teacher', 'classes', joinsClassId, 'joins'],
    enabled: Boolean(joinsClassId),
    queryFn: async () => {
      const { data } = await apiRequest<ClassJoinsListDto>(
        `/teacher/classes/${joinsClassId}/joins`,
      );
      return data;
    },
  });

  const selectedBatch = (batchesQuery.data ?? []).find((b) => b.id === batchId);

  const createMutation = useMutation({
    mutationFn: async () => {
      const resolvedCourseId = courseId || selectedBatch?.courses[0]?.id || '';
      return apiRequest<ClassSessionDto>('/teacher/classes', {
        method: 'POST',
        body: {
          batchId,
          courseId: resolvedCourseId,
          title,
          description: description || null,
          classType,
          scheduledStart,
          scheduledEnd,
          youtubeUrl: classType === 'LIVE' ? youtubeUrl : null,
          isPublished,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Scheduled class "${data.title}" (${data.isPublished ? 'Published' : 'Draft'}).`,
      });
      setShowCreate(false);
      setTitle('');
      setDescription('');
      setYoutubeUrl('');
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'classes'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text:
          err instanceof ApiClientError
            ? err.message
            : 'Could not schedule class. Check for batch/teacher time conflicts.',
      });
    },
  });

  const togglePublishMutation = useMutation({
    mutationFn: async ({ id, nextPublished }: { id: string; nextPublished: boolean }) => {
      return apiRequest<ClassSessionDto>(`/teacher/classes/${id}`, {
        method: 'PATCH',
        body: { isPublished: nextPublished },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Class "${data.title}" is now ${data.isPublished ? 'Published' : 'Draft'}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'classes'] });
    },
  });

  const changeStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: ClassStatus }) => {
      return apiRequest<ClassSessionDto>(`/teacher/classes/${id}/status`, {
        method: 'PATCH',
        body: { status },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Class "${data.title}" is now ${data.status}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'classes'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to update class status.',
      });
    },
  });

  const publishRecordingMutation = useMutation({
    mutationFn: async (id: string) => {
      return apiRequest<RecordedLectureDto>(`/teacher/classes/${id}/publish-recording`, {
        method: 'POST',
        body: {},
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Published recording "${data.title}" to batch students.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'lectures'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to publish recording.',
      });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-brown">Live Classes & Class Schedule</h1>
          <p className="mt-1 text-sm text-brand-muted">
            Schedule live or offline classes for your assigned batches. Overlapping classes are blocked automatically. All times are in Indian Standard Time.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="rounded-xl bg-brand-blue px-4 py-2.5 text-sm font-bold text-brand-text shadow-sm hover:bg-brand-blue-dark"
        >
          + Schedule Class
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

      <div className="overflow-hidden rounded-2xl border border-brand-border bg-brand-surface shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-brand-border bg-brand-beige/60 text-xs font-bold uppercase text-brand-muted">
            <tr>
              <th className="px-4 py-3">Class & IST Schedule</th>
              <th className="px-4 py-3">Batch & Course</th>
              <th className="px-4 py-3">Type / Details</th>
              <th className="px-4 py-3">Publish State</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-brand-border">
            {classesQuery.isLoading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-brand-muted">
                  Loading class schedule…
                </td>
              </tr>
            ) : (classesQuery.data ?? []).length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-brand-muted">
                  No classes scheduled for your assigned batches yet.
                </td>
              </tr>
            ) : (
              (classesQuery.data ?? []).map((c) => (
                <tr key={c.id} className="hover:bg-brand-beige/30">
                  <td className="px-4 py-3">
                    <p className="font-bold text-brand-brown">{c.title}</p>
                    <p className="text-xs text-brand-muted">
                      {formatIstSchedule(c.scheduledStart)} ({c.durationMinutes} min)
                    </p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className="font-semibold text-brand-text">
                      {c.batch.code} — {c.batch.name}
                    </span>
                    <p className="text-brand-muted">{c.course.title}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className="inline-block rounded-full bg-brand-blue-pale px-2.5 py-0.5 font-bold text-brand-text">
                      {c.classType}
                    </span>
                    {c.classType === 'LIVE' && c.youtubeVideoId ? (
                      <p className="mt-1 font-mono text-brand-muted">YT ID: {c.youtubeVideoId}</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span
                      className={`inline-block rounded-full px-2.5 py-0.5 font-bold ${
                        c.isPublished
                          ? 'bg-brand-success/15 text-brand-success'
                          : 'bg-brand-warning/15 text-brand-warning'
                      }`}
                    >
                      {c.isPublished ? 'PUBLISHED' : 'DRAFT'}
                    </span>
                    <p className="mt-1 font-bold text-brand-brown">{c.status}</p>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center justify-end gap-2">
                      {c.status === 'SCHEDULED' && c.isPublished ? (
                        c.classType === 'LIVE' ? (
                          <button
                            type="button"
                            onClick={() =>
                              changeStatusMutation.mutate({ id: c.id, status: 'LIVE' })
                            }
                            className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-3.5 py-2 text-xs font-bold text-white transition hover:bg-brand-brown-hover"
                          >
                            Go Live
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setAttendanceClassId(c.id)}
                            className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-blue-pale px-3.5 py-2 text-xs font-bold text-brand-text transition hover:bg-brand-blue"
                          >
                            Attendance
                          </button>
                        )
                      ) : c.status === 'SCHEDULED' && !c.isPublished ? (
                        <button
                          type="button"
                          onClick={() =>
                            togglePublishMutation.mutate({
                              id: c.id,
                              nextPublished: true,
                            })
                          }
                          className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-3.5 py-2 text-xs font-bold text-white transition hover:bg-brand-brown-hover"
                        >
                          Publish to Students
                        </button>
                      ) : c.status === 'LIVE' ? (
                        <button
                          type="button"
                          onClick={() =>
                            changeStatusMutation.mutate({ id: c.id, status: 'COMPLETED' })
                          }
                          className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-blue px-3.5 py-2 text-xs font-bold text-brand-text transition hover:bg-brand-blue-dark"
                        >
                          End Class
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setAttendanceClassId(c.id)}
                          className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-blue-pale px-3.5 py-2 text-xs font-bold text-brand-text transition hover:bg-brand-blue"
                        >
                          Attendance
                        </button>
                      )}
                      <ActionMenu
                        personName={c.title}
                        items={buildClassActionMenuItems({
                          classType: c.classType,
                          status: c.status,
                          isPublished: c.isPublished,
                          publishLabel: 'Publish to Students',
                          unpublishLabel: 'Move to Draft',
                          onGoLive: () =>
                            changeStatusMutation.mutate({ id: c.id, status: 'LIVE' }),
                          onPublishRecording: () => publishRecordingMutation.mutate(c.id),
                          onAttendance: () => setAttendanceClassId(c.id),
                          onViewJoins: () => setJoinsClassId(c.id),
                          onTogglePublish: () =>
                            togglePublishMutation.mutate({
                              id: c.id,
                              nextPublished: !c.isPublished,
                            }),
                        })}
                      />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {attendanceClassId ? (
        <AttendanceSheetModal
          mode="teacher"
          classId={attendanceClassId}
          onClose={() => setAttendanceClassId(null)}
        />
      ) : null}

      {joinsClassId ? (
        <div
          role="dialog"
          aria-label="Class Join Records"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-lg space-y-4 rounded-2xl bg-brand-surface p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-brand-brown">
                Live Class Join Evidence ({joinsQuery.data?.totalJoins ?? 0})
              </h2>
              <button
                type="button"
                onClick={() => setJoinsClassId(null)}
                className="rounded-lg border border-brand-border bg-white px-3 py-1 text-xs font-semibold"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-brand-muted">
              Join records capture each student&apos;s first join time while the class was live, helping you verify attendance.
            </p>
            {joinsQuery.isLoading ? (
              <p className="text-xs text-brand-muted">Loading join records…</p>
            ) : (joinsQuery.data?.joins ?? []).length === 0 ? (
              <p className="text-xs text-brand-muted">No students have joined this class yet.</p>
            ) : (
              <ul className="max-h-64 divide-y divide-brand-border overflow-y-auto text-xs">
                {(joinsQuery.data?.joins ?? []).map((j) => (
                  <li key={j.id} className="flex items-center justify-between py-2">
                    <span className="font-semibold text-brand-text">
                      {j.name} ({j.loginId})
                    </span>
                    <span className="text-brand-muted">{formatIstSchedule(j.joinedAt)} IST</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}

      {showCreate ? (
        <div
          role="dialog"
          aria-label="Schedule Class"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="w-full max-w-lg space-y-4 rounded-2xl bg-brand-surface p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-brand-brown">Schedule Class (IST)</h2>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="t-cls-batch" className="block text-xs font-bold text-brand-text">
                  Batch
                </label>
                <select
                  id="t-cls-batch"
                  required
                  value={batchId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setBatchId(nextId);
                    const b = (batchesQuery.data ?? []).find((x) => x.id === nextId);
                    setCourseId(b?.courses[0]?.id ?? '');
                  }}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select assigned batch…</option>
                  {(batchesQuery.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="t-cls-course" className="block text-xs font-bold text-brand-text">
                  Course
                </label>
                <select
                  id="t-cls-course"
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
                <label htmlFor="t-cls-title" className="block text-xs font-bold text-brand-text">
                  Class Title
                </label>
                <input
                  id="t-cls-title"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="t-cls-type" className="block text-xs font-bold text-brand-text">
                  Class Type
                </label>
                <select
                  id="t-cls-type"
                  value={classType}
                  onChange={(e) => setClassType(e.target.value as ClassType)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="LIVE">Live Online Class</option>
                  <option value="OFFLINE">Offline Classroom</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="t-cls-start" className="block text-xs font-bold text-brand-text">
                  Start Time (IST)
                </label>
                <input
                  id="t-cls-start"
                  type="datetime-local"
                  required
                  value={scheduledStart}
                  onChange={(e) => setScheduledStart(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="t-cls-end" className="block text-xs font-bold text-brand-text">
                  End Time (IST)
                </label>
                <input
                  id="t-cls-end"
                  type="datetime-local"
                  required
                  value={scheduledEnd}
                  onChange={(e) => setScheduledEnd(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>

            {classType === 'LIVE' ? (
              <div>
                <label htmlFor="t-cls-yt" className="block text-xs font-bold text-brand-text">
                  YouTube Unlisted Link or 11-char Video ID
                </label>
                <input
                  id="t-cls-yt"
                  required
                  value={youtubeUrl}
                  onChange={(e) => setYoutubeUrl(e.target.value)}
                  placeholder="https://youtu.be/<video-id>"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                />
              </div>
            ) : null}

            <label className="flex items-center gap-2 text-xs font-semibold text-brand-text">
              <input
                type="checkbox"
                checked={isPublished}
                onChange={(e) => setIsPublished(e.target.checked)}
              />
              Publish immediately (visible to enrolled students)
            </label>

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
                {createMutation.isPending ? 'Saving…' : 'Save Class'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Teacher Upload Notes & Study Material page (`coachingos_teacher_mockup.png` menu item: "Upload notes").
 */
export function TeacherMaterialsPage() {
  const queryClient = useQueryClient();
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [showUpload, setShowUpload] = useState(false);
  const [batchId, setBatchId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isPublished, setIsPublished] = useState(true);
  const [file, setFile] = useState<File | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['teacher', 'batches'],
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto[]>('/teacher/batches');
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

  const selectedBatch = (batchesQuery.data ?? []).find((b) => b.id === batchId);

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('Please choose a file.');
      const resolvedCourseId = courseId || selectedBatch?.courses[0]?.id || '';
      const form = new FormData();
      form.append('batchId', batchId);
      form.append('courseId', resolvedCourseId);
      form.append('title', title);
      if (description) form.append('description', description);
      form.append('isPublished', String(isPublished));
      form.append('file', file);
      return apiRequest<StudyMaterialDto>('/teacher/materials', {
        method: 'POST',
        body: form,
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Uploaded study material "${data.title}" (${data.originalName}).`,
      });
      setShowUpload(false);
      setTitle('');
      setDescription('');
      setFile(null);
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'materials'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to upload study material.',
      });
    },
  });

  const handleDownload = async (id: string) => {
    try {
      const { data } = await apiRequest<SignedFileAccessDto>(`/files/${id}/access`);
      window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to open download link.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-brown">Upload Notes & Study Material</h1>
          <p className="mt-1 text-sm text-brand-muted">
            Upload PDF, Word, PowerPoint, JPG or PNG study notes (up to 25 MB) for your assigned batches.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowUpload(true)}
          className="rounded-xl bg-brand-blue px-4 py-2.5 text-sm font-bold text-brand-text shadow-sm hover:bg-brand-blue-dark"
        >
          + Upload Notes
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

      <div className="overflow-hidden rounded-2xl border border-brand-border bg-brand-surface shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-brand-border bg-brand-beige/60 text-xs font-bold uppercase text-brand-muted">
            <tr>
              <th className="px-4 py-3">Material Title & File</th>
              <th className="px-4 py-3">Batch & Course</th>
              <th className="px-4 py-3">Visibility</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-brand-border">
            {materialsQuery.isLoading ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-brand-muted">
                  Loading study materials…
                </td>
              </tr>
            ) : (materialsQuery.data ?? []).length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-brand-muted">
                  No study materials uploaded yet.
                </td>
              </tr>
            ) : (
              (materialsQuery.data ?? []).map((m) => (
                <tr key={m.id} className="hover:bg-brand-beige/30">
                  <td className="px-4 py-3">
                    <p className="font-bold text-brand-brown">{m.title}</p>
                    <p className="text-xs text-brand-muted">
                      {m.originalName} ({formatFileSize(m.sizeBytes)})
                    </p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className="font-semibold text-brand-text">
                      {m.batch.code} — {m.batch.name}
                    </span>
                    <p className="text-brand-muted">{m.course.title}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span
                      className={`inline-block rounded-full px-2.5 py-0.5 font-bold ${
                        m.isPublished
                          ? 'bg-brand-success/15 text-brand-success'
                          : 'bg-brand-warning/15 text-brand-warning'
                      }`}
                    >
                      {m.isPublished ? 'PUBLISHED' : 'DRAFT'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void handleDownload(m.id)}
                      className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-blue px-3.5 py-2 text-xs font-bold text-brand-text transition hover:bg-brand-blue-dark"
                    >
                      Download
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showUpload ? (
        <div
          role="dialog"
          aria-label="Upload Notes"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              uploadMutation.mutate();
            }}
            className="w-full max-w-lg space-y-4 rounded-2xl bg-brand-surface p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-brand-brown">Upload Notes / Study Material</h2>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="t-mat-batch" className="block text-xs font-bold text-brand-text">
                  Assigned Batch
                </label>
                <select
                  id="t-mat-batch"
                  required
                  value={batchId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setBatchId(nextId);
                    const b = (batchesQuery.data ?? []).find((x) => x.id === nextId);
                    setCourseId(b?.courses[0]?.id ?? '');
                  }}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select assigned batch…</option>
                  {(batchesQuery.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="t-mat-course" className="block text-xs font-bold text-brand-text">
                  Course
                </label>
                <select
                  id="t-mat-course"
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

            <div>
              <label htmlFor="t-mat-title" className="block text-xs font-bold text-brand-text">
                Material Title
              </label>
              <input
                id="t-mat-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="t-mat-file" className="block text-xs font-bold text-brand-text">
                File (PDF, DOC/DOCX, PPT/PPTX, JPG, PNG — Max 25 MB)
              </label>
              <input
                id="t-mat-file"
                type="file"
                required
                accept=".pdf,.doc,.docx,.ppt,.pptx,.jpg,.jpeg,.png"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-brand-text">
              <input
                type="checkbox"
                checked={isPublished}
                onChange={(e) => setIsPublished(e.target.checked)}
              />
              Publish immediately to enrolled students
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowUpload(false)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploadMutation.isPending}
                className="rounded-xl bg-brand-blue px-4 py-2 text-sm font-bold text-brand-text"
              >
                {uploadMutation.isPending ? 'Uploading…' : 'Upload Material'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Teacher Recorded Lectures page (`coachingos_teacher_mockup.png` menu item: "Recorded lectures").
 */
export function TeacherLecturesPage() {
  const queryClient = useQueryClient();
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [batchId, setBatchId] = useState('');
  const [courseId, setCourseId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('');

  const batchesQuery = useQuery({
    queryKey: ['teacher', 'batches'],
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto[]>('/teacher/batches');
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

  const selectedBatch = (batchesQuery.data ?? []).find((b) => b.id === batchId);

  const createMutation = useMutation({
    mutationFn: async () => {
      const resolvedCourseId = courseId || selectedBatch?.courses[0]?.id || '';
      return apiRequest<RecordedLectureDto>('/teacher/lectures', {
        method: 'POST',
        body: {
          batchId,
          courseId: resolvedCourseId,
          title,
          description: description || null,
          youtubeUrl,
          durationMinutes: durationMinutes ? Number(durationMinutes) : null,
          isPublished: true,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Added recorded lecture "${data.title}" (YouTube ID: ${data.youtubeVideoId}).`,
      });
      setShowCreate(false);
      setTitle('');
      setDescription('');
      setYoutubeUrl('');
      setDurationMinutes('');
      void queryClient.invalidateQueries({ queryKey: ['teacher', 'lectures'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to save recorded lecture.',
      });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-brown">Recorded Lectures</h1>
          <p className="mt-1 text-sm text-brand-muted">
            Add recorded lecture links for your assigned batches so enrolled students can watch them inside the portal.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="rounded-xl bg-brand-blue px-4 py-2.5 text-sm font-bold text-brand-text shadow-sm hover:bg-brand-blue-dark"
        >
          + Add Recorded Lecture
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

      <div className="overflow-hidden rounded-2xl border border-brand-border bg-brand-surface shadow-sm">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-brand-border bg-brand-beige/60 text-xs font-bold uppercase text-brand-muted">
            <tr>
              <th className="px-4 py-3">Lecture Title</th>
              <th className="px-4 py-3">Batch & Course</th>
              <th className="px-4 py-3">YouTube Video ID</th>
              <th className="px-4 py-3">Visibility</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-brand-border">
            {lecturesQuery.isLoading ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-brand-muted">
                  Loading recorded lectures…
                </td>
              </tr>
            ) : (lecturesQuery.data ?? []).length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-brand-muted">
                  No recorded lectures added yet.
                </td>
              </tr>
            ) : (
              (lecturesQuery.data ?? []).map((l) => (
                <tr key={l.id} className="hover:bg-brand-beige/30">
                  <td className="px-4 py-3">
                    <p className="font-bold text-brand-brown">{l.title}</p>
                    {l.durationMinutes ? (
                      <p className="text-xs text-brand-muted">{l.durationMinutes} mins</p>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className="font-semibold text-brand-text">
                      {l.batch.code} — {l.batch.name}
                    </span>
                    <p className="text-brand-muted">{l.course.title}</p>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-brand-text">
                    {l.youtubeVideoId}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span
                      className={`inline-block rounded-full px-2.5 py-0.5 font-bold ${
                        l.isPublished
                          ? 'bg-brand-success/15 text-brand-success'
                          : 'bg-brand-warning/15 text-brand-warning'
                      }`}
                    >
                      {l.isPublished ? 'PUBLISHED' : 'DRAFT'}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showCreate ? (
        <div
          role="dialog"
          aria-label="Add Recorded Lecture"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate();
            }}
            className="w-full max-w-lg space-y-4 rounded-2xl bg-brand-surface p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-brand-brown">Add Recorded Lecture</h2>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="t-lec-batch" className="block text-xs font-bold text-brand-text">
                  Batch
                </label>
                <select
                  id="t-lec-batch"
                  required
                  value={batchId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setBatchId(nextId);
                    const b = (batchesQuery.data ?? []).find((x) => x.id === nextId);
                    setCourseId(b?.courses[0]?.id ?? '');
                  }}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select assigned batch…</option>
                  {(batchesQuery.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="t-lec-course" className="block text-xs font-bold text-brand-text">
                  Course
                </label>
                <select
                  id="t-lec-course"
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

            <div>
              <label htmlFor="t-lec-title" className="block text-xs font-bold text-brand-text">
                Lecture Title
              </label>
              <input
                id="t-lec-title"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="t-lec-yt" className="block text-xs font-bold text-brand-text">
                YouTube Unlisted Link or 11-char Video ID
              </label>
              <input
                id="t-lec-yt"
                required
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=<video-id>"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
              />
            </div>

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
                {createMutation.isPending ? 'Saving…' : 'Save Recorded Lecture'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
