import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { apiRequest } from '../../lib/api/client';
import {
  ApiClientError,
  type BatchDto,
  type StudentDto,
  type UserStatus,
} from '../../lib/api/types';
import { PermanentDeleteModal, type PermanentDeleteTarget } from './PermanentDeleteModal';

const LOGIN_ID_REGEX = /^[A-Za-z0-9._-]{3,32}$/;

const createStudentSchema = z.object({
  loginId: z
    .string()
    .trim()
    .regex(LOGIN_ID_REGEX, 'ID must be 3–32 characters: letters, numbers, dot, underscore or hyphen.'),
  name: z.string().trim().min(1, 'Name is required.').max(120),
  initialPassword: z.string().min(8, 'Use at least 8 characters.').max(128),
  guardianName: z.string().trim().max(120).optional().or(z.literal('')),
  guardianPhone: z
    .string()
    .trim()
    .regex(/^\+?[0-9][0-9 -]{6,19}$/, 'Enter a valid phone number.')
    .optional()
    .or(z.literal('')),
  dateOfJoining: z.string().optional().or(z.literal('')),
  email: z.string().trim().email('Enter a valid email.').optional().or(z.literal('')),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9][0-9 -]{6,19}$/, 'Enter a valid phone number.')
    .optional()
    .or(z.literal('')),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});

type CreateStudentValues = z.infer<typeof createStudentSchema>;

const editStudentSchema = z.object({
  loginId: z
    .string()
    .trim()
    .regex(LOGIN_ID_REGEX, 'ID must be 3–32 characters: letters, numbers, dot, underscore or hyphen.'),
  name: z.string().trim().min(1, 'Name is required.').max(120),
  guardianName: z.string().trim().max(120).optional().or(z.literal('')),
  guardianPhone: z
    .string()
    .trim()
    .regex(/^\+?[0-9][0-9 -]{6,19}$/, 'Enter a valid phone number.')
    .optional()
    .or(z.literal('')),
  dateOfJoining: z.string().optional().or(z.literal('')),
  email: z.string().trim().email('Enter a valid email.').optional().or(z.literal('')),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9][0-9 -]{6,19}$/, 'Enter a valid phone number.')
    .optional()
    .or(z.literal('')),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});

type EditStudentValues = z.infer<typeof editStudentSchema>;

/**
 * D-07, D-09, D-10, D-11, D-50:
 * - Admin creates, views, edits, activates, deactivates and archives students.
 * - Search, filter, sort, paginate, detail view, batch links.
 * - Courses come from batches (D-07), never stored directly on student.
 * - Student can hold many active enrolments at once (e.g. Normal + Ranker); duplicate active enrolment in the SAME batch is blocked (D-09).
 * - Moving a student between batches = end old enrolment + create new one with date and reason (D-11).
 * - No permanent delete in Phase 2 (D-50).
 */
