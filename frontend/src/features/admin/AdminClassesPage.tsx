import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import { ActionMenu, buildClassActionMenuItems } from '../../components/ui/ActionMenu';
import {
  ApiClientError,
  type BatchDto,
  type ClassSessionDto,
  type ClassStatus,
  type ClassType,
  type RecordedLectureDto,
  type SignedFileAccessDto,
  type StudyMaterialDto,
  type TeacherDto,
} from '../../lib/api/types';
import { AttendanceSheetModal } from '../attendance/AttendanceSheetModal';

export function formatIstSchedule(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdminClassesPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'classes' | 'materials' | 'lectures'>('classes');
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [filterBatchId, setFilterBatchId] = useState('');
  const [attendanceClassId, setAttendanceClassId] = useState<string | null>(null);

  // Create Class modal state
  const [showCreateClass, setShowCreateClass] = useState(false);
  const [clsBatchId, setClsBatchId] = useState('');
  const [clsCourseId, setClsCourseId] = useState('');
  const [clsTeacherId, setClsTeacherId] = useState('');
  const [clsTitle, setClsTitle] = useState('');
  const [clsDescription, setClsDescription] = useState('');
  const [clsType, setClsType] = useState<ClassType>('LIVE');
  const [clsStart, setClsStart] = useState(
    () => `${new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)}T10:00`,
  );
  const [clsEnd, setClsEnd] = useState(
    () => `${new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)}T11:30`,
  );
  const [clsYoutubeUrl, setClsYoutubeUrl] = useState('');
  const [clsIsPublished, setClsIsPublished] = useState(false);
  const [clsOverrideConflicts, setClsOverrideConflicts] = useState(false);
  const [clsOverrideReason, setClsOverrideReason] = useState('');

  // Upload Material modal state
  const [showUploadMaterial, setShowUploadMaterial] = useState(false);
  const [matBatchId, setMatBatchId] = useState('');
  const [matCourseId, setMatCourseId] = useState('');
  const [matTitle, setMatTitle] = useState('');
  const [matDescription, setMatDescription] = useState('');
  const [matIsPublished, setMatIsPublished] = useState(true);
  const [matFile, setMatFile] = useState<File | null>(null);

  // Add Recorded Lecture modal state
  const [showCreateLecture, setShowCreateLecture] = useState(false);
  const [lecBatchId, setLecBatchId] = useState('');
  const [lecCourseId, setLecCourseId] = useState('');
  const [lecTitle, setLecTitle] = useState('');
  const [lecDescription, setLecDescription] = useState('');
  const [lecYoutubeUrl, setLecYoutubeUrl] = useState('');
  const [lecDurationMinutes, setLecDurationMinutes] = useState('');

  const batchesQuery = useQuery({
    queryKey: ['admin', 'batches', 'for-classes'],
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto[]>('/admin/batches?page=1&pageSize=100');
      return data;
    },
  });

  const teachersQuery = useQuery({
    queryKey: ['admin', 'teachers', 'for-classes'],
    queryFn: async () => {
      const { data } = await apiRequest<TeacherDto[]>('/admin/teachers?page=1&pageSize=100');
      return data;
    },
  });

  const classesQuery = useQuery({
    queryKey: ['admin', 'classes', { filterBatchId }],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filterBatchId) params.set('batchId', filterBatchId);
      const { data } = await apiRequest<ClassSessionDto[]>(`/admin/classes?${params.toString()}`);
      return data;
    },
  });

  const materialsQuery = useQuery({
    queryKey: ['admin', 'materials', { filterBatchId }],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filterBatchId) params.set('batchId', filterBatchId);
      const { data } = await apiRequest<StudyMaterialDto[]>(`/admin/materials?${params.toString()}`);
      return data;
    },
  });

  const lecturesQuery = useQuery({
    queryKey: ['admin', 'lectures', { filterBatchId }],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filterBatchId) params.set('batchId', filterBatchId);
      const { data } = await apiRequest<RecordedLectureDto[]>(`/admin/lectures?${params.toString()}`);
      return data;
    },
  });

  const selectedBatchForClass = (batchesQuery.data ?? []).find((b) => b.id === clsBatchId);
  const selectedBatchForMat = (batchesQuery.data ?? []).find((b) => b.id === matBatchId);
  const selectedBatchForLec = (batchesQuery.data ?? []).find((b) => b.id === lecBatchId);

  const createClassMutation = useMutation({
    mutationFn: async () => {
      return apiRequest<ClassSessionDto>('/admin/classes', {
        method: 'POST',
        body: {
          batchId: clsBatchId,
          courseId: clsCourseId,
          teacherUserId: clsTeacherId,
          title: clsTitle,
          description: clsDescription || null,
          classType: clsType,
          scheduledStart: clsStart,
          scheduledEnd: clsEnd,
          youtubeUrl: clsType === 'LIVE' ? clsYoutubeUrl : null,
          isPublished: clsIsPublished,
          overrideConflicts: clsOverrideConflicts,
          overrideReason: clsOverrideConflicts ? clsOverrideReason || null : null,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Scheduled class "${data.title}" (${data.isPublished ? 'Published' : 'Draft'}).`,
      });
      setShowCreateClass(false);
      setClsTitle('');
      setClsDescription('');
      setClsYoutubeUrl('');
      setClsOverrideConflicts(false);
      setClsOverrideReason('');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'classes'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to schedule class.',
      });
    },
  });

  const toggleClassPublishMutation = useMutation({
    mutationFn: async ({ id, isPublished }: { id: string; isPublished: boolean }) => {
      return apiRequest<ClassSessionDto>(`/admin/classes/${id}`, {
        method: 'PATCH',
        body: { isPublished },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Class "${data.title}" is now ${data.isPublished ? 'Published' : 'Draft'}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'classes'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to update class.',
      });
    },
  });

  const updateClassStatusMutation = useMutation({
    mutationFn: async ({
      id,
      status,
      reason,
    }: {
      id: string;
      status: ClassStatus;
      reason?: string;
    }) => {
      return apiRequest<ClassSessionDto>(`/admin/classes/${id}/status`, {
        method: 'PATCH',
        body: { status, ...(reason ? { reason } : {}) },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Class "${data.title}" status updated to ${data.status}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'classes'] });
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
      return apiRequest<RecordedLectureDto>(`/admin/classes/${id}/publish-recording`, {
        method: 'POST',
        body: {},
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Published recording "${data.title}" to batch students.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'lectures'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to publish recording.',
      });
    },
  });

  const uploadMaterialMutation = useMutation({
    mutationFn: async () => {
      if (!matFile) throw new Error('Please choose a file to upload.');
      const form = new FormData();
      form.append('batchId', matBatchId);
      form.append('courseId', matCourseId);
      form.append('title', matTitle);
      if (matDescription) form.append('description', matDescription);
      form.append('isPublished', String(matIsPublished));
      form.append('file', matFile);
      return apiRequest<StudyMaterialDto>('/admin/materials', {
        method: 'POST',
        body: form,
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Uploaded study material "${data.title}" (${data.originalName}).`,
      });
      setShowUploadMaterial(false);
      setMatTitle('');
      setMatDescription('');
      setMatFile(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'materials'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to upload study material.',
      });
    },
  });

  const createLectureMutation = useMutation({
    mutationFn: async () => {
      return apiRequest<RecordedLectureDto>('/admin/lectures', {
        method: 'POST',
        body: {
          batchId: lecBatchId,
          courseId: lecCourseId,
          title: lecTitle,
          description: lecDescription || null,
          youtubeUrl: lecYoutubeUrl,
          durationMinutes: lecDurationMinutes ? Number(lecDurationMinutes) : null,
          isPublished: true,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Saved recorded lecture "${data.title}" (YouTube ID: ${data.youtubeVideoId}).`,
      });
      setShowCreateLecture(false);
      setLecTitle('');
      setLecDescription('');
      setLecYoutubeUrl('');
      setLecDurationMinutes('');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'lectures'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to create recorded lecture.',
      });
    },
  });

  const handleDownloadMaterial = async (materialId: string) => {
    try {
      const { data } = await apiRequest<SignedFileAccessDto>(`/files/${materialId}/access`);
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
          <h1 className="text-2xl font-bold text-brand-brown">
            Classes, Notes & Recorded Lectures
          </h1>
          <p className="mt-1 text-sm text-brand-muted">
            Schedule live or offline classes, upload study notes and add recorded lectures. All times are in Indian Standard Time.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCreateClass(true)}
            className="rounded-xl bg-brand-blue px-4 py-2.5 text-sm font-bold text-brand-text shadow-sm hover:bg-brand-blue-dark"
          >
            + Schedule Class
          </button>
          <button
            type="button"
            onClick={() => setShowUploadMaterial(true)}
            className="rounded-xl border border-brand-border bg-white px-4 py-2.5 text-sm font-bold text-brand-text shadow-sm hover:bg-brand-beige"
          >
            + Upload Notes
          </button>
          <button
            type="button"
            onClick={() => setShowCreateLecture(true)}
            className="rounded-xl border border-brand-border bg-white px-4 py-2.5 text-sm font-bold text-brand-text shadow-sm hover:bg-brand-beige"
          >
            + Add Recorded Lecture
          </button>
        </div>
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

      {/* Filter & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-border bg-brand-surface p-4">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Classes and materials sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'classes'}
            onClick={() => setActiveTab('classes')}
            className={`rounded-xl px-4 py-2 text-sm font-bold ${
              activeTab === 'classes'
                ? 'bg-brand-brown text-white'
                : 'bg-brand-beige text-brand-text hover:bg-brand-blue-pale'
            }`}
          >
            Class Schedule ({classesQuery.data?.length ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'materials'}
            onClick={() => setActiveTab('materials')}
            className={`rounded-xl px-4 py-2 text-sm font-bold ${
              activeTab === 'materials'
                ? 'bg-brand-brown text-white'
                : 'bg-brand-beige text-brand-text hover:bg-brand-blue-pale'
            }`}
          >
            Study Materials ({materialsQuery.data?.length ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'lectures'}
            onClick={() => setActiveTab('lectures')}
            className={`rounded-xl px-4 py-2 text-sm font-bold ${
              activeTab === 'lectures'
                ? 'bg-brand-brown text-white'
                : 'bg-brand-beige text-brand-text hover:bg-brand-blue-pale'
            }`}
          >
            Recorded Lectures ({lecturesQuery.data?.length ?? 0})
          </button>
        </div>

        <select
          aria-label="Filter by batch"
          value={filterBatchId}
          onChange={(e) => setFilterBatchId(e.target.value)}
          className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
        >
          <option value="">All batches</option>
          {(batchesQuery.data ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.code} — {b.name}
            </option>
          ))}
        </select>
      </div>

      {/* Tab 1: Classes */}
      {activeTab === 'classes' ? (
        <div className="overflow-hidden rounded-2xl border border-brand-border bg-brand-surface shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-brand-border bg-brand-beige/60 text-xs font-bold uppercase text-brand-muted">
              <tr>
                <th className="px-4 py-3">Class & Schedule (IST)</th>
                <th className="px-4 py-3">Batch & Course</th>
                <th className="px-4 py-3">Teacher</th>
                <th className="px-4 py-3">Type / Link</th>
                <th className="px-4 py-3">State</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-border">
              {classesQuery.isLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-brand-muted">
                    Loading scheduled classes…
                  </td>
                </tr>
              ) : (classesQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-brand-muted">
                    No classes scheduled yet.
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
                      {c.conflictOverrideReason ? (
                        <p className="mt-1 text-xs font-semibold text-brand-warning">
                          Conflict override: {c.conflictOverrideReason}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-brand-text">
                        {c.batch.code} — {c.batch.name}
                      </span>
                      <p className="text-xs text-brand-muted">{c.course.title}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-semibold text-brand-text">{c.teacher.name}</span>
                      <p className="text-brand-muted">{c.teacher.loginId}</p>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 font-bold ${
                          c.classType === 'LIVE'
                            ? 'bg-brand-blue-pale text-brand-text'
                            : 'bg-brand-beige text-brand-brown'
                        }`}
                      >
                        {c.classType}
                      </span>
                      {c.classType === 'LIVE' && c.youtubeVideoId ? (
                        <p className="mt-1 font-mono text-brand-muted">
                          YT ID: {c.youtubeVideoId}
                        </p>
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
                      <p className="mt-1 font-semibold text-brand-muted">{c.status}</p>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        {c.status === 'SCHEDULED' && c.isPublished ? (
                          c.classType === 'LIVE' ? (
                            <button
                              type="button"
                              onClick={() =>
                                updateClassStatusMutation.mutate({ id: c.id, status: 'LIVE' })
                              }
                              className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-3.5 py-2 text-xs font-bold text-white transition hover:bg-brand-brown-hover"
                            >
                              Go Live
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                updateClassStatusMutation.mutate({
                                  id: c.id,
                                  status: 'COMPLETED',
                                })
                              }
                              className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-3.5 py-2 text-xs font-semibold text-brand-text transition hover:bg-brand-beige"
                            >
                              Mark Completed
                            </button>
                          )
                        ) : c.status === 'SCHEDULED' && !c.isPublished ? (
                          <button
                            type="button"
                            onClick={() =>
                              toggleClassPublishMutation.mutate({
                                id: c.id,
                                isPublished: true,
                              })
                            }
                            className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-3.5 py-2 text-xs font-bold text-white transition hover:bg-brand-brown-hover"
                          >
                            Publish
                          </button>
                        ) : c.status === 'LIVE' ? (
                          <button
                            type="button"
                            onClick={() => {
                              const reason = window.prompt(
                                'Enter reason for ending this live class:',
                              );
                              if (reason && reason.trim()) {
                                updateClassStatusMutation.mutate({
                                  id: c.id,
                                  status: 'COMPLETED',
                                  reason: reason.trim(),
                                });
                              }
                            }}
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
                            onGoLive: () =>
                              updateClassStatusMutation.mutate({ id: c.id, status: 'LIVE' }),
                            onMarkCompleted: () =>
                              updateClassStatusMutation.mutate({ id: c.id, status: 'COMPLETED' }),
                            onPublishRecording: () => publishRecordingMutation.mutate(c.id),
                            onAttendance: () => setAttendanceClassId(c.id),
                            onTogglePublish: () =>
                              toggleClassPublishMutation.mutate({
                                id: c.id,
                                isPublished: !c.isPublished,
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
      ) : null}

      {/* Tab 2: Study Materials */}
      {activeTab === 'materials' ? (
        <div className="overflow-hidden rounded-2xl border border-brand-border bg-brand-surface shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-brand-border bg-brand-beige/60 text-xs font-bold uppercase text-brand-muted">
              <tr>
                <th className="px-4 py-3">Material Title & File</th>
                <th className="px-4 py-3">Batch & Course</th>
                <th className="px-4 py-3">Uploaded By</th>
                <th className="px-4 py-3">Visibility</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-border">
              {materialsQuery.isLoading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-brand-muted">
                    Loading study materials…
                  </td>
                </tr>
              ) : (materialsQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-brand-muted">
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
                      <span className="font-semibold text-brand-text">{m.uploadedBy.name}</span>
                      <p className="text-brand-muted">{m.uploadedBy.loginId}</p>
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
                        onClick={() => void handleDownloadMaterial(m.id)}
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
      ) : null}

      {/* Tab 3: Recorded Lectures */}
      {activeTab === 'lectures' ? (
        <div className="overflow-hidden rounded-2xl border border-brand-border bg-brand-surface shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-brand-border bg-brand-beige/60 text-xs font-bold uppercase text-brand-muted">
              <tr>
                <th className="px-4 py-3">Lecture Title</th>
                <th className="px-4 py-3">Batch & Course</th>
                <th className="px-4 py-3">Uploaded By</th>
                <th className="px-4 py-3">YouTube Video ID</th>
                <th className="px-4 py-3">Visibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-border">
              {lecturesQuery.isLoading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-brand-muted">
                    Loading recorded lectures…
                  </td>
                </tr>
              ) : (lecturesQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-brand-muted">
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
                    <td className="px-4 py-3 text-xs">
                      <span className="font-semibold text-brand-text">{l.uploadedBy.name}</span>
                      <p className="text-brand-muted">{l.uploadedBy.loginId}</p>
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
      ) : null}

      {/* Schedule Class Modal */}
      {attendanceClassId ? (
        <AttendanceSheetModal
          mode="admin"
          classId={attendanceClassId}
          onClose={() => setAttendanceClassId(null)}
        />
      ) : null}

      {showCreateClass ? (
        <div
          role="dialog"
          aria-label="Schedule Class"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createClassMutation.mutate();
            }}
            className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl bg-brand-surface p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-brand-brown">Schedule Class (IST)</h2>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="cls-batch" className="block text-xs font-bold text-brand-text">
                  Batch
                </label>
                <select
                  id="cls-batch"
                  required
                  value={clsBatchId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setClsBatchId(nextId);
                    const b = (batchesQuery.data ?? []).find((x) => x.id === nextId);
                    setClsCourseId(b?.courses[0]?.id ?? '');
                  }}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select batch…</option>
                  {(batchesQuery.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="cls-course" className="block text-xs font-bold text-brand-text">
                  Course
                </label>
                <select
                  id="cls-course"
                  required
                  value={clsCourseId}
                  onChange={(e) => setClsCourseId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select course…</option>
                  {(selectedBatchForClass?.courses ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="cls-teacher" className="block text-xs font-bold text-brand-text">
                  Teacher
                </label>
                <select
                  id="cls-teacher"
                  required
                  value={clsTeacherId}
                  onChange={(e) => setClsTeacherId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select teacher…</option>
                  {(teachersQuery.data ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.loginId})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="cls-type" className="block text-xs font-bold text-brand-text">
                  Class Type
                </label>
                <select
                  id="cls-type"
                  value={clsType}
                  onChange={(e) => setClsType(e.target.value as ClassType)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="LIVE">Live Online Class</option>
                  <option value="OFFLINE">Offline Classroom</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="cls-title" className="block text-xs font-bold text-brand-text">
                Class Title
              </label>
              <input
                id="cls-title"
                required
                value={clsTitle}
                onChange={(e) => setClsTitle(e.target.value)}
                placeholder="e.g. Chemical Kinetics Lecture 3"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3.5 py-2 text-sm"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="cls-start" className="block text-xs font-bold text-brand-text">
                  Start Date & Time (IST)
                </label>
                <input
                  id="cls-start"
                  type="datetime-local"
                  required
                  value={clsStart}
                  onChange={(e) => setClsStart(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="cls-end" className="block text-xs font-bold text-brand-text">
                  End Date & Time (IST)
                </label>
                <input
                  id="cls-end"
                  type="datetime-local"
                  required
                  value={clsEnd}
                  onChange={(e) => setClsEnd(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>

            {clsType === 'LIVE' ? (
              <div>
                <label htmlFor="cls-yt" className="block text-xs font-bold text-brand-text">
                  YouTube Unlisted Link or 11-char Video ID
                </label>
                <input
                  id="cls-yt"
                  required
                  value={clsYoutubeUrl}
                  onChange={(e) => setClsYoutubeUrl(e.target.value)}
                  placeholder="https://youtu.be/<video-id>"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3.5 py-2 text-sm"
                />
              </div>
            ) : null}

            <div className="space-y-2 rounded-xl border border-brand-border bg-brand-beige/40 p-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-brand-text">
                <input
                  type="checkbox"
                  checked={clsIsPublished}
                  onChange={(e) => setClsIsPublished(e.target.checked)}
                />
                Publish immediately (visible to enrolled students)
              </label>

              <label className="flex items-center gap-2 text-xs font-semibold text-brand-text">
                <input
                  type="checkbox"
                  checked={clsOverrideConflicts}
                  onChange={(e) => setClsOverrideConflicts(e.target.checked)}
                />
                Override schedule conflict (requires reason)
              </label>

              {clsOverrideConflicts ? (
                <div>
                  <label htmlFor="cls-override-reason" className="block text-xs font-bold text-brand-text">
                    Conflict Override Reason (Required)
                  </label>
                  <input
                    id="cls-override-reason"
                    required
                    value={clsOverrideReason}
                    onChange={(e) => setClsOverrideReason(e.target.value)}
                    placeholder="e.g. Combined revision seminar for two batches"
                    className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs"
                  />
                </div>
              ) : null}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateClass(false)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={createClassMutation.isPending}
                className="rounded-xl bg-brand-blue px-4 py-2 text-sm font-bold text-brand-text"
              >
                {createClassMutation.isPending ? 'Saving…' : 'Schedule Class'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Upload Material Modal */}
      {showUploadMaterial ? (
        <div
          role="dialog"
          aria-label="Upload Notes"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              uploadMaterialMutation.mutate();
            }}
            className="w-full max-w-lg space-y-4 rounded-2xl bg-brand-surface p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-brand-brown">
              Upload Notes / Study Material
            </h2>

            <div>
              <label htmlFor="mat-batch" className="block text-xs font-bold text-brand-text">
                Batch
              </label>
              <select
                id="mat-batch"
                required
                value={matBatchId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setMatBatchId(nextId);
                  const b = (batchesQuery.data ?? []).find((x) => x.id === nextId);
                  setMatCourseId(b?.courses[0]?.id ?? '');
                }}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
              >
                <option value="">Select batch…</option>
                {(batchesQuery.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="mat-course" className="block text-xs font-bold text-brand-text">
                Course
              </label>
              <select
                id="mat-course"
                required
                value={matCourseId}
                onChange={(e) => setMatCourseId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
              >
                <option value="">Select course…</option>
                {(selectedBatchForMat?.courses ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="mat-title" className="block text-xs font-bold text-brand-text">
                Material Title
              </label>
              <input
                id="mat-title"
                required
                value={matTitle}
                onChange={(e) => setMatTitle(e.target.value)}
                placeholder="e.g. Electrochemistry Formula Sheet & DPP"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="mat-file" className="block text-xs font-bold text-brand-text">
                File (PDF, DOC/DOCX, PPT/PPTX, JPG, PNG — Max 25 MB)
              </label>
              <input
                id="mat-file"
                type="file"
                required
                accept=".pdf,.doc,.docx,.ppt,.pptx,.jpg,.jpeg,.png"
                onChange={(e) => setMatFile(e.target.files?.[0] ?? null)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
              />
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-brand-text">
              <input
                type="checkbox"
                checked={matIsPublished}
                onChange={(e) => setMatIsPublished(e.target.checked)}
              />
              Publish immediately to enrolled students
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowUploadMaterial(false)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploadMaterialMutation.isPending}
                className="rounded-xl bg-brand-blue px-4 py-2 text-sm font-bold text-brand-text"
              >
                {uploadMaterialMutation.isPending ? 'Uploading…' : 'Upload Material'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Add Recorded Lecture Modal */}
      {showCreateLecture ? (
        <div
          role="dialog"
          aria-label="Add Recorded Lecture"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createLectureMutation.mutate();
            }}
            className="w-full max-w-lg space-y-4 rounded-2xl bg-brand-surface p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-brand-brown">
              Add Recorded Lecture
            </h2>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="lec-batch" className="block text-xs font-bold text-brand-text">
                  Batch
                </label>
                <select
                  id="lec-batch"
                  required
                  value={lecBatchId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setLecBatchId(nextId);
                    const b = (batchesQuery.data ?? []).find((x) => x.id === nextId);
                    setLecCourseId(b?.courses[0]?.id ?? '');
                  }}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select batch…</option>
                  {(batchesQuery.data ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="lec-course" className="block text-xs font-bold text-brand-text">
                  Course
                </label>
                <select
                  id="lec-course"
                  required
                  value={lecCourseId}
                  onChange={(e) => setLecCourseId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm"
                >
                  <option value="">Select course…</option>
                  {(selectedBatchForLec?.courses ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="lec-title" className="block text-xs font-bold text-brand-text">
                Lecture Title
              </label>
              <input
                id="lec-title"
                required
                value={lecTitle}
                onChange={(e) => setLecTitle(e.target.value)}
                placeholder="e.g. Organic Reaction Mechanisms Part 1"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="lec-yt" className="block text-xs font-bold text-brand-text">
                YouTube Unlisted Link or 11-char Video ID
              </label>
              <input
                id="lec-yt"
                required
                value={lecYoutubeUrl}
                onChange={(e) => setLecYoutubeUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=<video-id>"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3.5 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateLecture(false)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={createLectureMutation.isPending}
                className="rounded-xl bg-brand-blue px-4 py-2 text-sm font-bold text-brand-text"
              >
                {createLectureMutation.isPending ? 'Saving…' : 'Save Recorded Lecture'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
