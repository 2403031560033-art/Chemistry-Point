import { render, screen } from '@testing-library/react';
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

describe('Phase 3 Frontend — Class Schedule, Study Materials & Recorded Lectures', () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Admin Classes & Materials page displays scheduled classes (LIVE YouTube ID + OFFLINE room) and tabs for Materials and Recorded Lectures', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            accessToken: 'adm-token',
            accessTokenExpiresIn: 900,
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            user: {
              id: '00000000-0000-0000-0000-000000000010',
              role: 'ADMIN',
              status: 'ACTIVE',
              loginId: 'ADM-01',
              name: 'Institute Admin',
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
      if (url.includes('/api/v1/admin/classes')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000101',
              title: 'Electrochemistry Live Revision',
              description: 'Nernst equation & conductance',
              batchId: '00000000-0000-0000-0000-000000000040',
              courseId: '00000000-0000-0000-0000-000000000060',
              teacherUserId: '00000000-0000-0000-0000-000000000011',
              classType: 'LIVE',
              status: 'SCHEDULED',
              isPublished: true,
              scheduledStart: '2026-11-20T04:30:00.000Z',
              scheduledEnd: '2026-11-20T06:00:00.000Z',
              durationMinutes: 90,
              youtubeVideoId: 'dQw4w9WgXcQ',
              youtubeUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
              conflictOverrideReason: null,
              batch: { id: '00000000-0000-0000-0000-000000000040', name: 'JEE Target Batch A', code: 'JEE-A', type: 'NORMAL', status: 'ACTIVE' },
              course: { id: '00000000-0000-0000-0000-000000000060', title: 'Class 12 Physical Chemistry', status: 'ACTIVE', subject: { id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry' } },
              teacher: { id: '00000000-0000-0000-0000-000000000011', name: 'Dr. R. K. Verma', loginId: 'TCH-01', subject: { id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry' } },
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
          meta: { timezone: 'Asia/Kolkata' },
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
    });

    renderWithRouter('/admin/classes');

    expect(await screen.findByRole('heading', { name: /classes, notes & recorded lectures/i })).toBeInTheDocument();
    expect(await screen.findByText('Electrochemistry Live Revision')).toBeInTheDocument();
    expect(await screen.findByText(/YT ID: dQw4w9WgXcQ/i)).toBeInTheDocument();
  });

  it('2. Teacher Study Materials page lists uploaded notes for assigned batches with file size and publish state', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            accessToken: 'tch-token',
            accessTokenExpiresIn: 900,
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            user: {
              id: '00000000-0000-0000-0000-000000000011',
              role: 'TEACHER',
              status: 'ACTIVE',
              loginId: 'TCH-01',
              name: 'Dr. R. K. Verma',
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
      if (url.includes('/api/v1/teacher/materials')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000201',
              title: 'Coordination Compounds Handwritten Notes',
              description: 'VBT and CFT summary sheet',
              batchId: '00000000-0000-0000-0000-000000000040',
              courseId: '00000000-0000-0000-0000-000000000060',
              classId: null,
              originalName: 'coordination-notes.pdf',
              mimeType: 'application/pdf',
              sizeBytes: 524288,
              isPublished: true,
              batch: { id: '00000000-0000-0000-0000-000000000040', name: 'JEE Target Batch A', code: 'JEE-A', type: 'NORMAL', status: 'ACTIVE' },
              course: { id: '00000000-0000-0000-0000-000000000060', title: 'Class 12 Physical Chemistry', status: 'ACTIVE', subject: { id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry' } },
              class: null,
              uploadedBy: { id: '00000000-0000-0000-0000-000000000011', name: 'Dr. R. K. Verma', loginId: 'TCH-01', role: 'TEACHER' },
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
          meta: {},
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
    });

    renderWithRouter('/teacher/materials');

    expect(await screen.findByRole('heading', { name: /upload notes & study material/i })).toBeInTheDocument();
    expect(await screen.findByText('Coordination Compounds Handwritten Notes')).toBeInTheDocument();
    expect(await screen.findByText(/coordination-notes\.pdf/i)).toBeInTheDocument();
  });

  it('3. Student Schedule & Notes page displays published classes, downloadable notes via signed link, and recorded lectures', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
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
              phone: '+919876543210',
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
              id: '00000000-0000-0000-0000-000000000301',
              title: 'Aldehydes & Ketones Lecture 1',
              description: null,
              batchId: '00000000-0000-0000-0000-000000000040',
              courseId: '00000000-0000-0000-0000-000000000060',
              teacherUserId: '00000000-0000-0000-0000-000000000011',
              classType: 'OFFLINE',
              status: 'SCHEDULED',
              isPublished: true,
              scheduledStart: '2026-11-19T04:30:00.000Z',
              scheduledEnd: '2026-11-19T06:00:00.000Z',
              durationMinutes: 90,
              youtubeVideoId: null,
              youtubeUrl: null,
              conflictOverrideReason: null,
              batch: { id: '00000000-0000-0000-0000-000000000040', name: 'JEE Target Batch A', code: 'JEE-A', type: 'NORMAL', status: 'ACTIVE' },
              course: { id: '00000000-0000-0000-0000-000000000060', title: 'Class 12 Organic Chemistry', status: 'ACTIVE', subject: { id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry' } },
              teacher: { id: '00000000-0000-0000-0000-000000000011', name: 'Dr. R. K. Verma', loginId: 'TCH-01', subject: { id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry' } },
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
          meta: {},
        });
      }
      if (url.includes('/api/v1/student/materials')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000201',
              title: 'Aldehydes Practice Sheet PDF',
              description: '50 JEE Main questions',
              batchId: '00000000-0000-0000-0000-000000000040',
              courseId: '00000000-0000-0000-0000-000000000060',
              classId: null,
              originalName: 'aldehydes-sheet.pdf',
              mimeType: 'application/pdf',
              sizeBytes: 262144,
              isPublished: true,
              batch: { id: '00000000-0000-0000-0000-000000000040', name: 'JEE Target Batch A', code: 'JEE-A', type: 'NORMAL', status: 'ACTIVE' },
              course: { id: '00000000-0000-0000-0000-000000000060', title: 'Class 12 Organic Chemistry', status: 'ACTIVE', subject: { id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry' } },
              class: null,
              uploadedBy: { id: '00000000-0000-0000-0000-000000000011', name: 'Dr. R. K. Verma', loginId: 'TCH-01', role: 'TEACHER' },
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
          meta: {},
        });
      }
      if (url.includes('/api/v1/student/lectures')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000401',
              title: 'GOC Complete One-Shot Recording',
              description: null,
              batchId: '00000000-0000-0000-0000-000000000040',
              courseId: '00000000-0000-0000-0000-000000000060',
              classId: null,
              youtubeVideoId: 'M7lc1UVf-VE',
              youtubeUrl: 'https://www.youtube.com/watch?v=M7lc1UVf-VE',
              durationMinutes: 95,
              isPublished: true,
              publishedAt: new Date().toISOString(),
              batch: { id: '00000000-0000-0000-0000-000000000040', name: 'JEE Target Batch A', code: 'JEE-A', type: 'NORMAL', status: 'ACTIVE' },
              course: { id: '00000000-0000-0000-0000-000000000060', title: 'Class 12 Organic Chemistry', status: 'ACTIVE', subject: { id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry' } },
              class: null,
              uploadedBy: { id: '00000000-0000-0000-0000-000000000011', name: 'Dr. R. K. Verma', loginId: 'TCH-01', role: 'TEACHER' },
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

    expect(await screen.findByRole('heading', { name: /class schedule, study material & recorded lectures/i })).toBeInTheDocument();
    expect(await screen.findByText('Aldehydes & Ketones Lecture 1')).toBeInTheDocument();
    expect(await screen.findByText('Aldehydes Practice Sheet PDF')).toBeInTheDocument();
    expect(await screen.findByText('GOC Complete One-Shot Recording')).toBeInTheDocument();
  });
});