export function AdminStudentsPage() {
  const queryClient = useQueryClient();

  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<UserStatus | 'DEFAULT'>('DEFAULT');
  const [batchFilter, setBatchFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<'createdAt' | 'name' | 'loginId'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [detailStudentId, setDetailStudentId] = useState<string | null>(null);
  const [editingStudent, setEditingStudent] = useState<StudentDto | null>(null);
  const [resetTarget, setResetTarget] = useState<StudentDto | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PermanentDeleteTarget | null>(null);

  // Enrolment controls inside Student detail drawer
  const [enrolBatchId, setEnrolBatchId] = useState('');
  const [enrolStartDate, setEnrolStartDate] = useState('');
  const [enrolReason, setEnrolReason] = useState('');

  const [endingEnrolmentId, setEndingEnrolmentId] = useState<string | null>(null);
  const [endStatusValue, setEndStatusValue] = useState<'COMPLETED' | 'DROPPED'>('COMPLETED');
  const [endDateValue, setEndDateValue] = useState('');
  const [endReasonValue, setEndReasonValue] = useState('');

  const [transferFromEnrolmentId, setTransferFromEnrolmentId] = useState<string | null>(null);
  const [transferToBatchId, setTransferToBatchId] = useState('');
  const [transferEndStatus, setTransferEndStatus] = useState<'COMPLETED' | 'DROPPED'>('COMPLETED');
  const [transferDate, setTransferDate] = useState('');
  const [transferReason, setTransferReason] = useState('');

  const batchesQuery = useQuery({
    queryKey: ['admin', 'batches', 'for-students'],
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto[]>('/admin/batches?page=1&pageSize=100');
      return data;
    },
  });

  const studentsQuery = useQuery({
    queryKey: ['admin', 'students', { search, statusFilter, batchFilter, sortBy, sortOrder, page }],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '20',
        sortBy,
        sortOrder,
      });
      if (search.trim()) params.set('q', search.trim());
      if (statusFilter !== 'DEFAULT') params.set('status', statusFilter);
      if (batchFilter !== 'ALL') params.set('batchId', batchFilter);
      const { data, meta } = await apiRequest<StudentDto[]>(`/admin/students?${params.toString()}`);
      return { items: data, total: Number(meta.total ?? data.length) };
    },
  });

  const detailQuery = useQuery({
    queryKey: ['admin', 'students', 'detail', detailStudentId],
    enabled: Boolean(detailStudentId),
    queryFn: async () => {
      const { data } = await apiRequest<StudentDto>(`/admin/students/${detailStudentId}`);
      return data;
    },
  });

  const createForm = useForm<CreateStudentValues>({
    resolver: zodResolver(createStudentSchema),
    defaultValues: {
      loginId: '',
      name: '',
      initialPassword: '',
      guardianName: '',
      guardianPhone: '',
      dateOfJoining: '',
      email: '',
      phone: '',
      notes: '',
    },
  });

  const editForm = useForm<EditStudentValues>({
    resolver: zodResolver(editStudentSchema),
  });

  const createMutation = useMutation({
    mutationFn: async (values: CreateStudentValues) => {
      return apiRequest<StudentDto>('/admin/students', {
        method: 'POST',
        body: {
          loginId: values.loginId,
          name: values.name,
          initialPassword: values.initialPassword,
          guardianName: values.guardianName || null,
          guardianPhone: values.guardianPhone || null,
          dateOfJoining: values.dateOfJoining || null,
          email: values.email || null,
          phone: values.phone || null,
          notes: values.notes || null,
          batchIds: selectedBatchIds,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Student "${data.name}" (${data.loginId}) created.`,
      });
      setShowCreate(false);
      setSelectedBatchIds([]);
      createForm.reset({
        loginId: '',
        name: '',
        initialPassword: '',
        guardianName: '',
        guardianPhone: '',
        dateOfJoining: '',
        email: '',
        phone: '',
        notes: '',
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'students'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not create student.',
      });
    },
  });

  const editMutation = useMutation({
    mutationFn: async ({ id, values }: { id: string; values: EditStudentValues }) => {
      return apiRequest<StudentDto>(`/admin/students/${id}`, {
        method: 'PATCH',
        body: {
          loginId: values.loginId,
          name: values.name,
          guardianName: values.guardianName || null,
          guardianPhone: values.guardianPhone || null,
          dateOfJoining: values.dateOfJoining || null,
          email: values.email || null,
          phone: values.phone || null,
          notes: values.notes || null,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Student "${data.name}" updated.` });
      setEditingStudent(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'students'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update student.',
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: UserStatus }) => {
      return apiRequest<StudentDto>(`/admin/students/${id}/status`, {
        method: 'PATCH',
        body: { status },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Student "${data.loginId}" status is now ${data.status}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'students'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update student status.',
      });
    },
  });

  const enrolMutation = useMutation({
    mutationFn: async ({
      studentId,
      batchId,
      startDate,
      reason,
    }: {
      studentId: string;
      batchId: string;
      startDate?: string;
      reason?: string;
    }) => {
      return apiRequest<StudentDto>(`/admin/students/${studentId}/enrolments`, {
        method: 'POST',
        body: {
          batchId,
          ...(startDate ? { startDate } : {}),
          ...(reason ? { reason } : {}),
        },
      });
    },
    onSuccess: () => {
      setEnrolBatchId('');
      setEnrolStartDate('');
      setEnrolReason('');
      setBanner({ kind: 'success', text: 'Student enrolled in batch.' });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'students'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not enrol student.',
      });
    },
  });

  const endEnrolmentMutation = useMutation({
    mutationFn: async ({
      studentId,
      enrolmentId,
      status,
      endDate,
      endedReason,
    }: {
      studentId: string;
      enrolmentId: string;
      status: 'COMPLETED' | 'DROPPED';
      endDate?: string;
      endedReason: string;
    }) => {
      return apiRequest<StudentDto>(`/admin/students/${studentId}/enrolments/${enrolmentId}`, {
        method: 'PATCH',
        body: {
          status,
          ...(endDate ? { endDate } : {}),
          endedReason,
        },
      });
    },
    onSuccess: () => {
      setEndingEnrolmentId(null);
      setEndReasonValue('');
      setEndDateValue('');
      setBanner({ kind: 'success', text: 'Enrolment ended and history preserved.' });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'students'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not end enrolment.',
      });
    },
  });

  const transferMutation = useMutation({
    mutationFn: async ({
      studentId,
      fromEnrolmentId,
      toBatchId,
      endStatus,
      date,
      reason,
    }: {
      studentId: string;
      fromEnrolmentId: string;
      toBatchId: string;
      endStatus: 'COMPLETED' | 'DROPPED';
      date?: string;
      reason: string;
    }) => {
      return apiRequest<StudentDto>(`/admin/students/${studentId}/enrolments/transfer`, {
        method: 'POST',
        body: {
          fromEnrolmentId,
          toBatchId,
          endStatus,
          ...(date ? { date } : {}),
          reason,
        },
      });
    },
    onSuccess: () => {
      setTransferFromEnrolmentId(null);
      setTransferToBatchId('');
      setTransferDate('');
      setTransferReason('');
      setBanner({ kind: 'success', text: 'Student transferred to new batch and history saved.' });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'students'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not transfer student.',
      });
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: async ({ id, newPassword }: { id: string; newPassword: string }) => {
      return apiRequest(`/admin/users/${id}/reset-password`, {
        method: 'POST',
        body: { newPassword },
      });
    },
    onSuccess: () => {
      setBanner({
        kind: 'success',
        text: `Password reset for ${resetTarget?.loginId}. Active sessions were revoked.`,
      });
      setResetTarget(null);
      setResetPasswordValue('');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'students'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not reset password.',
      });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-brown">Students</h1>
          <p className="mt-0.5 text-sm text-brand-muted">
            Manage student accounts, guardian details, batch enrolments and enrolment history. Use <strong>Archive</strong> for real students who left (preserves fee, attendance &amp; test history); use <strong>Delete permanently</strong> only for unused accounts created by mistake.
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
          {showCreate ? 'Close form' : 'Create student'}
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
          aria-label="Create student"
          className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm"
        >
          <h2 className="text-lg font-bold text-brand-brown">Create student account</h2>
          <form
            onSubmit={createForm.handleSubmit((v) => createMutation.mutate(v))}
            noValidate
            className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
          >
            <div>
              <label htmlFor="stu-loginId" className="block text-xs font-semibold text-brand-text">
                Student ID (unique)
              </label>
              <input
                id="stu-loginId"
                type="text"
                placeholder="e.g. STU-0001"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('loginId')}
              />
              {createForm.formState.errors.loginId ? (
                <p role="alert" className="mt-1 text-xs text-brand-error">
                  {createForm.formState.errors.loginId.message}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="stu-name" className="block text-xs font-semibold text-brand-text">
                Full name
              </label>
              <input
                id="stu-name"
                type="text"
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
              <label htmlFor="stu-password" className="block text-xs font-semibold text-brand-text">
                Initial temporary password
              </label>
              <input
                id="stu-password"
                type="password"
                autoComplete="new-password"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('initialPassword')}
              />
              {createForm.formState.errors.initialPassword ? (
                <p role="alert" className="mt-1 text-xs text-brand-error">
                  {createForm.formState.errors.initialPassword.message}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="stu-joining" className="block text-xs font-semibold text-brand-text">
                Date of joining (optional)
              </label>
              <input
                id="stu-joining"
                type="date"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('dateOfJoining')}
              />
            </div>

            <div>
              <label htmlFor="stu-guardian-name" className="block text-xs font-semibold text-brand-text">
                Guardian name (optional)
              </label>
              <input
                id="stu-guardian-name"
                type="text"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('guardianName')}
              />
            </div>

            <div>
              <label htmlFor="stu-guardian-phone" className="block text-xs font-semibold text-brand-text">
                Guardian phone (optional)
              </label>
              <input
                id="stu-guardian-phone"
                type="text"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('guardianPhone')}
              />
            </div>

            <div>
              <label htmlFor="stu-phone" className="block text-xs font-semibold text-brand-text">
                Student phone (optional)
              </label>
              <input
                id="stu-phone"
                type="text"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('phone')}
              />
            </div>

            <div>
              <label htmlFor="stu-email" className="block text-xs font-semibold text-brand-text">
                Student email (optional)
              </label>
              <input
                id="stu-email"
                type="email"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('email')}
              />
            </div>

            <div className="sm:col-span-2">
              <p className="text-xs font-semibold text-brand-text">Enrol in batches now (optional)</p>
              <div className="mt-1 max-h-28 overflow-y-auto rounded-xl border border-brand-border bg-white p-2.5 text-xs space-y-1">
                {(batchesQuery.data ?? []).length === 0 ? (
                  <p className="text-brand-muted">No batches available yet.</p>
                ) : (
                  (batchesQuery.data ?? []).map((b) => (
                    <label key={b.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedBatchIds.includes(b.id)}
                        onChange={(e) =>
                          setSelectedBatchIds((prev) =>
                            e.target.checked ? [...prev, b.id] : prev.filter((id) => id !== b.id),
                          )
                        }
                      />
                      <span>
                        {b.name} ({b.code}) • {b.type}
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
                {createMutation.isPending ? 'Creating…' : 'Create student'}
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
            <label htmlFor="search-students" className="sr-only">
              Search students
            </label>
            <input
              id="search-students"
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by Student ID, name or guardian…"
              className="w-full rounded-xl border border-brand-border bg-white px-3.5 py-2 text-sm text-brand-text"
            />
          </div>

          <select
            aria-label="Filter students by batch"
            value={batchFilter}
            onChange={(e) => {
              setBatchFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
          >
            <option value="ALL">All batches</option>
            {(batchesQuery.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.code})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter students by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as UserStatus | 'DEFAULT');
              setPage(1);
            }}
            className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
          >
            <option value="DEFAULT">Active & Inactive (default)</option>
            <option value="ACTIVE">ACTIVE only</option>
            <option value="INACTIVE">INACTIVE only</option>
            <option value="ARCHIVED">ARCHIVED only</option>
          </select>

          <select
            aria-label="Sort students"
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [sb, so] = e.target.value.split(':') as ['createdAt' | 'name' | 'loginId', 'asc' | 'desc'];
              setSortBy(sb);
              setSortOrder(so);
            }}
            className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
          >
            <option value="createdAt:desc">Newest first</option>
            <option value="name:asc">Name A–Z</option>
            <option value="loginId:asc">Student ID A–Z</option>
          </select>
        </div>

        {studentsQuery.isLoading ? (
          <p className="mt-6 text-sm text-brand-muted">Loading students…</p>
        ) : studentsQuery.isError ? (
          <p role="alert" className="mt-6 text-sm text-brand-error">
            Could not load students.
          </p>
        ) : !studentsQuery.data || studentsQuery.data.items.length === 0 ? (
          <div className="mt-6 rounded-xl bg-brand-blue-pale/60 px-4 py-6 text-center text-sm text-brand-muted">
            No students found.
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-brand-border text-xs uppercase tracking-wider text-brand-muted">
                  <th className="py-2.5 pr-4">Student ID</th>
                  <th className="py-2.5 pr-4">Name & Guardian</th>
                  <th className="py-2.5 pr-4">Active batches</th>
                  <th className="py-2.5 pr-4">Derived courses</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {studentsQuery.data.items.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 pr-4 font-bold text-brand-text">{s.loginId}</td>
                    <td className="py-3 pr-4 text-brand-text">
                      <div className="font-semibold">{s.name}</div>
                      <div className="text-xs text-brand-muted">
                        {[
                          s.guardianName ? `Guardian: ${s.guardianName}` : null,
                          s.guardianPhone,
                          s.phone,
                        ]
                          .filter(Boolean)
                          .join(' • ') || '—'}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      {s.activeBatches.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {s.activeBatches.map((b) => (
                            <span
                              key={b.enrolmentId}
                              className={`rounded-full px-2 py-0.5 font-semibold ${
                                b.type === 'RANKER'
                                  ? 'bg-brand-brown text-brand-surface'
                                  : 'bg-brand-blue-pale text-brand-text'
                              }`}
                            >
                              {b.name} ({b.code})
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-brand-muted">Not enrolled</span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-xs text-brand-muted">
                      {s.derivedCourses.length > 0
                        ? s.derivedCourses.map((c) => c.title).join(', ')
                        : '—'}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          s.status === 'ACTIVE'
                            ? 'bg-brand-success/15 text-brand-success'
                            : s.status === 'INACTIVE'
                              ? 'bg-brand-warning/20 text-brand-warning'
                              : 'bg-brand-muted/20 text-brand-muted'
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailStudentId(s.id)}
                          className="rounded-lg bg-brand-blue-pale px-2.5 py-1 text-xs font-bold text-brand-text hover:bg-brand-blue"
                        >
                          Detail & enrolments
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStudent(s);
                            editForm.reset({
                              loginId: s.loginId,
                              name: s.name,
                              guardianName: s.guardianName ?? '',
                              guardianPhone: s.guardianPhone ?? '',
                              dateOfJoining: s.dateOfJoining ?? '',
                              email: s.email ?? '',
                              phone: s.phone ?? '',
                              notes: s.notes ?? '',
                            });
                          }}
                          className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold text-brand-text"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(s);
                            setResetPasswordValue('');
                          }}
                          className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold text-brand-text"
                        >
                          Reset password
                        </button>
                        {s.status !== 'ACTIVE' ? (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: s.id, status: 'ACTIVE' })}
                            className="rounded-lg border border-brand-success/40 px-2.5 py-1 text-xs font-semibold text-brand-success"
                          >
                            Activate
                          </button>
                        ) : null}
                        {s.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: s.id, status: 'INACTIVE' })}
                            className="rounded-lg border border-brand-warning/40 px-2.5 py-1 text-xs font-semibold text-brand-warning"
                          >
                            Deactivate
                          </button>
                        ) : null}
                        {s.status !== 'ARCHIVED' ? (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: s.id, status: 'ARCHIVED' })}
                            className="rounded-lg border border-brand-error/40 px-2.5 py-1 text-xs font-semibold text-brand-error"
                          >
                            Archive
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              id: s.id,
                              loginId: s.loginId,
                              name: s.name,
                              role: 'STUDENT',
                              endpoint: `/admin/students/${s.id}`,
                            })
                          }
                          className="rounded-lg border border-brand-error bg-brand-error/10 px-2.5 py-1 text-xs font-bold text-brand-error hover:bg-brand-error/20"
                        >
                          Delete permanently
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Student Detail & Enrolment History Panel */}
      {detailStudentId && detailQuery.data ? (
        <section
          aria-label="Student detail"
          className="rounded-2xl border-2 border-brand-brown/40 bg-brand-surface p-6 shadow-md space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold text-brand-brown">
                {detailQuery.data.name} ({detailQuery.data.loginId})
              </h2>
              <p className="text-xs text-brand-muted">
                Joined: {detailQuery.data.dateOfJoining ?? '—'} • Guardian:{' '}
                {detailQuery.data.guardianName ?? '—'} ({detailQuery.data.guardianPhone ?? '—'})
              </p>
            </div>
            <button
              type="button"
              onClick={() => setDetailStudentId(null)}
              className="rounded-xl border border-brand-border bg-white px-3.5 py-1.5 text-xs font-semibold text-brand-text"
            >
              Close detail
            </button>
          </div>

          {/* Enrol in a Batch */}
          <div className="rounded-xl border border-brand-border bg-brand-beige/40 p-4">
            <h3 className="text-sm font-bold text-brand-brown">Enrol in a batch</h3>
            <p className="text-xs text-brand-muted">
              A student can hold multiple active enrolments across different batches (e.g. a regular batch and a Ranker Batch). Duplicate active enrolment in the same batch is blocked.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <select
                aria-label="Select batch to enrol student"
                value={enrolBatchId}
                onChange={(e) => setEnrolBatchId(e.target.value)}
                className="min-w-[200px] flex-1 rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs text-brand-text"
              >
                <option value="">Select batch…</option>
                {(batchesQuery.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code}) • {b.type}
                  </option>
                ))}
              </select>
              <input
                type="date"
                aria-label="Enrolment start date"
                value={enrolStartDate}
                onChange={(e) => setEnrolStartDate(e.target.value)}
                className="rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs text-brand-text"
              />
              <input
                type="text"
                aria-label="Enrolment reason"
                value={enrolReason}
                onChange={(e) => setEnrolReason(e.target.value)}
                placeholder="Reason / note (optional)"
                className="flex-1 rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs text-brand-text"
              />
              <button
                type="button"
                disabled={!enrolBatchId || enrolMutation.isPending}
                onClick={() =>
                  enrolMutation.mutate({
                    studentId: detailQuery.data.id,
                    batchId: enrolBatchId,
                    startDate: enrolStartDate || undefined,
                    reason: enrolReason.trim() || undefined,
                  })
                }
                className="rounded-xl bg-brand-brown px-4 py-1.5 text-xs font-semibold text-brand-surface disabled:opacity-60"
              >
                Enrol
              </button>
            </div>
          </div>

          {/* Derived Courses */}
          <div className="rounded-xl border border-brand-border bg-brand-beige/40 p-4">
            <h3 className="text-sm font-bold text-brand-brown">
              Courses (derived from active batches)
            </h3>
            {detailQuery.data.derivedCourses.length === 0 ? (
              <p className="mt-2 text-xs text-brand-muted">
                No active courses. Enrol the student in a batch that has linked courses.
              </p>
            ) : (
              <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                {detailQuery.data.derivedCourses.map((c) => (
                  <li key={c.id} className="rounded-lg bg-white p-2.5">
                    <p className="font-bold text-brand-text">{c.title}</p>
                    <p className="text-brand-muted">
                      Subject: {c.subject.name} • Via:{' '}
                      {(c.fromBatches ?? []).map((b) => b.name).join(', ')}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Enrolment History Table */}
          <div>
            <h3 className="text-sm font-bold text-brand-brown">Full enrolment history</h3>
            {detailQuery.data.enrolmentHistory.length === 0 ? (
              <p className="mt-2 text-xs text-brand-muted">No enrolment records yet.</p>
            ) : (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-brand-border uppercase text-brand-muted">
                      <th className="py-2 pr-3">Batch</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Start</th>
                      <th className="py-2 pr-3">End</th>
                      <th className="py-2 pr-3">Reasons</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-border">
                    {detailQuery.data.enrolmentHistory.map((e) => (
                      <tr key={e.id}>
                        <td className="py-2 pr-3 font-semibold text-brand-text">
                          {e.batchName} ({e.batchCode})
                        </td>
                        <td className="py-2 pr-3">{e.batchType}</td>
                        <td className="py-2 pr-3 font-semibold">{e.status}</td>
                        <td className="py-2 pr-3">{e.startDate ?? '—'}</td>
                        <td className="py-2 pr-3">{e.endDate ?? '—'}</td>
                        <td className="py-2 pr-3 text-brand-muted">
                          {[e.reason, e.endedReason ? `Ended: ${e.endedReason}` : null]
                            .filter(Boolean)
                            .join(' • ') || '—'}
                        </td>
                        <td className="py-2 text-right">
                          {e.status === 'ACTIVE' ? (
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setTransferFromEnrolmentId(e.id);
                                  setTransferToBatchId('');
                                  setTransferReason('');
                                }}
                                className="rounded bg-brand-blue-pale px-2 py-0.5 font-semibold text-brand-text"
                              >
                                Move batch
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEndingEnrolmentId(e.id);
                                  setEndReasonValue('');
                                }}
                                className="rounded border border-brand-error/40 px-2 py-0.5 font-semibold text-brand-error"
                              >
                                End enrolment
                              </button>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      ) : null}

      {/* End Enrolment Modal */}
      {endingEnrolmentId && detailQuery.data ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="end-enrolment-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg space-y-3">
            <h2 id="end-enrolment-title" className="text-lg font-bold text-brand-brown">
              End enrolment
            </h2>
            <div>
              <label htmlFor="end-enr-status" className="block text-xs font-semibold text-brand-text">
                New enrolment status
              </label>
              <select
                id="end-enr-status"
                value={endStatusValue}
                onChange={(e) => setEndStatusValue(e.target.value as 'COMPLETED' | 'DROPPED')}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
              >
                <option value="COMPLETED">COMPLETED</option>
                <option value="DROPPED">DROPPED</option>
              </select>
            </div>
            <div>
              <label htmlFor="end-enr-date" className="block text-xs font-semibold text-brand-text">
                End date (optional, defaults to today)
              </label>
              <input
                id="end-enr-date"
                type="date"
                value={endDateValue}
                onChange={(e) => setEndDateValue(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
              />
            </div>
            <div>
              <label htmlFor="end-enr-reason" className="block text-xs font-semibold text-brand-text">
                Reason (required)
              </label>
              <input
                id="end-enr-reason"
                type="text"
                value={endReasonValue}
                onChange={(e) => setEndReasonValue(e.target.value)}
                placeholder="e.g. Completed academic session"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={() => setEndingEnrolmentId(null)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!endReasonValue.trim() || endEnrolmentMutation.isPending}
                onClick={() =>
                  endEnrolmentMutation.mutate({
                    studentId: detailQuery.data.id,
                    enrolmentId: endingEnrolmentId,
                    status: endStatusValue,
                    endDate: endDateValue || undefined,
                    endedReason: endReasonValue.trim(),
                  })
                }
                className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface disabled:opacity-60"
              >
                Confirm end enrolment
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Move / Transfer Batch Modal (D-11) */}
      {transferFromEnrolmentId && detailQuery.data ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="transfer-batch-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg space-y-3">
            <h2 id="transfer-batch-title" className="text-lg font-bold text-brand-brown">
              Move student to another batch
            </h2>
            <p className="text-xs text-brand-muted">
              Ends the current enrolment with a recorded date and reason, and creates a new active enrolment in the target batch.
            </p>
            <div>
              <label htmlFor="transfer-to-batch" className="block text-xs font-semibold text-brand-text">
                Target batch
              </label>
              <select
                id="transfer-to-batch"
                value={transferToBatchId}
                onChange={(e) => setTransferToBatchId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
              >
                <option value="">Select target batch…</option>
                {(batchesQuery.data ?? []).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="transfer-end-status" className="block text-xs font-semibold text-brand-text">
                Mark previous enrolment as
              </label>
              <select
                id="transfer-end-status"
                value={transferEndStatus}
                onChange={(e) => setTransferEndStatus(e.target.value as 'COMPLETED' | 'DROPPED')}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
              >
                <option value="COMPLETED">COMPLETED</option>
                <option value="DROPPED">DROPPED</option>
              </select>
            </div>
            <div>
              <label htmlFor="transfer-date" className="block text-xs font-semibold text-brand-text">
                Transfer date (optional, defaults to today)
              </label>
              <input
                id="transfer-date"
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
              />
            </div>
            <div>
              <label htmlFor="transfer-reason" className="block text-xs font-semibold text-brand-text">
                Reason (required)
              </label>
              <input
                id="transfer-reason"
                type="text"
                value={transferReason}
                onChange={(e) => setTransferReason(e.target.value)}
                placeholder="e.g. Shifted to evening batch"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={() => setTransferFromEnrolmentId(null)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!transferToBatchId || !transferReason.trim() || transferMutation.isPending}
                onClick={() =>
                  transferMutation.mutate({
                    studentId: detailQuery.data.id,
                    fromEnrolmentId: transferFromEnrolmentId,
                    toBatchId: transferToBatchId,
                    endStatus: transferEndStatus,
                    date: transferDate || undefined,
                    reason: transferReason.trim(),
                  })
                }
                className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface disabled:opacity-60"
              >
                Confirm batch transfer
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Edit Student Dialog */}
      {editingStudent ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-student-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg">
            <h2 id="edit-student-title" className="text-lg font-bold text-brand-brown">
              Edit student ({editingStudent.loginId})
            </h2>
            <form
              onSubmit={editForm.handleSubmit((values) =>
                editMutation.mutate({ id: editingStudent.id, values }),
              )}
              noValidate
              className="mt-4 space-y-3"
            >
              <div>
                <label htmlFor="edit-stu-loginId" className="block text-xs font-semibold text-brand-text">
                  Student ID
                </label>
                <input
                  id="edit-stu-loginId"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('loginId')}
                />
              </div>
              <div>
                <label htmlFor="edit-stu-name" className="block text-xs font-semibold text-brand-text">
                  Full name
                </label>
                <input
                  id="edit-stu-name"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('name')}
                />
              </div>
              <div>
                <label htmlFor="edit-stu-gname" className="block text-xs font-semibold text-brand-text">
                  Guardian name
                </label>
                <input
                  id="edit-stu-gname"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('guardianName')}
                />
              </div>
              <div>
                <label htmlFor="edit-stu-gphone" className="block text-xs font-semibold text-brand-text">
                  Guardian phone
                </label>
                <input
                  id="edit-stu-gphone"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('guardianPhone')}
                />
              </div>
              <div>
                <label htmlFor="edit-stu-phone" className="block text-xs font-semibold text-brand-text">
                  Student phone
                </label>
                <input
                  id="edit-stu-phone"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('phone')}
                />
              </div>
              <div>
                <label htmlFor="edit-stu-email" className="block text-xs font-semibold text-brand-text">
                  Student email
                </label>
                <input
                  id="edit-stu-email"
                  type="email"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('email')}
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editMutation.isPending}
                  className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface"
                >
                  Save changes
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {/* Reset Password Dialog */}
      {resetTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-stu-pw-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg">
            <h2 id="reset-stu-pw-title" className="text-lg font-bold text-brand-brown">
              Reset password for {resetTarget.loginId}
            </h2>
            <div className="mt-4">
              <label htmlFor="reset-stu-new-pw" className="block text-xs font-semibold text-brand-text">
                New temporary password
              </label>
              <input
                id="reset-stu-new-pw"
                type="password"
                value={resetPasswordValue}
                onChange={(e) => setResetPasswordValue(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetPasswordMutation.isPending || resetPasswordValue.length < 8}
                onClick={() =>
                  resetPasswordMutation.mutate({
                    id: resetTarget.id,
                    newPassword: resetPasswordValue,
                  })
                }
                className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface disabled:opacity-60"
              >
                Confirm password reset
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {deleteTarget ? (
        <PermanentDeleteModal
          target={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onDeleted={(msg) => {
            setDeleteTarget(null);
            setBanner({ kind: 'success', text: msg });
            void queryClient.invalidateQueries({ queryKey: ['admin', 'students'] });
          }}
          onArchiveInstead={() => {
            const id = deleteTarget.id;
            setDeleteTarget(null);
            statusMutation.mutate({ id, status: 'ARCHIVED' });
          }}
        />
      ) : null}
    </div>
  );
}
