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

describe('Phase 5A Frontend — Batch Exam Track & Student Attendance View', () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Admin Batches page displays examTrack badge (JEE/BOARDS) and Exam Track filter', async () => {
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
      if (url.includes('/api/v1/admin/batches')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000040',
              name: 'JEE Target Batch A',
              code: 'JEE-A',
              type: 'NORMAL',
              examTrack: 'JEE',
              status: 'ACTIVE',
              academicYear: '2026-2027',
              description: null,
              startDate: null,
              endDate: null,
              courses: [],
              teachers: [],
              activeStudentCount: 12,
            },
          ],
          meta: { total: 1 },
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: { total: 0 } });
    });

    renderWithRouter('/admin/batches');

    expect(await screen.findByText('JEE Target Batch A')).toBeInTheDocument();
    expect(screen.getByLabelText(/filter batches by exam track/i)).toBeInTheDocument();
    expect(screen.getAllByText('JEE').length).toBeGreaterThanOrEqual(1);
  });

  it('2. Student Schedule & Notes page renders My Attendance with per-batch percentage and own records', async () => {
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
      if (url.includes('/api/v1/student/attendance')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            todayIst: '2026-11-20',
            batchSummaries: [
              {
                batchId: '00000000-0000-0000-0000-000000000040',
                batchName: 'JEE Target Batch A',
                batchCode: 'JEE-A',
                examTrack: 'JEE',
                totalClasses: 2,
                presentCount: 2,
                lateCount: 0,
                excusedCount: 0,
                absentCount: 0,
                attendancePercentage: 100,
              },
            ],
            records: [
              {
                id: '00000000-0000-0000-0000-000000000701',
                classId: '00000000-0000-0000-0000-000000000501',
                classTitle: 'Electrochemistry Live',
                classType: 'LIVE',
                scheduledStart: '2026-11-20T04:30:00.000Z',
                batch: { id: '00000000-0000-0000-0000-000000000040', name: 'JEE Target Batch A', code: 'JEE-A', examTrack: 'JEE' },
                course: { id: '00000000-0000-0000-0000-000000000060', title: 'Physical Chemistry' },
                status: 'PRESENT',
                note: null,
                markedAt: new Date().toISOString(),
              },
            ],
          },
          meta: {},
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
    });

    renderWithRouter('/student/schedule');

    expect(await screen.findByRole('heading', { name: /my attendance/i })).toBeInTheDocument();
    expect(await screen.findByText('100%')).toBeInTheDocument();
    expect(await screen.findByText('Electrochemistry Live')).toBeInTheDocument();
    expect(await screen.findByText('PRESENT')).toBeInTheDocument();
  });
});
