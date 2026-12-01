import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../lib/api/client';
import {
  ApiClientError,
  type FeedbackFormLinkDto,
  type SessionDto,
  type UserDto,
} from '../../lib/api/types';
import { useAuth } from '../../lib/auth/AuthContext';

export function ProfileSettingsPage() {
  const { user, setUser, logout } = useAuth();
  const queryClient = useQueryClient();

  const [phoneInput, setPhoneInput] = useState(user?.phone ?? '');
  const [phoneEditing, setPhoneEditing] = useState(false);
  const [phoneNotice, setPhoneNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const sessionsQuery = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: async () => {
      const { data } = await apiRequest<SessionDto[]>('/auth/sessions');
      return data;
    },
  });

  const feedbackFormsQuery = useQuery({
    queryKey: ['student', 'feedback-forms'],
    enabled: user?.role === 'STUDENT',
    queryFn: async () => {
      const { data } = await apiRequest<{ forms: FeedbackFormLinkDto[] }>(
        '/student/feedback-forms',
      );
      return data.forms;
    },
  });

  const phoneMutation = useMutation({
    mutationFn: async (nextPhone: string) => {
      return apiRequest<{ user: UserDto }>('/auth/profile', {
        method: 'PATCH',
        body: { phone: nextPhone.trim() || null },
      });
    },
    onSuccess: ({ data }) => {
      setUser(data.user);
      setPhoneEditing(false);
      setPhoneNotice({ kind: 'success', text: 'Your phone number has been updated.' });
    },
    onError: (err) => {
      setPhoneNotice({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update phone number.',
      });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      await apiRequest(`/auth/sessions/${sessionId}`, { method: 'DELETE' });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
    },
  });

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-brand-brown">
          {user?.role === 'ADMIN' ? 'Settings & security' : 'My profile'}
        </h1>
        <p className="mt-1 text-sm text-brand-muted">
          Manage your password, phone number and active sessions. Name, ID, subject and batch assignments are managed by the institute administrator.
        </p>
      </header>

      {phoneNotice ? (
        <div
          role={phoneNotice.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm ${
            phoneNotice.kind === 'error'
              ? 'border-brand-error/40 bg-brand-error/10 text-brand-error'
              : 'border-brand-success/40 bg-brand-success/10 text-brand-success'
          }`}
        >
          {phoneNotice.text}
        </div>
      ) : null}

      <section className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
        <h2 className="text-lg font-bold text-brand-brown">Account details</h2>
        <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="font-medium text-brand-muted">ID</dt>
            <dd className="mt-0.5 font-semibold text-brand-text">{user?.loginId}</dd>
          </div>
          <div>
            <dt className="font-medium text-brand-muted">Full name</dt>
            <dd className="mt-0.5 font-semibold text-brand-text">{user?.name}</dd>
          </div>
          <div>
            <dt className="font-medium text-brand-muted">Role</dt>
            <dd className="mt-0.5 font-semibold text-brand-text">{user?.role}</dd>
          </div>
          <div>
            <dt className="font-medium text-brand-muted">Email (optional)</dt>
            <dd className="mt-0.5 text-brand-text">{user?.email ?? '—'}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="font-medium text-brand-muted">Phone (editable)</dt>
            {phoneEditing ? (
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <label htmlFor="self-phone" className="sr-only">
                  Phone number
                </label>
                <input
                  id="self-phone"
                  type="text"
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder="e.g. +919876543210"
                  className="min-h-[44px] rounded-xl border border-brand-border bg-white px-3 py-1.5 text-sm text-brand-text"
                />
                <button
                  type="button"
                  disabled={phoneMutation.isPending}
                  onClick={() => phoneMutation.mutate(phoneInput)}
                  className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-3.5 py-2 text-xs font-semibold text-brand-surface hover:bg-brand-brown-hover"
                >
                  {phoneMutation.isPending ? 'Saving…' : 'Save phone'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPhoneEditing(false);
                    setPhoneInput(user?.phone ?? '');
                  }}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-3.5 py-2 text-xs font-semibold text-brand-text"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <dd className="mt-0.5 flex flex-wrap items-center gap-3 text-brand-text">
                <span>{user?.phone ?? '—'}</span>
                <button
                  type="button"
                  onClick={() => {
                    setPhoneNotice(null);
                    setPhoneInput(user?.phone ?? '');
                    setPhoneEditing(true);
                  }}
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-3.5 py-2 text-xs font-semibold text-brand-text hover:bg-brand-beige"
                >
                  Edit phone
                </button>
              </dd>
            )}
          </div>
        </dl>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/change-password"
            className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface hover:bg-brand-brown-hover"
          >
            Change password
          </Link>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text hover:bg-brand-beige"
          >
            Sign out of this device
          </button>
        </div>
      </section>

      <section className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
        <h2 className="text-lg font-bold text-brand-brown">Active sessions</h2>
        <p className="mt-1 text-xs text-brand-muted">
          Sessions expire 7 days after sign-in. Student and Teacher accounts allow one active session at a time.
        </p>

        {sessionsQuery.isLoading ? (
          <p className="mt-4 text-sm text-brand-muted">Loading sessions…</p>
        ) : sessionsQuery.isError ? (
          <p role="alert" className="mt-4 text-sm text-brand-error">
            Could not load active sessions.
          </p>
        ) : !sessionsQuery.data || sessionsQuery.data.length === 0 ? (
          <p className="mt-4 text-sm text-brand-muted">No active sessions found.</p>
        ) : (
          <ul className="mt-4 divide-y divide-brand-border">
            {sessionsQuery.data.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-semibold text-brand-text">
                    {s.current ? 'Current session' : 'Other device'}
                    {s.ip ? ` • ${s.ip}` : ''}
                  </p>
                  <p className="text-xs text-brand-muted">
                    Signed in {new Date(s.createdAt).toLocaleString()} • Expires{' '}
                    {new Date(s.expiresAt).toLocaleString()}
                  </p>
                </div>
                {!s.current ? (
                  <button
                    type="button"
                    disabled={revokeMutation.isPending}
                    onClick={() => revokeMutation.mutate(s.id)}
                    className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-error/40 px-3.5 py-2 text-xs font-semibold text-brand-error hover:bg-brand-error/10"
                  >
                    Revoke
                  </button>
                ) : (
                  <span className="rounded-full bg-brand-blue-pale px-2.5 py-0.5 text-xs font-semibold text-brand-text">
                    This device
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {user?.role === 'STUDENT' && (feedbackFormsQuery.data ?? []).length > 0 ? (
        <section
          aria-label="Student feedback forms"
          className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm space-y-3"
        >
          <div>
            <h2 className="text-lg font-bold text-brand-brown">Feedback Forms</h2>
            <p className="text-xs text-brand-muted">
              Active feedback forms from the institute administrator. Opens in Google Forms.
            </p>
          </div>
          <ul className="space-y-2 text-xs">
            {(feedbackFormsQuery.data ?? []).map((f) => (
              <li
                key={f.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-border bg-brand-beige/40 px-3.5 py-2.5"
              >
                <div>
                  <span className="font-bold text-brand-text">{f.title}</span>
                  {f.description ? (
                    <p className="mt-0.5 text-brand-muted">{f.description}</p>
                  ) : null}
                </div>
                <a
                  href={f.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-3.5 py-2 font-bold text-brand-surface hover:bg-brand-brown-hover"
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
