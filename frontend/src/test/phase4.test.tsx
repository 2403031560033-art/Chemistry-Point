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

describe('Phase 4 Frontend — YouTube Live Player (youtube-nocookie.com, autoplay=0), Join Class & Recordings', () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Student sees Join class ONLY for LIVE class (not SCHEDULED or OFFLINE); clicking Join renders youtube-nocookie.com iframe with autoplay=0 and never exposes raw youtube.com/watch link (D-14, D-15)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            accessToken: 'stu-token',
            accessTokenExpiresIn: 900,
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            user: {
              id: '00000000-0000-0000-0000-000000000012',
              role: 'STUDENT',
              status: 'ACTIVE',
              loginId: 'STU-0001',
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
      if (url.includes('/api/v1/student/schedule')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000501',
              title: 'Electrochemistry Live Now',
              description: null,
              batchId: '00000000-0000-0000-0000-000000000040',
              courseId: '00000000-0000-0000-0000-000000000060',
              teacherUserId: '00000000-0000-0000-0000-000000000011',
              classType: 'LIVE',
              status: 'LIVE',
              isPublished: true,
              canJoin: true,
              embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=0&rel=0&modestbranding=1',
              scheduledStart: '2026-11-20T04:30:00.000Z',
              scheduledEnd: '2026-11-20T06:00:00.000Z',
              durationMinutes: 90,
              youtubeVideoId: null,
              youtubeUrl: null,
              conflictOverrideReason: null,
              batch: { id: '00000000-0000-0000-0000-000000000040', name: 'Batch A', code: 'BA', type: 'NORMAL', status: 'ACTIVE' },
              course: { id: '00000000-0000-0000-0000-000000000060', title: 'Physical Chemistry', status: 'ACTIVE', subject: { id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry' } },
              teacher: { id: '00000000-0000-0000-0000-000000000011', name: 'Dr. Verma', loginId: 'TCH-01', subject: null },
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            {
              id: '00000000-0000-0000-0000-000000000502',
              title: 'Offline Lab Class',
              description: null,
              batchId: '00000000-0000-0000-0000-000000000040',
              courseId: '00000000-0000-0000-0000-000000000060',
              teacherUserId: '00000000-0000-0000-0000-000000000011',
              classType: 'OFFLINE',
              status: 'SCHEDULED',
              isPublished: true,
              canJoin: false,
              embedUrl: null,
              scheduledStart: '2026-11-21T04:30:00.000Z',
              scheduledEnd: '2026-11-21T06:00:00.000Z',
              durationMinutes: 90,
              youtubeVideoId: null,
              youtubeUrl: null,
              conflictOverrideReason: null,
              batch: { id: '00000000-0000-0000-0000-000000000040', name: 'Batch A', code: 'BA', type: 'NORMAL', status: 'ACTIVE' },
              course: { id: '00000000-0000-0000-0000-000000000060', title: 'Physical Chemistry', status: 'ACTIVE', subject: { id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry' } },
              teacher: { id: '00000000-0000-0000-0000-000000000011', name: 'Dr. Verma', loginId: 'TCH-01', subject: null },
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/student/classes/00000000-0000-0000-0000-000000000501/join') && init?.method === 'POST') {
        return jsonResponse(200, {
          success: true,
          message: 'Joined live class.',
          data: {
            join: {
              id: '00000000-0000-0000-0000-000000000901',
              classId: '00000000-0000-0000-0000-000000000501',
              studentUserId: '00000000-0000-0000-0000-000000000012',
              joinedAt: new Date().toISOString(),
              alreadyJoined: false,
            },
            player: {
              classId: '00000000-0000-0000-0000-000000000501',
              title: 'Electrochemistry Live Now',
              classType: 'LIVE',
              status: 'LIVE',
              embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=0&rel=0&modestbranding=1',
            },
          },
          meta: {},
        });
      }
      if (url.includes('/api/v1/student/lectures')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000601',
              title: 'Electrochemistry Recording',
              description: null,
              batchId: '00000000-0000-0000-0000-000000000040',
              courseId: '00000000-0000-0000-0000-000000000060',
              classId: null,
              youtubeVideoId: 'M7lc1UVf-VE',
              youtubeUrl: null,
              embedUrl: 'https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?autoplay=0&rel=0&modestbranding=1',
              durationMinutes: 85,
              isPublished: true,
              publishedAt: new Date().toISOString(),
              batch: { id: '00000000-0000-0000-0000-000000000040', name: 'Batch A', code: 'BA', type: 'NORMAL', status: 'ACTIVE' },
              course: { id: '00000000-0000-0000-0000-000000000060', title: 'Physical Chemistry', status: 'ACTIVE', subject: { id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry' } },
              class: null,
              uploadedBy: { id: '00000000-0000-0000-0000-000000000011', name: 'Dr. Verma', loginId: 'TCH-01', role: 'TEACHER' },
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
          meta: {},
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
    });

    renderWithRouter('/student/schedule');

    // Only 1 "Join class" button (for the LIVE class, not the OFFLINE class)
    const joinBtns = await screen.findAllByRole('button', { name: /join class/i });
    expect(joinBtns).toHaveLength(1);
    expect(document.body.textContent).not.toContain('youtube.com/watch');

    // Click Join class -> renders youtube-nocookie.com iframe with autoplay=0
    fireEvent.click(joinBtns[0]!);
    const liveIframe = await screen.findByTitle(/live class player: electrochemistry live now/i);
    expect(liveIframe).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=0&rel=0&modestbranding=1',
    );

    // Click Watch recording -> renders youtube-nocookie.com iframe for recorded lecture
    const watchBtn = await screen.findByRole('button', { name: /watch recording/i });
    fireEvent.click(watchBtn);
    const recIframe = await screen.findByTitle(/recorded lecture player: electrochemistry recording/i);
    expect(recIframe).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?autoplay=0&rel=0&modestbranding=1',
    );
  });
});
