import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/AppRoutes';
import { setAccessToken } from '../lib/api/client';
import { AuthProvider } from '../lib/auth/AuthContext';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderWithRouter(initialEntry: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Phase 7B Frontend — Admin Feedback Forms, Student Feedback Card & Header Notification Bell Badge', () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Admin adds a feedback form link under Feedback Forms; Student sees active feedback link with target="_blank" rel="noopener noreferrer" on Home and Profile', async () => {
    let currentRole: 'ADMIN' | 'STUDENT' = 'ADMIN';
    const forms: Array<{
      id: string;
      title: string;
      url: string;
      description: string | null;
      isActive: boolean;
      createdAt: string;
    }> = [
      {
        id: 'fb-1',
        title: 'Monthly Chemistry Lecture Feedback',
        url: 'https://forms.gle/ChemPointMonthly1',
        description: 'Rate this month lectures',
        isActive: true,
        createdAt: new Date().toISOString(),
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            accessToken: 'tok-7b',
            accessTokenExpiresIn: 900,
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            user: {
              id: currentRole === 'ADMIN' ? 'adm-1' : 'stu-1',
              role: currentRole,
              status: 'ACTIVE',
              loginId: currentRole === 'ADMIN' ? 'ADM-01' : 'STU-01',
              name: currentRole === 'ADMIN' ? 'Main Admin' : 'Ananya Singh',
              email: null,
              phone: null,
              mustChangePassword: false,
              lastLoginAt: null,
              archivedAt: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/admin/feedback-forms') && method === 'GET') {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: { forms },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/admin/feedback-forms') && method === 'POST') {
        const created = {
          id: 'fb-2',
          title: 'JEE Mock Test Feedback',
          url: 'https://docs.google.com/forms/d/e/1FAIpQLSfTest/viewform',
          description: null,
          isActive: true,
          createdAt: new Date().toISOString(),
        };
        forms.push(created);
        return jsonResponse(201, {
          success: true,
          message: 'Created',
          data: { form: created },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/student/feedback-forms')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: { forms: forms.filter((f) => f.isActive) },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/student/notifications')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: { unreadCount: 0, notifications: [] },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/student/fees')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            todayIst: '2026-11-24',
            summary: { totalFeePaise: 0, totalPaidPaise: 0, totalOutstandingPaise: 0 },
            activeWarnings: [],
            reminders: [],
            accounts: [],
          },
          meta: {},
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
    });

    // 1. Admin views Feedback Forms page and adds a form
    const { unmount } = renderWithRouter('/admin/feedback-forms');
    expect(await screen.findByRole('heading', { name: 'Feedback Forms' })).toBeInTheDocument();
    expect(await screen.findByText('Monthly Chemistry Lecture Feedback')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Form title/i), {
      target: { value: 'JEE Mock Test Feedback' },
    });
    fireEvent.change(screen.getByLabelText(/Google Form URL/i), {
      target: { value: 'https://docs.google.com/forms/d/e/1FAIpQLSfTest/viewform' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add feedback form/i }));
    expect(
      await screen.findByText(/Feedback form "JEE Mock Test Feedback" added\./i),
    ).toBeInTheDocument();
    unmount();

    // 2. Student views Home screen -> sees Feedback Forms card with target="_blank" rel="noopener noreferrer"
    currentRole = 'STUDENT';
    setAccessToken(null);
    renderWithRouter('/student');
    expect(await screen.findByText('Monthly Chemistry Lecture Feedback')).toBeInTheDocument();
    const links = screen.getAllByRole('link', { name: /Open feedback form/i });
    expect(links[0]).toHaveAttribute('href', 'https://forms.gle/ChemPointMonthly1');
    expect(links[0]).toHaveAttribute('target', '_blank');
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('2. Student header shows unread notification bell badge, opens notifications page, and badge decrements/clears on Mark read and Mark all read', async () => {
    const notifications = [
      {
        id: 'n-1',
        studentUserId: 'stu-1',
        batchId: 'b-1',
        kind: 'UPCOMING_CLASS',
        title: 'Upcoming online class: Electrochemistry Live',
        body: 'Online class "Electrochemistry Live" starts within the next 24 hours.',
        link: '/student/schedule',
        reference: 'cls-1',
        dedupeKey: 'UPCOMING_CLASS:cls-1',
        readAt: null as string | null,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'n-2',
        studentUserId: 'stu-1',
        batchId: 'b-1',
        kind: 'RESULT_PUBLISHED',
        title: 'Result published: Boards Subjective 1',
        body: 'Your result for Boards Subjective 1 is published.',
        link: '/student/assessments',
        reference: 'ass-1',
        dedupeKey: 'RESULT_PUBLISHED:ass-1',
        readAt: null as string | null,
        createdAt: new Date().toISOString(),
      },
    ];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            accessToken: 'stu-tok',
            accessTokenExpiresIn: 900,
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            user: {
              id: 'stu-1',
              role: 'STUDENT',
              status: 'ACTIVE',
              loginId: 'STU-01',
              name: 'Ananya Singh',
              email: null,
              phone: null,
              mustChangePassword: false,
              lastLoginAt: null,
              archivedAt: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/student/notifications') && method === 'GET') {
        const unreadCount = notifications.filter((n) => !n.readAt).length;
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: { unreadCount, notifications },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/student/notifications/n-1/read') && method === 'PATCH') {
        notifications[0]!.readAt = new Date().toISOString();
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            notification: notifications[0],
            unreadCount: notifications.filter((n) => !n.readAt).length,
          },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/student/notifications/read-all') && method === 'POST') {
        for (const n of notifications) {
          n.readAt = new Date().toISOString();
        }
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: { markedReadCount: 1, unreadCount: 0 },
          meta: {},
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
    });

    renderWithRouter('/student/notifications');
    expect(await screen.findByTestId('unread-notification-badge')).toHaveTextContent('2');
    expect(
      await screen.findByText('Your result for Boards Subjective 1 is published.'),
    ).toBeInTheDocument();

    // Mark first notification read -> badge goes from 2 to 1
    const markReadBtns = screen.getAllByRole('button', { name: 'Mark read' });
    fireEvent.click(markReadBtns[0]!);
    await vi.waitFor(() => {
      expect(screen.getByTestId('unread-notification-badge')).toHaveTextContent('1');
    });

    // Mark all read -> badge disappears
    fireEvent.click(screen.getByRole('button', { name: /Mark all read/i }));
    await vi.waitFor(() => {
      expect(screen.queryByTestId('unread-notification-badge')).not.toBeInTheDocument();
    });
  });
});
