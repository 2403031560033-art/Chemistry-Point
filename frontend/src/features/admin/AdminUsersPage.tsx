import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { apiRequest } from '../../lib/api/client';
import { ApiClientError, type Role, type UserDto, type UserStatus } from '../../lib/api/types';
import { useAuth } from '../../lib/auth/AuthContext';
import { PermanentDeleteModal, type PermanentDeleteTarget } from './PermanentDeleteModal';

const LOGIN_ID_REGEX = /^[A-Za-z0-9._-]{3,32}$/;

const createAccountSchema = z.object({
  role: z.enum(['STUDENT', 'TEACHER', 'MANAGER', 'ADMIN']),
  loginId: z
    .string()
    .trim()
    .regex(LOGIN_ID_REGEX, 'ID must be 3–32 characters: letters, numbers, dot, underscore or hyphen.'),
  name: z.string().trim().min(1, 'Name is required.').max(120),
  initialPassword: z.string().min(8, 'Use at least 8 characters.').max(128),
  email: z.string().trim().email('Enter a valid email.').optional().or(z.literal('')),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9][0-9 -]{6,19}$/, 'Enter a valid phone number.')
    .optional()
    .or(z.literal('')),
});

type CreateAccountFormValues = z.infer<typeof createAccountSchema>;

const editAccountSchema = z.object({
  loginId: z
    .string()
    .trim()
    .regex(LOGIN_ID_REGEX, 'ID must be 3–32 characters: letters, numbers, dot, underscore or hyphen.'),
  name: z.string().trim().min(1, 'Name is required.').max(120),
  email: z.string().trim().email('Enter a valid email.').optional().or(z.literal('')),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9][0-9 -]{6,19}$/, 'Enter a valid phone number.')
    .optional()
    .or(z.literal('')),
});

type EditAccountFormValues = z.infer<typeof editAccountSchema>;

