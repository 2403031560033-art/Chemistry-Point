import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { apiRequest } from '../../lib/api/client';
import { StaffRankerSection } from '../ranker/StaffRankerSection';
import {
  ApiClientError,
  type BatchDto,
  type BatchStatus,
  type BatchType,
  type CourseDto,
  type ExamTrack,
  type StudentDto,
  type TeacherDto,
} from '../../lib/api/types';

const BATCH_CODE_REGEX = /^[A-Za-z0-9._-]{2,32}$/;

const batchFormSchema = z.object({
  name: z.string().trim().min(1, 'Batch name is required.').max(120),
  code: z
    .string()
    .trim()
    .regex(BATCH_CODE_REGEX, 'Code must be 2–32 chars (letters, digits, dot, underscore or hyphen).'),
  type: z.enum(['NORMAL', 'RANKER']),
  examTrack: z.enum(['BOARDS', 'JEE', 'NEET']),
  academicYear: z.string().trim().max(32).optional().or(z.literal('')),
  description: z.string().trim().max(1000).optional().or(z.literal('')),
  startDate: z.string().optional().or(z.literal('')),
  endDate: z.string().optional().or(z.literal('')),
});

type BatchFormValues = z.infer<typeof batchFormSchema>;

/**
 * D-08, D-11, D-19, D-33:
 * - No batch capacity or seat limit.
 * - Batch type is NORMAL or RANKER.
 * - Admin creates, edits, activates, completes and archives batches, links courses, assigns/removes teachers,
 *   and enrols students.
 */
