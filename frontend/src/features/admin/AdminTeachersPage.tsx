import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { apiRequest } from '../../lib/api/client';
import {
  ApiClientError,
  type BatchDto,
  type SubjectDto,
  type TeacherDto,
  type UserStatus,
} from '../../lib/api/types';
import { PermanentDeleteModal, type PermanentDeleteTarget } from './PermanentDeleteModal';

const LOGIN_ID_REGEX = /^[A-Za-z0-9._-]{3,32}$/;

const createTeacherSchema = z.object({
  loginId: z
    .string()
    .trim()
    .regex(LOGIN_ID_REGEX, 'ID must be 3–32 characters: letters, numbers, dot, underscore or hyphen.'),
  name: z.string().trim().min(1, 'Name is required.').max(120),
  initialPassword: z.string().min(8, 'Use at least 8 characters.').max(128),
  subjectId: z.string().uuid('Select a subject.'),
  qualification: z.string().trim().max(160).optional().or(z.literal('')),
  email: z.string().trim().email('Enter a valid email.').optional().or(z.literal('')),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9][0-9 -]{6,19}$/, 'Enter a valid phone number.')
    .optional()
    .or(z.literal('')),
});

type CreateTeacherValues = z.infer<typeof createTeacherSchema>;

const editTeacherSchema = z.object({
  loginId: z
    .string()
    .trim()
    .regex(LOGIN_ID_REGEX, 'ID must be 3–32 characters: letters, numbers, dot, underscore or hyphen.'),
  name: z.string().trim().min(1, 'Name is required.').max(120),
  subjectId: z.string().uuid('Select a subject.'),
  qualification: z.string().trim().max(160).optional().or(z.literal('')),
  email: z.string().trim().email('Enter a valid email.').optional().or(z.literal('')),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9][0-9 -]{6,19}$/, 'Enter a valid phone number.')
    .optional()
    .or(z.literal('')),
});

type EditTeacherValues = z.infer<typeof editTeacherSchema>;

/**
 * D-08, D-10, D-18:
 * - Each teacher has ONE subject on their profile (set by Admin).
 * - Admin assigns teachers to batches on creation and also later.
 * - Activate, deactivate and archive teacher accounts.
 */
