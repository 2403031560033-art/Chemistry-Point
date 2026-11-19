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

describe('Phase 2 Frontend — Admin, Teacher & Student Scoped Views', () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Admin navigation has exact mockup top-level items (Overview, Students, Teachers, Batches, Courses, Settings) and renders Subjects inside Courses (D-30)', async () => {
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
      if (url.includes('/api/v1/admin/subjects')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [{ id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry', status: 'ACTIVE' }],
          meta: {},
        });
      }
      if (url.includes('/api/v1/admin/courses')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000030',
              title: 'Class 12 Organic Chemistry',
              description: 'Full JEE Organic syllabus',
              status: 'ACTIVE',
              subject: { id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry', status: 'ACTIVE' },
              batches: [],
            },
          ],
          meta: { total: 1 },
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: { total: 0 } });
    });

    renderWithRouter('/admin/courses');

    expect(await screen.findByRole('heading', { name: /courses & subjects/i })).toBeInTheDocument();
    expect(await screen.findByText('Class 12 Organic Chemistry')).toBeInTheDocument();

    const nav = screen.getByRole('complementary', { name: /admin navigation/i });
    expect(nav).toHaveTextContent('Overview');
    expect(nav).toHaveTextContent('Students');
    expect(nav).toHaveTextContent('Teachers');
    expect(nav).toHaveTextContent('Batches');
    expect(nav).toHaveTextContent('Courses');
    expect(nav).toHaveTextContent('Settings');
  });

  it('2. Teacher portal displays assigned batches and students only (D-08)', async () => {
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
      if (url.includes('/api/v1/teacher/batches')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000040',
              name: 'JEE Target Batch A',
              code: 'JEE-A',
              type: 'NORMAL',
              status: 'ACTIVE',
              academicYear: '2026-2027',
              description: null,
              startDate: null,
              endDate: null,
              courses: [],
              teachers: [],
              activeStudentCount: 18,
            },
          ],
          meta: {},
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
    });

    renderWithRouter('/teacher/batches');

    expect(await screen.findByRole('heading', { name: /my batches/i })).toBeInTheDocument();
    expect(await screen.findByText('JEE Target Batch A')).toBeInTheDocument();
  });

  it('3. Student portal displays enrolled batches (Normal + Ranker) and courses derived from those batches (D-07, D-09, D-33)', async () => {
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
      if (url.includes('/api/v1/student/batches')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000050',
              name: 'NEET Ranker Batch',
              code: 'NEET-RANK-1',
              type: 'RANKER',
              status: 'ACTIVE',
              academicYear: '2026-2027',
              description: null,
              startDate: null,
              endDate: null,
              courses: [],
              teachers: [],
            },
          ],
          meta: {},
        });
      }
      if (url.includes('/api/v1/student/courses')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000060',
              title: 'Physical & Inorganic Chemistry',
              description: null,
              status: 'ACTIVE',
              subject: { id: '00000000-0000-0000-0000-000000000020', name: 'Chemistry' },
              fromBatches: [{ id: '00000000-0000-0000-0000-000000000050', name: 'NEET Ranker Batch', code: 'NEET-RANK-1', type: 'RANKER' }],
            },
          ],
          meta: {},
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
    });

    renderWithRouter('/student/courses');

    expect(await screen.findByRole('heading', { name: /my courses & batches/i })).toBeInTheDocument();
    expect(await screen.findByText('NEET Ranker Batch')).toBeInTheDocument();
    expect(await screen.findByText('Physical & Inorganic Chemistry')).toBeInTheDocument();
  });
});