export function AdminUsersPage({ defaultRole }: { defaultRole?: Role }) {
  const { user: currentUser } = useAuth();
  const queryClient = useQueryClient();

  const [roleFilter, setRoleFilter] = useState<Role | 'ALL'>(defaultRole ?? 'ALL');
  const [statusFilter, setStatusFilter] = useState<UserStatus | 'DEFAULT'>('DEFAULT');
  const [search, setSearch] = useState('');
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [editingUser, setEditingUser] = useState<UserDto | null>(null);
  const [resetTarget, setResetTarget] = useState<UserDto | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [statusTarget, setStatusTarget] = useState<{ user: UserDto; nextStatus: UserStatus } | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PermanentDeleteTarget | null>(null);

  const usersQuery = useQuery({
    queryKey: ['admin', 'users', { roleFilter, statusFilter, search }],
    queryFn: async () => {
      const params = new URLSearchParams({ page: '1', pageSize: '50' });
      if (roleFilter !== 'ALL') params.set('role', roleFilter);
      if (statusFilter !== 'DEFAULT') params.set('status', statusFilter);
      if (search.trim()) params.set('q', search.trim());
      const { data, meta } = await apiRequest<UserDto[]>(`/admin/users?${params.toString()}`);
      return { items: data, total: Number(meta.total ?? data.length) };
    },
  });

  const createForm = useForm<CreateAccountFormValues>({
    resolver: zodResolver(createAccountSchema),
    defaultValues: {
      role: defaultRole ?? 'STUDENT',
      loginId: '',
      name: '',
      initialPassword: '',
      email: '',
      phone: '',
    },
  });

  const editForm = useForm<EditAccountFormValues>({
    resolver: zodResolver(editAccountSchema),
  });

  const openEditModal = (u: UserDto) => {
    setEditingUser(u);
    editForm.reset({
      loginId: u.loginId,
      name: u.name,
      email: u.email ?? '',
      phone: u.phone ?? '',
    });
  };

  const createMutation = useMutation({
    mutationFn: async (values: CreateAccountFormValues) => {
      return apiRequest<UserDto>('/admin/users', {
        method: 'POST',
        body: {
          role: values.role,
          loginId: values.loginId,
          name: values.name,
          initialPassword: values.initialPassword,
          email: values.email || null,
          phone: values.phone || null,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Created ${data.role} account "${data.loginId}". The user must change their password at first sign-in.`,
      });
      setShowCreate(false);
      createForm.reset({
        role: defaultRole ?? 'STUDENT',
        loginId: '',
        name: '',
        initialPassword: '',
        email: '',
        phone: '',
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not create account.',
      });
    },
  });

  const editMutation = useMutation({
    mutationFn: async ({ id, values }: { id: string; values: EditAccountFormValues }) => {
      return apiRequest<UserDto>(`/admin/users/${id}`, {
        method: 'PATCH',
        body: {
          loginId: values.loginId,
          name: values.name,
          email: values.email || null,
          phone: values.phone || null,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Updated account "${data.loginId}".` });
      setEditingUser(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update account.',
      });
    },
  });

  const resetPasswordMutation = useMutation({
    mutationFn: async ({ id, newPassword }: { id: string; newPassword: string }) => {
      return apiRequest<UserDto>(`/admin/users/${id}/reset-password`, {
        method: 'POST',
        body: { newPassword },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Password reset for "${data.loginId}". Active sessions were revoked and the user must change it at next sign-in.`,
      });
      setResetTarget(null);
      setResetPasswordValue('');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not reset password.',
      });
    },
  });

  const statusMutation = useMutation({
    mutationFn: async ({
      id,
      status,
      reason,
    }: {
      id: string;
      status: UserStatus;
      reason?: string;
    }) => {
      return apiRequest<UserDto>(`/admin/users/${id}/status`, {
        method: 'PATCH',
        body: { status, ...(reason ? { reason } : {}) },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Account "${data.loginId}" status is now ${data.status}.`,
      });
      setStatusTarget(null);
      setStatusReason('');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update status.',
      });
      setStatusTarget(null);
    },
  });

  const heading =
    defaultRole === 'STUDENT'
      ? 'Students'
      : defaultRole === 'TEACHER'
        ? 'Teachers'
        : 'User accounts';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-brown">{heading}</h1>
          <p className="mt-0.5 text-sm text-brand-muted">
            Admin creates all Student, Teacher and Admin login accounts. Archived accounts are hidden by default.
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
          {showCreate ? 'Close form' : 'Create account'}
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
          aria-label="Create account"
          className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm"
        >
          <h2 className="text-lg font-bold text-brand-brown">Create new account</h2>
          <p className="mt-1 text-xs text-brand-muted">
            Set the unique login ID and initial temporary password. The user will be required to change it at first login.
          </p>
          <form
            onSubmit={createForm.handleSubmit((v) => createMutation.mutate(v))}
            noValidate
            className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
          >
            <div>
              <label htmlFor="create-role" className="block text-xs font-semibold text-brand-text">
                Role
              </label>
              <select
                id="create-role"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('role')}
              >
                <option value="STUDENT">STUDENT</option>
                <option value="TEACHER">TEACHER</option>
                <option value="MANAGER">MANAGER</option>
                <option value="ADMIN">ADMIN</option>
              </select>
            </div>

            <div>
              <label htmlFor="create-loginId" className="block text-xs font-semibold text-brand-text">
                Login ID (unique across institute)
              </label>
              <input
                id="create-loginId"
                type="text"
                placeholder="e.g. STU-0001 or TCH-001"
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
              <label htmlFor="create-name" className="block text-xs font-semibold text-brand-text">
                Full name
              </label>
              <input
                id="create-name"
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
              <label htmlFor="create-password" className="block text-xs font-semibold text-brand-text">
                Initial temporary password
              </label>
              <input
                id="create-password"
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
              <label htmlFor="create-email" className="block text-xs font-semibold text-brand-text">
                Email (optional, not used for login)
              </label>
              <input
                id="create-email"
                type="email"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('email')}
              />
              {createForm.formState.errors.email ? (
                <p role="alert" className="mt-1 text-xs text-brand-error">
                  {createForm.formState.errors.email.message}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="create-phone" className="block text-xs font-semibold text-brand-text">
                Phone (optional, not used for login)
              </label>
              <input
                id="create-phone"
                type="text"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...createForm.register('phone')}
              />
              {createForm.formState.errors.phone ? (
                <p role="alert" className="mt-1 text-xs text-brand-error">
                  {createForm.formState.errors.phone.message}
                </p>
              ) : null}
            </div>

            <div className="sm:col-span-2 flex gap-3 pt-2">
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface hover:bg-brand-brown-hover disabled:opacity-60"
              >
                {createMutation.isPending ? 'Creating…' : 'Create account'}
              </button>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text hover:bg-brand-beige"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex-1 min-w-[200px]">
            <label htmlFor="search-users" className="sr-only">
              Search by ID or name
            </label>
            <input
              id="search-users"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by ID or name…"
              className="w-full rounded-xl border border-brand-border bg-white px-3.5 py-2 text-sm text-brand-text"
            />
          </div>

          <div>
            <label htmlFor="filter-role" className="sr-only">
              Filter by role
            </label>
            <select
              id="filter-role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as Role | 'ALL')}
              className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
            >
              <option value="ALL">All roles</option>
              <option value="STUDENT">Students</option>
              <option value="TEACHER">Teachers</option>
              <option value="ADMIN">Admins</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-status" className="sr-only">
              Filter by status
            </label>
            <select
              id="filter-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as UserStatus | 'DEFAULT')}
              className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
            >
              <option value="DEFAULT">Active & Inactive (default)</option>
              <option value="ACTIVE">ACTIVE only</option>
              <option value="INACTIVE">INACTIVE only</option>
              <option value="ARCHIVED">ARCHIVED only</option>
            </select>
          </div>
        </div>

        {usersQuery.isLoading ? (
          <p className="mt-6 text-sm text-brand-muted">Loading accounts…</p>
        ) : usersQuery.isError ? (
          <p role="alert" className="mt-6 text-sm text-brand-error">
            Could not load accounts.
          </p>
        ) : !usersQuery.data || usersQuery.data.items.length === 0 ? (
          <div className="mt-6 rounded-xl bg-brand-blue-pale/60 px-4 py-6 text-center text-sm text-brand-muted">
            No matching accounts found.
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-brand-border text-xs uppercase tracking-wider text-brand-muted">
                  <th className="py-2.5 pr-4">ID</th>
                  <th className="py-2.5 pr-4">Name</th>
                  <th className="py-2.5 pr-4">Role</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">Security</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {usersQuery.data.items.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  return (
                    <tr key={u.id}>
                      <td className="py-3 pr-4 font-semibold text-brand-text">{u.loginId}</td>
                      <td className="py-3 pr-4 text-brand-text">
                        <div>{u.name}</div>
                        {u.email || u.phone ? (
                          <div className="text-xs text-brand-muted">
                            {[u.email, u.phone].filter(Boolean).join(' • ')}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 pr-4">
                        <span className="rounded-full bg-brand-blue-pale px-2.5 py-0.5 text-xs font-semibold text-brand-text">
                          {u.role}
                        </span>
                      </td>
                      <td className="py-3 pr-4">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            u.status === 'ACTIVE'
                              ? 'bg-brand-success/15 text-brand-success'
                              : u.status === 'INACTIVE'
                                ? 'bg-brand-warning/20 text-brand-warning'
                                : 'bg-brand-muted/20 text-brand-muted'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-xs text-brand-muted">
                        {u.mustChangePassword ? (
                          <span>Password change required</span>
                        ) : (
                          <span>Password set</span>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold text-brand-text hover:bg-brand-beige"
                          >
                            Edit
                          </button>
                          {!isSelf ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetTarget(u);
                                  setResetPasswordValue('');
                                }}
                                className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold text-brand-text hover:bg-brand-beige"
                              >
                                Reset password
                              </button>
                              {u.status !== 'ACTIVE' ? (
                                <button
                                  type="button"
                                  onClick={() => setStatusTarget({ user: u, nextStatus: 'ACTIVE' })}
                                  className="rounded-lg border border-brand-success/40 px-2.5 py-1 text-xs font-semibold text-brand-success hover:bg-brand-success/10"
                                >
                                  Activate
                                </button>
                              ) : null}
                              {u.status === 'ACTIVE' ? (
                                <button
                                  type="button"
                                  onClick={() => setStatusTarget({ user: u, nextStatus: 'INACTIVE' })}
                                  className="rounded-lg border border-brand-warning/40 px-2.5 py-1 text-xs font-semibold text-brand-warning hover:bg-brand-warning/10"
                                >
                                  Deactivate
                                </button>
                              ) : null}
                              {u.status !== 'ARCHIVED' ? (
                                <button
                                  type="button"
                                  onClick={() => setStatusTarget({ user: u, nextStatus: 'ARCHIVED' })}
                                  className="rounded-lg border border-brand-error/40 px-2.5 py-1 text-xs font-semibold text-brand-error hover:bg-brand-error/10"
                                >
                                  Archive
                                </button>
                              ) : null}
                              {u.role !== 'ADMIN' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      id: u.id,
                                      loginId: u.loginId,
                                      name: u.name,
                                      role: u.role,
                                      endpoint: `/admin/users/${u.id}`,
                                    })
                                  }
                                  className="rounded-lg border border-brand-error bg-brand-error/10 px-2.5 py-1 text-xs font-bold text-brand-error hover:bg-brand-error/20"
                                >
                                  Delete permanently
                                </button>
                              ) : null}
                            </>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Edit Modal */}
      {editingUser ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-user-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg">
            <h2 id="edit-user-title" className="text-lg font-bold text-brand-brown">
              Edit account ({editingUser.loginId})
            </h2>
            <form
              onSubmit={editForm.handleSubmit((values) =>
                editMutation.mutate({ id: editingUser.id, values }),
              )}
              noValidate
              className="mt-4 space-y-3"
            >
              <div>
                <label htmlFor="edit-loginId" className="block text-xs font-semibold text-brand-text">
                  Login ID
                </label>
                <input
                  id="edit-loginId"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('loginId')}
                />
              </div>
              <div>
                <label htmlFor="edit-name" className="block text-xs font-semibold text-brand-text">
                  Full name
                </label>
                <input
                  id="edit-name"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('name')}
                />
              </div>
              <div>
                <label htmlFor="edit-email" className="block text-xs font-semibold text-brand-text">
                  Email (optional)
                </label>
                <input
                  id="edit-email"
                  type="email"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('email')}
                />
              </div>
              <div>
                <label htmlFor="edit-phone" className="block text-xs font-semibold text-brand-text">
                  Phone (optional)
                </label>
                <input
                  id="edit-phone"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editForm.register('phone')}
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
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

      {/* Reset Password Confirmation Dialog */}
      {resetTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-password-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg">
            <h2 id="reset-password-title" className="text-lg font-bold text-brand-brown">
              Reset password for {resetTarget.loginId}
            </h2>
            <p className="mt-1 text-xs text-brand-muted">
              Setting a new password will immediately sign {resetTarget.name} out of all active devices and require them to choose a new password at next login.
            </p>
            <div className="mt-4">
              <label htmlFor="reset-new-password" className="block text-xs font-semibold text-brand-text">
                New temporary password
              </label>
              <input
                id="reset-new-password"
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
                {resetPasswordMutation.isPending ? 'Resetting…' : 'Confirm password reset'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Status Change Confirmation Dialog */}
      {statusTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="status-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg">
            <h2 id="status-dialog-title" className="text-lg font-bold text-brand-brown">
              Change status to {statusTarget.nextStatus}
            </h2>
            <p className="mt-1 text-xs text-brand-muted">
              Account: <strong>{statusTarget.user.loginId}</strong> ({statusTarget.user.name}).
              {statusTarget.nextStatus !== 'ACTIVE'
                ? ' This will immediately block sign-in and revoke active sessions.'
                : ' This will restore sign-in access.'}
            </p>
            <div className="mt-4">
              <label htmlFor="status-reason" className="block text-xs font-semibold text-brand-text">
                Reason (optional, saved in audit log)
              </label>
              <input
                id="status-reason"
                type="text"
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusTarget(null)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={statusMutation.isPending}
                onClick={() =>
                  statusMutation.mutate({
                    id: statusTarget.user.id,
                    status: statusTarget.nextStatus,
                    reason: statusReason.trim() || undefined,
                  })
                }
                className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface"
              >
                Confirm {statusTarget.nextStatus}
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
            void queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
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
