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

describe('Phase 6 Frontend — Manager Fees-Only Portal, Non-Fee Denial & Student Printable Receipt', () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Manager is denied on non-fee /admin route (403) and sees only Fees & Receipts in Manager portal without Admin-only controls', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            accessToken: 'mgr-token',
            accessTokenExpiresIn: 900,
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            user: {
              id: '00000000-0000-0000-0000-000000000099',
              role: 'MANAGER',
              status: 'ACTIVE',
              loginId: 'MGR-01',
              name: 'Rajesh Gupta',
              email: null,
              phone: '9876543210',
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
      if (url.endsWith('/api/v1/fees/lists')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: { todayIst: '2026-05-01', dueInNext7Days: [], overdue: [] },
          meta: {},
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
    });

    const { unmount } = renderWithRouter('/admin');
    expect(await screen.findByRole('heading', { name: /access denied \(403\)/i })).toBeInTheDocument();
    unmount();

    renderWithRouter('/manager');
    expect(
      await screen.findByRole('heading', { name: /fees, manual payments & receipts/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Course Fee Plans \(Admin Only\)/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create Student Fee Account/i })).not.toBeInTheDocument();
  });

  it('2. Student views own fee account, in-app due warning, and opens printable Chemistry Point Jhansi receipt', async () => {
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
      if (url.endsWith('/api/v1/student/fees')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            todayIst: '2026-05-05',
            summary: {
              totalFeePaise: 1_200_000,
              totalPaidPaise: 400_000,
              totalOutstandingPaise: 800_000,
            },
            activeWarnings: [
              {
                instalmentId: 'inst-2',
                courseTitle: 'Class 12 Physical Chemistry',
                instalmentNumber: 2,
                dueDate: '2026-05-10',
                unpaidPaise: 400_000,
                kind: 'UPCOMING_WITHIN_5_DAYS',
                message: 'Upcoming fee instalment #2 (₹4000) for Class 12 Physical Chemistry is due on 2026-05-10.',
              },
            ],
            reminders: [],
            accounts: [
              {
                id: 'fa-1',
                student: { id: 's1', loginId: 'STU-0001', name: 'Ananya Singh', phone: null, batches: [] },
                course: { id: 'c1', title: 'Class 12 Physical Chemistry' },
                startMonth: '2026-04',
                totalFeePaise: 1_200_000,
                paidPaise: 400_000,
                outstandingPaise: 800_000,
                instalmentCount: 3,
                dueDayOfMonth: 10,
                nextDueDate: '2026-05-10',
                instalments: [
                  {
                    id: 'inst-1',
                    instalmentNumber: 1,
                    dueDate: '2026-04-10',
                    amountPaise: 400_000,
                    paidPaise: 400_000,
                    unpaidPaise: 0,
                    status: 'PAID',
                  },
                ],
                ledgerEntries: [],
                receipts: [
                  {
                    id: 'rec-1',
                    receiptNumber: 'CP/2026-27/0001',
                    financialYear: '2026-27',
                    paymentEntryId: 'pay-1',
                    status: 'ISSUED',
                    reversedAt: null,
                    reversalReason: null,
                    amountPaise: 400_000,
                    method: 'UPI',
                    paymentDate: '2026-04-10',
                    reference: 'UPI-123',
                    balanceAfterPaise: 800_000,
                    receivedByName: 'Rajesh Gupta',
                    receivedByLoginId: 'MGR-01',
                    receivedByRole: 'MANAGER',
                    createdAt: new Date().toISOString(),
                  },
                ],
                createdAt: new Date().toISOString(),
              },
            ],
          },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/fees/receipts/rec-1')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            id: 'rec-1',
            receiptNumber: 'CP/2026-27/0001',
            financialYear: '2026-27',
            sequenceNumber: 1,
            feeAccountId: 'fa-1',
            paymentEntryId: 'pay-1',
            status: 'ISSUED',
            reversedAt: null,
            reversalReason: null,
            studentName: 'Ananya Singh',
            studentLoginId: 'STU-0001',
            courseTitle: 'Class 12 Physical Chemistry',
            amountPaise: 400_000,
            method: 'UPI',
            paymentDate: '2026-04-10',
            reference: 'UPI-123',
            balanceAfterPaise: 800_000,
            receivedByName: 'Rajesh Gupta',
            receivedByLoginId: 'MGR-01',
            receivedByRole: 'MANAGER',
            createdAt: new Date().toISOString(),
            institute: {
              instituteName: 'Chemistry Point',
              address: 'Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi',
              phone1: '9336366995',
              phone2: '8924078524',
              gstNumber: null,
            },
          },
          meta: {},
        });
      }
      if (url.includes('/api/v1/student/batches') || url.includes('/api/v1/student/courses') || url.includes('/api/v1/student/schedule')) {
        return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
      }
      return jsonResponse(404, { success: false, message: 'Not mocked', code: 'NOT_FOUND', details: [] });
    });

    // Check 4: Student Home screen (/student) also shows the fee warning banner with a link to /student/fees
    const { unmount: unmountHome } = renderWithRouter('/student');
    expect(
      await screen.findByText(/Upcoming fee instalment #2 \(₹4000\) for Class 12 Physical Chemistry/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View Fees & Receipts/i })).toHaveAttribute(
      'href',
      '/student/fees',
    );
    unmountHome();

    renderWithRouter('/student/fees');

    expect(
      await screen.findByText(/Upcoming fee instalment #2 \(₹4000\) for Class 12 Physical Chemistry/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/CP\/2026-27\/0001/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /View \/ Print Receipt/i }));

    expect(
      await screen.findByRole('heading', { name: 'Chemistry Point' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/9336366995, 8924078524/)).toBeInTheDocument();
    expect(screen.queryByText(/GST Number:/i)).not.toBeInTheDocument();
  });
});