export function AdminBatchesPage() {
  const queryClient = useQueryClient();

  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedBatchIdsCourses, setSelectedBatchIdsCourses] = useState<string[]>([]);
  const [selectedBatchIdsTeachers, setSelectedBatchIdsTeachers] = useState<string[]>([]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<BatchStatus | 'DEFAULT'>('DEFAULT');
  const [typeFilter, setTypeFilter] = useState<BatchType | 'ALL'>('ALL');
  const [examTrackFilter, setExamTrackFilter] = useState<ExamTrack | 'ALL'>('ALL');
  const [sortBy, setSortBy] = useState<'createdAt' | 'name' | 'code'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  const [detailBatchId, setDetailBatchId] = useState<string | null>(null);
  const [editingBatch, setEditingBatch] = useState<BatchDto | null>(null);
  const [teacherToAdd, setTeacherToAdd] = useState('');
  const [courseToAdd, setCourseToAdd] = useState('');
  const [studentToEnrol, setStudentToEnrol] = useState('');
  const [enrolReason, setEnrolReason] = useState('');

  const batchesQuery = useQuery({
    queryKey: ['admin', 'batches', { search, statusFilter, typeFilter, examTrackFilter, sortBy, sortOrder }],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: '1',
        pageSize: '50',
        sortBy,
        sortOrder,
      });
      if (search.trim()) params.set('q', search.trim());
      if (statusFilter !== 'DEFAULT') params.set('status', statusFilter);
      if (typeFilter !== 'ALL') params.set('type', typeFilter);
      if (examTrackFilter !== 'ALL') params.set('examTrack', examTrackFilter);
      const { data, meta } = await apiRequest<BatchDto[]>(`/admin/batches?${params.toString()}`);
      return { items: data, total: Number(meta.total ?? data.length) };
    },
  });

  const detailQuery = useQuery({
    queryKey: ['admin', 'batches', 'detail', detailBatchId],
    enabled: Boolean(detailBatchId),
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto>(`/admin/batches/${detailBatchId}`);
      return data;
    },
  });

  const coursesQuery = useQuery({
    queryKey: ['admin', 'courses', 'for-batches'],
    queryFn: async () => {
      const { data } = await apiRequest<CourseDto[]>('/admin/courses?page=1&pageSize=100');
      return data;
    },
  });

  const teachersQuery = useQuery({
    queryKey: ['admin', 'teachers', 'for-batches'],
    queryFn: async () => {
      const { data } = await apiRequest<TeacherDto[]>('/admin/teachers?page=1&pageSize=100');
      return data;
    },
  });

  const studentsQuery = useQuery({
    queryKey: ['admin', 'students', 'for-batches'],
    queryFn: async () => {
      const { data } = await apiRequest<StudentDto[]>('/admin/students?page=1&pageSize=100');
      return data;
    },
  });

  const createForm = useForm<BatchFormValues>({
    resolver: zodResolver(batchFormSchema),
    defaultValues: {
      name: '',
      code: '',
      type: 'NORMAL',
      examTrack: 'BOARDS',
      academicYear: '',
      description: '',
      startDate: '',
      endDate: '',
    },
  });

  const editForm = useForm<BatchFormValues>({
    resolver: zodResolver(batchFormSchema),
  });

  const createMutation = useMutation({
    mutationFn: async (values: BatchFormValues) => {
      return apiRequest<BatchDto>('/admin/batches', {
        method: 'POST',
        body: {
          name: values.name,
          code: values.code,
          type: values.type,
          examTrack: values.examTrack,
          academicYear: values.academicYear || null,
          description: values.description || null,
          startDate: values.startDate || null,
          endDate: values.endDate || null,
          courseIds: selectedBatchIdsCourses,
          teacherIds: selectedBatchIdsTeachers,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Batch "${data.name}" (${data.code}) created.` });
      setShowCreate(false);
      createForm.reset({
        name: '',
        code: '',
        type: 'NORMAL',
        examTrack: 'BOARDS',
        academicYear: '',
        description: '',
        startDate: '',
        endDate: '',
      });
      setSelectedBatchIdsCourses([]);
      setSelectedBatchIdsTeachers([]);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not create batch.',
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, values }: { id: string; values: BatchFormValues }) => {
      return apiRequest<BatchDto>(`/admin/batches/${id}`, {
        method: 'PATCH',
        body: {
          name: values.name,
          code: values.code,
          type: values.type,
          examTrack: values.examTrack,
          academicYear: values.academicYear || null,
          description: values.description || null,
          startDate: values.startDate || null,
          endDate: values.endDate || null,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Batch "${data.name}" updated.` });
      setEditingBatch(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update batch.',
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: BatchStatus }) => {
      return apiRequest<BatchDto>(`/admin/batches/${id}/status`, {
        method: 'PATCH',
        body: { status },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Batch "${data.name}" status is now ${data.status}.` });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update batch status.',
      });
    },
  });

  const addTeacherMutation = useMutation({
    mutationFn: async ({ batchId, teacherUserId }: { batchId: string; teacherUserId: string }) => {
      return apiRequest<BatchDto>(`/admin/batches/${batchId}/teachers`, {
        method: 'POST',
        body: { teacherUserId },
      });
    },
    onSuccess: () => {
      setTeacherToAdd('');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'teachers'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not assign teacher.',
      });
    },
  });

  const removeTeacherMutation = useMutation({
    mutationFn: async ({ batchId, teacherUserId }: { batchId: string; teacherUserId: string }) => {
      return apiRequest<BatchDto>(`/admin/batches/${batchId}/teachers/${teacherUserId}`, {
        method: 'DELETE',
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'teachers'] });
    },
  });

  const addCourseMutation = useMutation({
    mutationFn: async ({ batchId, courseId }: { batchId: string; courseId: string }) => {
      return apiRequest<BatchDto>(`/admin/batches/${batchId}/courses`, {
        method: 'POST',
        body: { courseId },
      });
    },
    onSuccess: () => {
      setCourseToAdd('');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'courses'] });
    },
  });

  const removeCourseMutation = useMutation({
    mutationFn: async ({ batchId, courseId }: { batchId: string; courseId: string }) => {
      return apiRequest<BatchDto>(`/admin/batches/${batchId}/courses/${courseId}`, {
        method: 'DELETE',
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'courses'] });
    },
  });

  const enrolStudentMutation = useMutation({
    mutationFn: async ({
      batchId,
      studentUserId,
      reason,
    }: {
      batchId: string;
      studentUserId: string;
      reason?: string;
    }) => {
      return apiRequest<BatchDto>(`/admin/batches/${batchId}/students`, {
        method: 'POST',
        body: { studentUserId, ...(reason ? { reason } : {}) },
      });
    },
    onSuccess: () => {
      setStudentToEnrol('');
      setEnrolReason('');
      setBanner({ kind: 'success', text: 'Student enrolled in batch.' });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'students'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not enrol student.',
      });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-brown">Batches</h1>
          <p className="mt-0.5 text-sm text-brand-muted">
            Create and manage Normal and Ranker batches, link courses, assign teachers and enrol students.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setBanner(null);
            setShowCreate((v) => !v);
          }}
          className="rounded-xl bg-brand-brown px-4 py-2.5 text-sm font-semibold text-brand-surface transition hover:bg-brand-brown-hover"
        >
          {showCreate ? 'Close form' : 'Create batch'}
        </button>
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

      {showCreate ? (
        <section
          aria-label="Create batch"
          className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm"
        >
          <h2 className="text-lg font-bold text-brand-brown">Create new batch</h2>
          <form
            onSubmit={createForm.handleSubmit((v) => createMutation.mutate(v))}
            noValidate
            className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
          >
            <div>
              <label htmlFor="batch-name" className="block text-xs font-semibold text-brand-text">
                Batch name
              </label>
              <input
                id="batch-name"
                type="text"
                placeholder="e.g. Class 12 JEE Target"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('name')}
              />
              {createForm.formState.errors.name ? (
                <p role="alert" className="mt-1 text-xs text-brand-error">
                  {createForm.formState.errors.name.message}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="batch-code" className="block text-xs font-semibold text-brand-text">
                Batch code (unique)
              </label>
              <input
                id="batch-code"
                type="text"
                placeholder="e.g. XII-JEE-A"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('code')}
              />
              {createForm.formState.errors.code ? (
                <p role="alert" className="mt-1 text-xs text-brand-error">
                  {createForm.formState.errors.code.message}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="batch-type" className="block text-xs font-semibold text-brand-text">
                Batch type
              </label>
              <select
                id="batch-type"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('type')}
              >
                <option value="NORMAL">NORMAL</option>
                <option value="RANKER">RANKER (Ranker Batch)</option>
              </select>
            </div>

            <div>
              <label htmlFor="batch-exam-track" className="block text-xs font-semibold text-brand-text">
                Exam track
              </label>
              <select
                id="batch-exam-track"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('examTrack')}
              >
                <option value="BOARDS">BOARDS</option>
                <option value="JEE">JEE</option>
                <option value="NEET">NEET</option>
              </select>
            </div>

            <div>
              <label htmlFor="batch-year" className="block text-xs font-semibold text-brand-text">
                Academic year (optional)
              </label>
              <input
                id="batch-year"
                type="text"
                placeholder="e.g. 2026-2027"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('academicYear')}
              />
            </div>

            <div>
              <label htmlFor="batch-start" className="block text-xs font-semibold text-brand-text">
                Start date (optional)
              </label>
              <input
                id="batch-start"
                type="date"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('startDate')}
              />
            </div>

            <div>
              <label htmlFor="batch-end" className="block text-xs font-semibold text-brand-text">
                End date (optional)
              </label>
              <input
                id="batch-end"
                type="date"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('endDate')}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="batch-desc" className="block text-xs font-semibold text-brand-text">
                Description (optional)
              </label>
              <input
                id="batch-desc"
                type="text"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('description')}
              />
            </div>

            <div>
              <p className="text-xs font-semibold text-brand-text">Link courses (optional)</p>
              <div className="mt-1 max-h-32 overflow-y-auto rounded-xl border border-brand-border bg-white p-2.5 text-xs space-y-1">
                {(coursesQuery.data ?? []).length === 0 ? (
                  <p className="text-brand-muted">No courses available.</p>
                ) : (
                  (coursesQuery.data ?? []).map((c) => (
                    <label key={c.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedBatchIdsCourses.includes(c.id)}
                        onChange={(e) => {
                          setSelectedBatchIdsCourses((prev) =>
                            e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id),
                          );
                        }}
                      />
                      <span>
                        {c.title} ({c.subject.name})
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-brand-text">Assign teachers (optional)</p>
              <div className="mt-1 max-h-32 overflow-y-auto rounded-xl border border-brand-border bg-white p-2.5 text-xs space-y-1">
                {(teachersQuery.data ?? []).length === 0 ? (
                  <p className="text-brand-muted">No teachers available.</p>
                ) : (
                  (teachersQuery.data ?? []).map((t) => (
                    <label key={t.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedBatchIdsTeachers.includes(t.id)}
                        onChange={(e) => {
                          setSelectedBatchIdsTeachers((prev) =>
                            e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id),
                          );
                        }}
                      />
                      <span>
                        {t.name} ({t.loginId}
                        {t.subject ? ` • ${t.subject.name}` : ''})
                      </span>
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="sm:col-span-2 flex gap-3 pt-2">
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface hover:bg-brand-brown-hover disabled:opacity-60"
              >
                {createMutation.isPending ? 'Creating…' : 'Create batch'}
              </button>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[200px] flex-1">
            <label htmlFor="search-batches" className="sr-only">
              Search batches
            </label>
            <input
              id="search-batches"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by batch name, code or year…"
              className="w-full rounded-xl border border-brand-border bg-white px-3.5 py-2 text-sm text-brand-text"
            />
          </div>

          <select
            aria-label="Filter batches by type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as BatchType | 'ALL')}
            className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
          >
            <option value="ALL">All types</option>
            <option value="NORMAL">NORMAL</option>
            <option value="RANKER">RANKER</option>
          </select>

          <select
            aria-label="Filter batches by exam track"
            value={examTrackFilter}
            onChange={(e) => setExamTrackFilter(e.target.value as ExamTrack | 'ALL')}
            className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
          >
            <option value="ALL">All exam tracks</option>
            <option value="BOARDS">BOARDS</option>
            <option value="JEE">JEE</option>
            <option value="NEET">NEET</option>
          </select>

          <select
            aria-label="Filter batches by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as BatchStatus | 'DEFAULT')}
            className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
          >
            <option value="DEFAULT">Non-archived (default)</option>
            <option value="ACTIVE">ACTIVE only</option>
            <option value="INACTIVE">INACTIVE only</option>
            <option value="COMPLETED">COMPLETED only</option>
            <option value="ARCHIVED">ARCHIVED only</option>
          </select>

          <select
            aria-label="Sort batches"
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [sb, so] = e.target.value.split(':') as ['createdAt' | 'name' | 'code', 'asc' | 'desc'];
              setSortBy(sb);
              setSortOrder(so);
            }}
            className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
          >
            <option value="createdAt:desc">Newest first</option>
            <option value="name:asc">Name A–Z</option>
            <option value="code:asc">Code A–Z</option>
          </select>
        </div>

        {batchesQuery.isLoading ? (
          <p className="mt-6 text-sm text-brand-muted">Loading batches…</p>
        ) : batchesQuery.isError ? (
          <p role="alert" className="mt-6 text-sm text-brand-error">
            Could not load batches.
          </p>
        ) : !batchesQuery.data || batchesQuery.data.items.length === 0 ? (
          <div className="mt-6 rounded-xl bg-brand-blue-pale/60 px-4 py-6 text-center text-sm text-brand-muted">
            No batches found.
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-brand-border text-xs uppercase tracking-wider text-brand-muted">
                  <th className="py-2.5 pr-4">Code & Name</th>
                  <th className="py-2.5 pr-4">Type</th>
                  <th className="py-2.5 pr-4">Courses</th>
                  <th className="py-2.5 pr-4">Teachers</th>
                  <th className="py-2.5 pr-4">Active students</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {batchesQuery.data.items.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3 pr-4">
                      <div className="font-bold text-brand-text">{b.name}</div>
                      <div className="text-xs text-brand-muted">
                        {b.code}
                        {b.academicYear ? ` • ${b.academicYear}` : ''}
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          b.type === 'RANKER'
                            ? 'bg-brand-brown text-brand-surface'
                            : 'bg-brand-blue-pale text-brand-text'
                        }`}
                      >
                        {b.type}
                      </span>
                      <span className="ml-1.5 rounded-full border border-brand-border bg-white px-2 py-0.5 text-[11px] font-bold text-brand-brown">
                        {b.examTrack ?? 'BOARDS'}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-xs text-brand-muted">
                      {b.courses.length > 0 ? b.courses.map((c) => c.title).join(', ') : '—'}
                    </td>
                    <td className="py-3 pr-4 text-xs text-brand-muted">
                      {b.teachers.length > 0 ? b.teachers.map((t) => t.name).join(', ') : '—'}
                    </td>
                    <td className="py-3 pr-4 font-semibold text-brand-text">
                      {b.activeStudentCount ?? 0}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          b.status === 'ACTIVE'
                            ? 'bg-brand-success/15 text-brand-success'
                            : b.status === 'COMPLETED'
                              ? 'bg-brand-blue-pale text-brand-text'
                              : b.status === 'INACTIVE'
                                ? 'bg-brand-warning/20 text-brand-warning'
                                : 'bg-brand-muted/20 text-brand-muted'
                        }`}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailBatchId(b.id)}
                          className="rounded-lg bg-brand-blue-pale px-2.5 py-1 text-xs font-bold text-brand-text hover:bg-brand-blue"
                        >
                          Manage & roster
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBatch(b);
                            editForm.reset({
                              name: b.name,
                              code: b.code,
                              type: b.type,
                              examTrack: b.examTrack ?? 'BOARDS',
                              academicYear: b.academicYear ?? '',
                              description: b.description ?? '',
                              startDate: b.startDate ?? '',
                              endDate: b.endDate ?? '',
                            });
                          }}
                          className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold text-brand-text"
                        >
                          Edit
                        </button>
                        {b.status !== 'ACTIVE' ? (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: b.id, status: 'ACTIVE' })}
                            className="rounded-lg border border-brand-success/40 px-2.5 py-1 text-xs font-semibold text-brand-success"
                          >
                            Activate
                          </button>
                        ) : null}
                        {b.status !== 'COMPLETED' && b.status !== 'ARCHIVED' ? (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: b.id, status: 'COMPLETED' })}
                            className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold text-brand-text"
                          >
                            Complete
                          </button>
                        ) : null}
                        {b.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: b.id, status: 'INACTIVE' })}
                            className="rounded-lg border border-brand-warning/40 px-2.5 py-1 text-xs font-semibold text-brand-warning"
                          >
                            Deactivate
                          </button>
                        ) : null}
                        {b.status !== 'ARCHIVED' ? (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: b.id, status: 'ARCHIVED' })}
                            className="rounded-lg border border-brand-error/40 px-2.5 py-1 text-xs font-semibold text-brand-error"
                          >
                            Archive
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
      </section>

      {/* Batch Detail & Roster Panel */}
      {detailBatchId && detailQuery.data ? (
        <section
          aria-label="Batch detail"
          className="rounded-2xl border-2 border-brand-brown/40 bg-brand-surface p-6 shadow-md space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-brand-brown">
                  {detailQuery.data.name} ({detailQuery.data.code})
                </h2>
                <span className="rounded-full bg-brand-blue-pale px-2.5 py-0.5 text-xs font-bold text-brand-text">
                  {detailQuery.data.type}
                </span>
              </div>
              <p className="text-xs text-brand-muted">
                {detailQuery.data.description ?? 'Manage assigned teachers, linked courses and enrolled students.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDetailBatchId(null)}
              className="rounded-xl border border-brand-border bg-white px-3.5 py-1.5 text-xs font-semibold text-brand-text"
            >
              Close detail
            </button>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Assigned Teachers */}
            <div className="rounded-xl border border-brand-border bg-brand-beige/40 p-4">
              <h3 className="text-sm font-bold text-brand-brown">Assigned teachers</h3>
              <ul className="mt-2 space-y-1.5 text-xs">
                {detailQuery.data.teachers.length === 0 ? (
                  <li className="text-brand-muted">No teachers assigned yet.</li>
                ) : (
                  detailQuery.data.teachers.map((t) => (
                    <li key={t.id} className="flex items-center justify-between rounded-lg bg-white px-3 py-1.5">
                      <span>
                        <strong>{t.name}</strong> ({t.loginId})
                        {t.subject ? ` • ${t.subject.name}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          removeTeacherMutation.mutate({
                            batchId: detailQuery.data.id,
                            teacherUserId: t.id,
                          })
                        }
                        className="font-semibold text-brand-error underline"
                      >
                        Remove
                      </button>
                    </li>
                  ))
                )}
              </ul>
              <div className="mt-3 flex gap-2">
                <select
                  aria-label="Select teacher to assign"
                  value={teacherToAdd}
                  onChange={(e) => setTeacherToAdd(e.target.value)}
                  className="flex-1 rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs text-brand-text"
                >
                  <option value="">Assign a teacher…</option>
                  {(teachersQuery.data ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.loginId}
                      {t.subject ? ` - ${t.subject.name}` : ''})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!teacherToAdd || addTeacherMutation.isPending}
                  onClick={() =>
                    addTeacherMutation.mutate({
                      batchId: detailQuery.data.id,
                      teacherUserId: teacherToAdd,
                    })
                  }
                  className="rounded-xl bg-brand-brown px-3 py-1.5 text-xs font-semibold text-brand-surface disabled:opacity-60"
                >
                  Assign
                </button>
              </div>
            </div>

            {/* Linked Courses */}
            <div className="rounded-xl border border-brand-border bg-brand-beige/40 p-4">
              <h3 className="text-sm font-bold text-brand-brown">Linked courses</h3>
              <ul className="mt-2 space-y-1.5 text-xs">
                {detailQuery.data.courses.length === 0 ? (
                  <li className="text-brand-muted">No courses linked yet.</li>
                ) : (
                  detailQuery.data.courses.map((c) => (
                    <li key={c.id} className="flex items-center justify-between rounded-lg bg-white px-3 py-1.5">
                      <span>
                        <strong>{c.title}</strong> ({c.subject.name})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          removeCourseMutation.mutate({
                            batchId: detailQuery.data.id,
                            courseId: c.id,
                          })
                        }
                        className="font-semibold text-brand-error underline"
                      >
                        Unlink
                      </button>
                    </li>
                  ))
                )}
              </ul>
              <div className="mt-3 flex gap-2">
                <select
                  aria-label="Select course to link"
                  value={courseToAdd}
                  onChange={(e) => setCourseToAdd(e.target.value)}
                  className="flex-1 rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs text-brand-text"
                >
                  <option value="">Link a course…</option>
                  {(coursesQuery.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.subject.name})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!courseToAdd || addCourseMutation.isPending}
                  onClick={() =>
                    addCourseMutation.mutate({
                      batchId: detailQuery.data.id,
                      courseId: courseToAdd,
                    })
                  }
                  className="rounded-xl bg-brand-brown px-3 py-1.5 text-xs font-semibold text-brand-surface disabled:opacity-60"
                >
                  Link
                </button>
              </div>
            </div>
          </div>

          {/* Enrol Student into this Batch */}
          <div className="rounded-xl border border-brand-border bg-brand-beige/40 p-4">
            <h3 className="text-sm font-bold text-brand-brown">Enrol student in this batch</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              <select
                aria-label="Select student to enrol"
                value={studentToEnrol}
                onChange={(e) => setStudentToEnrol(e.target.value)}
                className="min-w-[220px] flex-1 rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs text-brand-text"
              >
                <option value="">Select student…</option>
                {(studentsQuery.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.loginId})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={enrolReason}
                onChange={(e) => setEnrolReason(e.target.value)}
                placeholder="Reason / note (optional)"
                className="flex-1 rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs text-brand-text"
              />
              <button
                type="button"
                disabled={!studentToEnrol || enrolStudentMutation.isPending}
                onClick={() =>
                  enrolStudentMutation.mutate({
                    batchId: detailQuery.data.id,
                    studentUserId: studentToEnrol,
                    reason: enrolReason.trim() || undefined,
                  })
                }
                className="rounded-xl bg-brand-brown px-4 py-1.5 text-xs font-semibold text-brand-surface disabled:opacity-60"
              >
                Enrol student
              </button>
            </div>

            <h4 className="mt-4 text-xs font-bold uppercase tracking-wider text-brand-muted">
              Active enrolled students ({detailQuery.data.activeStudents?.length ?? 0})
            </h4>
            {!detailQuery.data.activeStudents || detailQuery.data.activeStudents.length === 0 ? (
              <p className="mt-2 text-xs text-brand-muted">No active students in this batch yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-brand-border text-xs">
                {detailQuery.data.activeStudents.map((s) => (
                  <li key={s.enrolmentId} className="flex flex-wrap items-center justify-between py-2">
                    <span>
                      <strong>{s.name}</strong> ({s.loginId})
                      {s.guardianName ? ` • Guardian: ${s.guardianName}` : ''}
                    </span>
                    <span className="text-brand-muted">Joined {s.startDate ?? '—'}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ) : null}

      {/* Edit Batch Dialog */}
      {editingBatch ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-batch-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg">
            <h2 id="edit-batch-title" className="text-lg font-bold text-brand-brown">
              Edit batch ({editingBatch.code})
            </h2>
            <form
              onSubmit={editForm.handleSubmit((values) =>
                updateMutation.mutate({ id: editingBatch.id, values }),
              )}
              noValidate
              className="mt-4 space-y-3"
            >
              <div>
                <label htmlFor="edit-batch-name" className="block text-xs font-semibold text-brand-text">
                  Name
                </label>
                <input
                  id="edit-batch-name"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('name')}
                />
              </div>
              <div>
                <label htmlFor="edit-batch-code" className="block text-xs font-semibold text-brand-text">
                  Code
                </label>
                <input
                  id="edit-batch-code"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('code')}
                />
              </div>
              <div>
                <label htmlFor="edit-batch-type" className="block text-xs font-semibold text-brand-text">
                  Type
                </label>
                <select
                  id="edit-batch-type"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('type')}
                >
                  <option value="NORMAL">NORMAL</option>
                  <option value="RANKER">RANKER</option>
                </select>
              </div>
              <div>
                <label htmlFor="edit-batch-exam-track" className="block text-xs font-semibold text-brand-text">
                  Exam track
                </label>
                <select
                  id="edit-batch-exam-track"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('examTrack')}
                >
                  <option value="BOARDS">BOARDS</option>
                  <option value="JEE">JEE</option>
                  <option value="NEET">NEET</option>
                </select>
              </div>
              <div>
                <label htmlFor="edit-batch-year" className="block text-xs font-semibold text-brand-text">
                  Academic year
                </label>
                <input
                  id="edit-batch-year"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('academicYear')}
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingBatch(null)}
                  className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateMutation.isPending}
                  className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface"
                >
                  Save changes
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
      {/* Phase 7A: Ranker Batch Candidates, Recommendations & Student Weekly Reports */}
      <StaffRankerSection mode="admin" batches={batchesQuery.data?.items ?? []} />
    </div>
  );
}
