import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/AppRoutes';
import { apiRequest, setAccessToken } from '../lib/api/client';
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

describe('Phase 1 Frontend — Sign-in, Route Guards, Forced Password Change & API Client', () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('27a. Unauthenticated visitor to /admin is redirected to /sign-in', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(401, {
        success: false,
        code: 'UNAUTHENTICATED',
        message: 'Please sign in.',
        details: [],
      }),
    );

    renderWithRouter('/admin');

    expect(await screen.findByRole('heading', { name: /sign in to your portal/i })).toBeInTheDocument();
  });

  it('27b. Logged-in STUDENT visiting /admin is redirected to 403 Access denied', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(200, {
        success: true,
        message: 'OK',
        data: {
          accessToken: 'stu-access-token',
          accessTokenExpiresIn: 900,
          sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          user: {
            id: '00000000-0000-0000-0000-000000000001',
            role: 'STUDENT',
            status: 'ACTIVE',
            loginId: 'STU-0001',
            name: 'Aarav Sharma',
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
      }),
    );

    renderWithRouter('/admin');

    expect(await screen.findByRole('heading', { name: /access denied \(403\)/i })).toBeInTheDocument();
  });

  it('27c. User with mustChangePassword=true is redirected to /change-password', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(200, {
        success: true,
        message: 'OK',
        data: {
          accessToken: 'first-login-token',
          accessTokenExpiresIn: 900,
          sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          user: {
            id: '00000000-0000-0000-0000-000000000002',
            role: 'TEACHER',
            status: 'ACTIVE',
            loginId: 'TCH-001',
            name: 'Dr. Verma',
            email: null,
            phone: null,
            mustChangePassword: true,
            lastLoginAt: null,
            archivedAt: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        },
        meta: {},
      }),
    );

    renderWithRouter('/teacher');

    expect(await screen.findByRole('heading', { name: /set your personal password/i })).toBeInTheDocument();
  });

  it('28. Sign-in page uses an ID field, has no forgot-password link, validates empty inputs, and displays generic server error', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/auth/refresh')) {
        return jsonResponse(401, {
          success: false,
          code: 'UNAUTHENTICATED',
          message: 'Please sign in.',
          details: [],
        });
      }
      return jsonResponse(401, {
        success: false,
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid ID or password. Please check your credentials or contact the institute office.',
        details: [],
      });
    });

    const user = userEvent.setup();
    renderWithRouter('/sign-in');

    const idInput = await screen.findByLabelText(/id \(student id \/ teacher id \/ username\)/i);
    expect(idInput).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /forgot/i })).toBeNull();
    expect(screen.getByText(/contact the institute office/i)).toBeInTheDocument();

    // Empty submit shows field validation
    await user.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText(/enter your student id, teacher id or admin username/i)).toBeInTheDocument();

    // Submit invalid credentials -> generic error alert
    await user.type(idInput, 'STU-0099');
    await user.type(screen.getByLabelText(/^password$/i), 'WrongPass123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid id or password/i);
    expect(fetchMock).toHaveBeenCalled();
  });

  it('29. API client performs single-flight refresh on concurrent 401s and navigates to /signed-in-elsewhere on SESSION_REPLACED', async () => {
    let refreshCalls = 0;
    let meCalls = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization;

      if (url.endsWith('/api/v1/auth/refresh')) {
        refreshCalls++;
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            accessToken: 'fresh-token-123',
            accessTokenExpiresIn: 900,
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            user: {
              id: '00000000-0000-0000-0000-000000000003',
              role: 'STUDENT',
              status: 'ACTIVE',
              loginId: 'STU-0003',
              name: 'Student Three',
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

      meCalls++;
      if (authHeader !== 'Bearer fresh-token-123') {
        return jsonResponse(401, {
          success: false,
          code: 'TOKEN_EXPIRED',
          message: 'Expired',
          details: [],
        });
      }
      return jsonResponse(200, {
        success: true,
        message: 'OK',
        data: { ok: true },
        meta: {},
      });
    });

    setAccessToken('stale-token');
    const [r1, r2] = await Promise.all([
      apiRequest<{ ok: boolean }>('/auth/me'),
      apiRequest<{ ok: boolean }>('/auth/me'),
    ]);

    expect(r1.data.ok).toBe(true);
    expect(r2.data.ok).toBe(true);
    expect(refreshCalls).toBe(1);
    expect(meCalls).toBe(4);

    // Now simulate SESSION_REPLACED
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(401, {
        success: false,
        code: 'SESSION_REPLACED',
        message: 'You were signed out because your account was signed in on another device.',
        details: [],
      }),
    );

    renderWithRouter('/student');
    await waitFor(async () => {
      expect(await screen.findByRole('heading', { name: /signed in elsewhere/i })).toBeInTheDocument();
    });
  });
});
