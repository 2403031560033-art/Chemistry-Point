import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import { ApiClientError, type FeedbackFormLinkDto } from '../../lib/api/types';

export function AdminFeedbackFormsPage() {
  const queryClient = useQueryClient();

  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');

  // Edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editDescription, setEditDescription] = useState('');

  const formsQuery = useQuery({
    queryKey: ['admin', 'feedback-forms'],
    queryFn: async () => {
      const { data } = await apiRequest<{ forms: FeedbackFormLinkDto[] }>('/admin/feedback-forms');
      return data.forms;
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const { data } = await apiRequest<{ form: FeedbackFormLinkDto }>('/admin/feedback-forms', {
        method: 'POST',
        body: {
          title: title.trim(),
          url: url.trim(),
          description: description.trim() || null,
          isActive: true,
        },
      });
      return data.form;
    },
    onSuccess: (created) => {
      setBanner({ kind: 'success', text: `Feedback form "${created.title}" added.` });
      setTitle('');
      setUrl('');
      setDescription('');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'feedback-forms'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not add feedback form.',
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (payload: {
      id: string;
      title?: string;
      url?: string;
      description?: string | null;
      isActive?: boolean;
    }) => {
      const { id, ...body } = payload;
      const { data } = await apiRequest<{ form: FeedbackFormLinkDto }>(
        `/admin/feedback-forms/${id}`,
        {
          method: 'PATCH',
          body,
        },
      );
      return data.form;
    },
    onSuccess: (updated) => {
      setBanner({
        kind: 'success',
        text: `Feedback form "${updated.title}" updated (${updated.isActive ? 'ACTIVE' : 'INACTIVE'}).`,
      });
      setEditingId(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'feedback-forms'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update feedback form.',
      });
    },
  });

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-brand-brown">Feedback Forms</h1>
        <p className="mt-0.5 text-sm text-brand-muted">
          Manage Google Forms feedback links shown to all active students. Only https://forms.gle/... and https://docs.google.com/forms/... links are accepted. Responses are viewed directly in Google Forms.
        </p>
      </header>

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

      {/* Add Feedback Form */}
      <section
        aria-label="Add feedback form link"
        className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm space-y-4"
      >
        <h2 className="text-lg font-bold text-brand-brown">Add feedback form link</h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        >
          <div>
            <label htmlFor="fb-title" className="block text-xs font-semibold text-brand-text">
              Form title
            </label>
            <input
              id="fb-title"
              type="text"
              required
              maxLength={160}
              placeholder="e.g. Monthly Chemistry Teaching Feedback"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
            />
          </div>
          <div>
            <label htmlFor="fb-url" className="block text-xs font-semibold text-brand-text">
              Google Form URL (https://forms.gle/... or https://docs.google.com/forms/...)
            </label>
            <input
              id="fb-url"
              type="url"
              required
              maxLength={500}
              placeholder="https://forms.gle/..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="fb-desc" className="block text-xs font-semibold text-brand-text">
              Description (optional)
            </label>
            <input
              id="fb-desc"
              type="text"
              maxLength={500}
              placeholder="Optional instructions for students"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={!title.trim() || !url.trim() || createMutation.isPending}
              className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface hover:bg-brand-brown-hover disabled:opacity-60"
            >
              {createMutation.isPending ? 'Adding…' : 'Add feedback form'}
            </button>
          </div>
        </form>
      </section>

      {/* Existing Feedback Forms */}
      <section
        aria-label="Feedback form links list"
        className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm"
      >
        <h2 className="text-lg font-bold text-brand-brown">Configured feedback forms</h2>

        {formsQuery.isLoading ? (
          <p className="mt-4 text-sm text-brand-muted">Loading feedback forms…</p>
        ) : (formsQuery.data ?? []).length === 0 ? (
          <p className="mt-4 text-sm text-brand-muted">No feedback form links added yet.</p>
        ) : (
          <ul className="mt-4 divide-y divide-brand-border">
            {(formsQuery.data ?? []).map((f) => (
              <li key={f.id} className="py-4 space-y-2 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-brand-text">{f.title}</span>{' '}
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        f.isActive
                          ? 'bg-brand-success/15 text-brand-success'
                          : 'bg-brand-muted/20 text-brand-muted'
                      }`}
                    >
                      {f.isActive ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                    <div className="mt-0.5 text-xs text-brand-brown break-all">
                      <a
                        href={f.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline"
                      >
                        {f.url}
                      </a>
                    </div>
                    {f.description ? (
                      <p className="mt-1 text-xs text-brand-muted">{f.description}</p>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(f.id);
                        setEditTitle(f.title);
                        setEditUrl(f.url);
                        setEditDescription(f.description ?? '');
                      }}
                      className="rounded-lg border border-brand-border bg-white px-3 py-1 text-xs font-semibold text-brand-text"
                    >
                      Edit
                    </button>
                    {f.isActive ? (
                      <button
                        type="button"
                        disabled={updateMutation.isPending}
                        onClick={() => updateMutation.mutate({ id: f.id, isActive: false })}
                        className="rounded-lg border border-brand-error/40 bg-white px-3 py-1 text-xs font-semibold text-brand-error"
                      >
                        Deactivate
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={updateMutation.isPending}
                        onClick={() => updateMutation.mutate({ id: f.id, isActive: true })}
                        className="rounded-lg border border-brand-success/40 bg-white px-3 py-1 text-xs font-semibold text-brand-success"
                      >
                        Activate
                      </button>
                    )}
                  </div>
                </div>

                {editingId === f.id ? (
                  <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-brand-border bg-brand-beige/40 p-3 sm:grid-cols-3">
                    <input
                      type="text"
                      aria-label="Edit form title"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="rounded-lg border border-brand-border bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="url"
                      aria-label="Edit form URL"
                      value={editUrl}
                      onChange={(e) => setEditUrl(e.target.value)}
                      className="rounded-lg border border-brand-border bg-white px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      aria-label="Edit form description"
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      placeholder="Description (optional)"
                      className="rounded-lg border border-brand-border bg-white px-2.5 py-1.5 text-xs"
                    />
                    <div className="sm:col-span-3 flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          updateMutation.mutate({
                            id: f.id,
                            title: editTitle.trim(),
                            url: editUrl.trim(),
                            description: editDescription.trim() || null,
                          })
                        }
                        className="rounded-lg bg-brand-brown px-3 py-1 text-xs font-semibold text-brand-surface"
                      >
                        Save changes
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-lg border border-brand-border bg-white px-3 py-1 text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