export function AdminTeachersPage() {
  const queryClient = useQueryClient();

  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedBatchIds, setSelectedBatchIds] = useState<string[]>([]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<UserStatus | 'DEFAULT'>('DEFAULT');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState<'createdAt' | 'name' | 'loginId'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  const [editingTeacher, setEditingTeacher] = useState<TeacherDto | null>(null);
  const [assigningTeacher, setAssigningTeacher] = useState<TeacherDto | null>(null);
  const [assignBatchIds, setAssignBatchIds] = useState<string[]>([]);
  const [resetTarget, setResetTarget] = useState<TeacherDto | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PermanentDeleteTarget | null>(null);

  const subjectsQuery = useQuery({
    queryKey: ['admin', 'subjects', 'for-teachers'],
    queryFn: async () => {
      const { data } = await apiRequest<SubjectDto[]>('/admin/subjects');
      return data;
    },
  });

  const batchesQuery = useQuery({
    queryKey: ['admin', 'batches', 'for-teachers'],
    queryFn: async () => {
      const { data } = await apiRequest<BatchDto[]>('/admin/batches?page=1&pageSize=100');
      return data;
    },
  });

  const teachersQuery = useQuery({
    queryKey: ['admin', 'teachers', { search, statusFilter, subjectFilter, sortBy, sortOrder }],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: '1',
        pageSize: '50',
        sortBy,
        sortOrder,
      });
      if (search.trim()) params.set('q', search.trim());
      if (statusFilter !== 'DEFAULT') params.set('status', statusFilter);
      if (subjectFilter !== 'ALL') params.set('subjectId', subjectFilter);
      const { data, meta } = await apiRequest<TeacherDto[]>(`/admin/teachers?${params.toString()}`);
      return { items: data, total: Number(meta.total ?? data.length) };
    },
  });

  const createForm = useForm<CreateTeacherValues>({
    resolver: zodResolver(createTeacherSchema),
    defaultValues: {
      loginId: '',
      name: '',
      initialPassword: '',
      subjectId: '',
      qualification: '',
      email: '',
      phone: '',
    },
  });

  const editForm = useForm<EditTeacherValues>({
    resolver: zodResolver(editTeacherSchema),
  });

  const createMutation = useMutation({
    mutationFn: async (values: CreateTeacherValues) => {
      return apiRequest<TeacherDto>('/admin/teachers', {
        method: 'POST',
        body: {
          loginId: values.loginId,
          name: values.name,
          initialPassword: values.initialPassword,
          subjectId: values.subjectId,
          qualification: values.qualification || null,
          email: values.email || null,
          phone: values.phone || null,
          batchIds: selectedBatchIds,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Teacher "${data.name}" (${data.loginId}) created.`,
      });
      setShowCreate(false);
      setSelectedBatchIds([]);
      createForm.reset({
        loginId: '',
        name: '',
        initialPassword: '',
        subjectId: '',
        qualification: '',
        email: '',
        phone: '',
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'teachers'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not create teacher.',
      });
    },
  });

  const editMutation = useMutation({
    mutationFn: async ({ id, values }: { id: string; values: EditTeacherValues }) => {
      return apiRequest<TeacherDto>(`/admin/teachers/${id}`, {
        method: 'PATCH',
        body: {
          loginId: values.loginId,
          name: values.name,
          subjectId: values.subjectId,
          qualification: values.qualification || null,
          email: values.email || null,
          phone: values.phone || null,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Teacher "${data.name}" updated.` });
      setEditingTeacher(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'teachers'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update teacher.',
      });
    },
  });

  const assignBatchesMutation = useMutation({
    mutationFn: async ({ id, batchIds }: { id: string; batchIds: string[] }) => {
      return apiRequest<TeacherDto>(`/admin/teachers/${id}/assign-batches`, {
        method: 'POST',
        body: { batchIds },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Batch assignments updated for "${data.name}".`,
      });
      setAssigningTeacher(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'teachers'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'batches'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update batch assignments.',
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: UserStatus }) => {
      return apiRequest<TeacherDto>(`/admin/teachers/${id}/status`, {
        method: 'PATCH',
        body: { status },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Teacher "${data.loginId}" status is now ${data.status}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'teachers'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update status.',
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
      void queryClient.invalidateQueries({ queryKey: ['admin', 'teachers'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not reset password.',
      });
    },
  });

  const activeSubjects = (subjectsQuery.data ?? []).filter((s) => s.status === 'ACTIVE');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-brown">Teachers</h1>
          <p className="mt-0.5 text-sm text-brand-muted">
            Create teacher accounts with their assigned subject and batches. Teachers see only their assigned batches and students.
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
          {showCreate ? 'Close form' : 'Create teacher'}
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
          aria-label="Create teacher"
          className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm"
        >
          <h2 className="text-lg font-bold text-brand-brown">Create teacher account</h2>
          <form
            onSubmit={createForm.handleSubmit((v) => createMutation.mutate(v))}
            noValidate
            className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
          >
            <div>
              <label htmlFor="tch-loginId" className="block text-xs font-semibold text-brand-text">
                Teacher ID (unique)
              </label>
              <input
                id="tch-loginId"
                type="text"
                placeholder="e.g. TCH-001"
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
              <label htmlFor="tch-name" className="block text-xs font-semibold text-brand-text">
                Full name
              </label>
              <input
                id="tch-name"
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
              <label htmlFor="tch-subject" className="block text-xs font-semibold text-brand-text">
                Subject (one subject per teacher)
              </label>
              <select
                id="tch-subject"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('subjectId')}
              >
                <option value="">Select subject…</option>
                {activeSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              {createForm.formState.errors.subjectId ? (
                <p role="alert" className="mt-1 text-xs text-brand-error">
                  {createForm.formState.errors.subjectId.message}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="tch-password" className="block text-xs font-semibold text-brand-text">
                Initial temporary password
              </label>
              <input
                id="tch-password"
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
              <label htmlFor="tch-qual" className="block text-xs font-semibold text-brand-text">
                Qualification (optional)
              </label>
              <input
                id="tch-qual"
                type="text"
                placeholder="e.g. M.Sc. Chemistry"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('qualification')}
              />
            </div>

            <div>
              <label htmlFor="tch-phone" className="block text-xs font-semibold text-brand-text">
                Phone (optional)
              </label>
              <input
                id="tch-phone"
                type="text"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('phone')}
              />
            </div>

            <div>
              <label htmlFor="tch-email" className="block text-xs font-semibold text-brand-text">
                Email (optional)
              </label>
              <input
                id="tch-email"
                type="email"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('email')}
              />
            </div>

            <div>
              <p className="text-xs font-semibold text-brand-text">Assign batches (optional)</p>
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
                        {b.name} ({b.code})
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
                {createMutation.isPending ? 'Creating…' : 'Create teacher'}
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
            <label htmlFor="search-teachers" className="sr-only">
              Search teachers
            </label>
            <input
              id="search-teachers"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by teacher ID or name…"
              className="w-full rounded-xl border border-brand-border bg-white px-3.5 py-2 text-sm text-brand-text"
            />
          </div>

          <select
            aria-label="Filter teachers by subject"
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
          >
            <option value="ALL">All subjects</option>
            {(subjectsQuery.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter teachers by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as UserStatus | 'DEFAULT')}
            className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
          >
            <option value="DEFAULT">Active & Inactive (default)</option>
            <option value="ACTIVE">ACTIVE only</option>
            <option value="INACTIVE">INACTIVE only</option>
            <option value="ARCHIVED">ARCHIVED only</option>
          </select>

          <select
            aria-label="Sort teachers"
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
            <option value="loginId:asc">ID A–Z</option>
          </select>
        </div>

        {teachersQuery.isLoading ? (
          <p className="mt-6 text-sm text-brand-muted">Loading teachers…</p>
        ) : teachersQuery.isError ? (
          <p role="alert" className="mt-6 text-sm text-brand-error">
            Could not load teachers.
          </p>
        ) : !teachersQuery.data || teachersQuery.data.items.length === 0 ? (
          <div className="mt-6 rounded-xl bg-brand-blue-pale/60 px-4 py-6 text-center text-sm text-brand-muted">
            No teachers found.
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-brand-border text-xs uppercase tracking-wider text-brand-muted">
                  <th className="py-2.5 pr-4">ID</th>
                  <th className="py-2.5 pr-4">Name</th>
                  <th className="py-2.5 pr-4">Subject</th>
                  <th className="py-2.5 pr-4">Assigned batches</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {teachersQuery.data.items.map((t) => (
                  <tr key={t.id}>
                    <td className="py-3 pr-4 font-semibold text-brand-text">{t.loginId}</td>
                    <td className="py-3 pr-4 text-brand-text">
                      <div className="font-semibold">{t.name}</div>
                      {t.qualification || t.phone || t.email ? (
                        <div className="text-xs text-brand-muted">
                          {[t.qualification, t.phone, t.email].filter(Boolean).join(' • ')}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-3 pr-4">
                      {t.subject ? (
                        <span className="rounded-full bg-brand-blue-pale px-2.5 py-0.5 text-xs font-semibold text-brand-text">
                          {t.subject.name}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 pr-4 text-xs text-brand-muted">
                      {t.assignedBatches.length > 0
                        ? t.assignedBatches.map((b) => `${b.name} (${b.code})`).join(', ')
                        : 'No batches assigned'}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          t.status === 'ACTIVE'
                            ? 'bg-brand-success/15 text-brand-success'
                            : t.status === 'INACTIVE'
                              ? 'bg-brand-warning/20 text-brand-warning'
                              : 'bg-brand-muted/20 text-brand-muted'
                        }`}
                      >
                        {t.status}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAssigningTeacher(t);
                            setAssignBatchIds(t.assignedBatches.map((b) => b.id));
                          }}
                          className="rounded-lg bg-brand-blue-pale px-2.5 py-1 text-xs font-bold text-brand-text hover:bg-brand-blue"
                        >
                          Assign batches
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTeacher(t);
                            editForm.reset({
                              loginId: t.loginId,
                              name: t.name,
                              subjectId: t.subject?.id ?? '',
                              qualification: t.qualification ?? '',
                              email: t.email ?? '',
                              phone: t.phone ?? '',
                            });
                          }}
                          className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold text-brand-text"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(t);
                            setResetPasswordValue('');
                          }}
                          className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold text-brand-text"
                        >
                          Reset password
                        </button>
                        {t.status !== 'ACTIVE' ? (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: t.id, status: 'ACTIVE' })}
                            className="rounded-lg border border-brand-success/40 px-2.5 py-1 text-xs font-semibold text-brand-success"
                          >
                            Activate
                          </button>
                        ) : null}
                        {t.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: t.id, status: 'INACTIVE' })}
                            className="rounded-lg border border-brand-warning/40 px-2.5 py-1 text-xs font-semibold text-brand-warning"
                          >
                            Deactivate
                          </button>
                        ) : null}
                        {t.status !== 'ARCHIVED' ? (
                          <button
                            type="button"
                            onClick={() => statusMutation.mutate({ id: t.id, status: 'ARCHIVED' })}
                            className="rounded-lg border border-brand-error/40 px-2.5 py-1 text-xs font-semibold text-brand-error"
                          >
                            Archive
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              id: t.id,
                              loginId: t.loginId,
                              name: t.name,
                              role: 'TEACHER',
                              endpoint: `/admin/teachers/${t.id}`,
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

      {/* Assign Batches Dialog */}
      {assigningTeacher ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="assign-batches-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg">
            <h2 id="assign-batches-title" className="text-lg font-bold text-brand-brown">
              Assign batches for {assigningTeacher.name} ({assigningTeacher.loginId})
            </h2>
            <p className="mt-1 text-xs text-brand-muted">
              Select all batches this teacher should have access to. Removing a teacher from a batch never deletes their past notes, classes or attendance records.
            </p>
            <div className="mt-4 max-h-60 overflow-y-auto space-y-2 rounded-xl border border-brand-border bg-white p-3 text-sm">
              {(batchesQuery.data ?? []).length === 0 ? (
                <p className="text-xs text-brand-muted">No batches available.</p>
              ) : (
                (batchesQuery.data ?? []).map((b) => (
                  <label key={b.id} className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={assignBatchIds.includes(b.id)}
                      onChange={(e) =>
                        setAssignBatchIds((prev) =>
                          e.target.checked ? [...prev, b.id] : prev.filter((id) => id !== b.id),
                        )
                      }
                    />
                    <span>
                      <strong>{b.name}</strong> ({b.code}) • {b.type}
                    </span>
                  </label>
                ))
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAssigningTeacher(null)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={assignBatchesMutation.isPending}
                onClick={() =>
                  assignBatchesMutation.mutate({
                    id: assigningTeacher.id,
                    batchIds: assignBatchIds,
                  })
                }
                className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface"
              >
                Save batch assignments
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Edit Teacher Dialog */}
      {editingTeacher ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-teacher-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg">
            <h2 id="edit-teacher-title" className="text-lg font-bold text-brand-brown">
              Edit teacher ({editingTeacher.loginId})
            </h2>
            <form
              onSubmit={editForm.handleSubmit((values) =>
                editMutation.mutate({ id: editingTeacher.id, values }),
              )}
              noValidate
              className="mt-4 space-y-3"
            >
              <div>
                <label htmlFor="edit-tch-loginId" className="block text-xs font-semibold text-brand-text">
                  Teacher ID
                </label>
                <input
                  id="edit-tch-loginId"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('loginId')}
                />
              </div>
              <div>
                <label htmlFor="edit-tch-name" className="block text-xs font-semibold text-brand-text">
                  Full name
                </label>
                <input
                  id="edit-tch-name"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('name')}
                />
              </div>
              <div>
                <label htmlFor="edit-tch-subject" className="block text-xs font-semibold text-brand-text">
                  Subject
                </label>
                <select
                  id="edit-tch-subject"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('subjectId')}
                >
                  {(subjectsQuery.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="edit-tch-qual" className="block text-xs font-semibold text-brand-text">
                  Qualification
                </label>
                <input
                  id="edit-tch-qual"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('qualification')}
                />
              </div>
              <div>
                <label htmlFor="edit-tch-phone" className="block text-xs font-semibold text-brand-text">
                  Phone
                </label>
                <input
                  id="edit-tch-phone"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('phone')}
                />
              </div>
              <div>
                <label htmlFor="edit-tch-email" className="block text-xs font-semibold text-brand-text">
                  Email
                </label>
                <input
                  id="edit-tch-email"
                  type="email"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('email')}
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingTeacher(null)}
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
          aria-labelledby="reset-tch-pw-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg">
            <h2 id="reset-tch-pw-title" className="text-lg font-bold text-brand-brown">
              Reset password for {resetTarget.loginId}
            </h2>
            <div className="mt-4">
              <label htmlFor="reset-tch-new-pw" className="block text-xs font-semibold text-brand-text">
                New temporary password
              </label>
              <input
                id="reset-tch-new-pw"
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
            void queryClient.invalidateQueries({ queryKey: ['admin', 'teachers'] });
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
