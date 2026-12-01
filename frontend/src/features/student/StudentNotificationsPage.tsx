import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../lib/api/client';
import type { NotificationDto } from '../../lib/api/types';

export function StudentNotificationsPage() {
  const queryClient = useQueryClient();

  const notificationsQuery = useQuery({
    queryKey: ['student', 'notifications'],
    queryFn: async () => {
      const { data } = await apiRequest<{
        unreadCount: number;
        notifications: NotificationDto[];
      }>('/student/notifications');
      return data;
    },
    refetchInterval: 45_000,
  });

  const markOneReadMutation = useMutation({
    mutationFn: async (id: string) => {
      const { data } = await apiRequest<{
        notification: NotificationDto;
        unreadCount: number;
      }>(`/student/notifications/${id}/read`, {
        method: 'PATCH',
      });
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['student', 'notifications'] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: async () => {
      const { data } = await apiRequest<{
        markedReadCount: number;
        unreadCount: number;
      }>('/student/notifications/read-all', {
        method: 'POST',
      });
      return data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['student', 'notifications'] });
    },
  });

  const unreadCount = notificationsQuery.data?.unreadCount ?? 0;
  const notifications = notificationsQuery.data?.notifications ?? [];

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-brand-brown">Notifications</h1>
          <p className="text-xs text-brand-muted">
            In-app updates for your upcoming live classes, tests, published results and fee reminders.
          </p>
        </div>

        {unreadCount > 0 ? (
          <button
            type="button"
            disabled={markAllReadMutation.isPending}
            onClick={() => markAllReadMutation.mutate()}
            className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-brand-surface transition hover:bg-brand-brown-hover disabled:opacity-60"
          >
            {markAllReadMutation.isPending ? 'Marking…' : `Mark all read (${unreadCount})`}
          </button>
        ) : null}
      </header>

      <section className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
        {notificationsQuery.isLoading ? (
          <p className="text-sm text-brand-muted">Loading notifications…</p>
        ) : notifications.length === 0 ? (
          <p className="text-sm text-brand-muted">You have no notifications yet.</p>
        ) : (
          <ul className="divide-y divide-brand-border">
            {notifications.map((n) => {
              const isUnread = !n.readAt;
              return (
                <li
                  key={n.id}
                  className={`py-3.5 px-3 rounded-xl transition ${
                    isUnread ? 'bg-brand-blue-pale/50' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        {isUnread ? (
                          <span
                            aria-label="Unread"
                            className="inline-block h-2 w-2 rounded-full bg-brand-brown"
                          />
                        ) : null}
                        <span className="text-sm font-bold text-brand-brown">{n.title}</span>
                        <span className="rounded-full border border-brand-border bg-white px-2 py-0.5 text-[10px] font-semibold text-brand-muted">
                          {n.kind}
                        </span>
                      </div>
                      <p className="text-xs text-brand-text">{n.body}</p>
                      <div className="flex items-center gap-3 pt-1 text-[11px] text-brand-muted">
                        <span>{new Date(n.createdAt).toLocaleString()}</span>
                        <Link
                          to={n.link}
                          className="inline-flex min-h-[44px] items-center font-bold text-brand-brown underline hover:text-brand-brown-hover"
                        >
                          Open →
                        </Link>
                      </div>
                    </div>

                    {isUnread ? (
                      <button
                        type="button"
                        disabled={markOneReadMutation.isPending}
                        onClick={() => markOneReadMutation.mutate(n.id)}
                        className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-3.5 py-2 text-xs font-semibold text-brand-brown transition hover:bg-brand-beige"
                      >
                        Mark read
                      </button>
                    ) : (
                      <span className="text-[11px] text-brand-muted">Read</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
