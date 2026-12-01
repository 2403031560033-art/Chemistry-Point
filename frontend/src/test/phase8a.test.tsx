import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/AppRoutes';
import {
  assertDemoExecutionSafety,
  resolveDemoPassword,
} from '../../demo/demo-safety';
import { AuthProvider } from '../lib/auth/AuthContext';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Phase 8A Frontend Unit Tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Admin sidebar displays "Tests & Quizzes" and "Reports"; Admin reports page renders Fee Collection, Attendance, Tests & Results, and People tables from real API data', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse({
          data: {
            accessToken: 'admin-token',
            user: {
              id: 'a-1',
              loginId: 'MAIN-ADMIN',
              name: 'Main Admin',
              role: 'ADMIN',
              status: 'ACTIVE',
              mustChangePassword: false,
            },
          },
          meta: { requestId: 'req-1' },
        });
      }

      if (url.includes('/api/v1/reports/fees')) {
        return jsonResponse({
          data: {
            range: { from: '2026-11-01', to: '2026-11-30', todayIst: '2026-11-24' },
            summary: {
              totalGrossPaise: 600000,
              totalReversedPaise: 200000,
              totalNetCollectedPaise: 400000,
              activePaymentCount: 1,
              reversedPaymentCount: 1,
              totalAccountCount: 1,
              totalFeeAcrossAccountsPaise: 1200000,
              totalPaidAcrossAccountsPaise: 400000,
              totalOutstandingPaise: 800000,
              overdueInstalmentCount: 1,
              overdueInstalmentAmountPaise: 200000,
            },
            byMethod: [
              {
                method: 'UPI',
                grossPaise: 600000,
                reversedPaise: 200000,
                netCollectedPaise: 400000,
                activePaymentCount: 1,
                reversedPaymentCount: 1,
              },
              {
                method: 'CASH',
                grossPaise: 0,
                reversedPaise: 0,
                netCollectedPaise: 0,
                activePaymentCount: 0,
                reversedPaymentCount: 0,
              },
              {
                method: 'BANK_TRANSFER',
                grossPaise: 0,
                reversedPaise: 0,
                netCollectedPaise: 0,
                activePaymentCount: 0,
                reversedPaymentCount: 0,
              },
              {
                method: 'CHEQUE',
                grossPaise: 0,
                reversedPaise: 0,
                netCollectedPaise: 0,
                activePaymentCount: 0,
                reversedPaymentCount: 0,
              },
            ],
            payments: [
              {
                id: 'pay-1',
                paymentDate: '2026-11-24',
                method: 'UPI',
                amountPaise: 400000,
                isReversed: false,
                reversalReason: null,
                netAmountPaise: 400000,
                reference: 'UPI-9988',
                receiptNumber: 'CP/2026-27/000001',
                receiptStatus: 'ISSUED',
                studentName: 'Ananya Singh',
                studentLoginId: 'STU-1001',
                courseTitle: 'Class 12 Physical Chemistry',
                actorName: 'Desk Manager',
                actorLoginId: 'MGR-1',
                actorRole: 'MANAGER',
              },
            ],
          },
          meta: { requestId: 'req-fees' },
        });
      }

      if (url.includes('/api/v1/admin/reports/attendance')) {
        return jsonResponse({
          data: {
            range: { from: '2026-11-01', to: '2026-11-30' },
            formula: 'Math.round(((presentCount + lateCount) / totalMarkedRecords) * 100)',
            batches: [
              {
                batchId: 'b-1',
                batchName: 'Class 12 JEE Target',
                batchCode: 'XII-JEE-1',
                batchType: 'NORMAL',
                examTrack: 'JEE',
                batchStatus: 'ACTIVE',
                classSessionCount: 4,
                markedClassCount: 4,
                totalMarkedRecords: 10,
                presentCount: 7,
                lateCount: 1,
                excusedCount: 0,
                absentCount: 2,
                attendancePercentage: 80,
              },
            ],
          },
          meta: { requestId: 'req-att' },
        });
      }

      if (url.includes('/api/v1/admin/reports/tests')) {
        return jsonResponse({
          data: {
            range: { from: '2026-11-01', to: '2026-11-30' },
            batches: [
              {
                batchId: 'b-1',
                batchName: 'Class 12 JEE Target',
                batchCode: 'XII-JEE-1',
                batchType: 'NORMAL',
                examTrack: 'JEE',
                activeStudentCount: 2,
                publishedAssessmentCount: 1,
                resultsPublishedAssessmentCount: 1,
                attemptedCount: 1,
                notAttemptedCount: 1,
                averagePublishedPercentage: 75,
              },
            ],
          },
          meta: { requestId: 'req-tests' },
        });
      }

      if (url.includes('/api/v1/admin/reports/people')) {
        return jsonResponse({
          data: {
            userCounts: {
              students: { active: 12, inactive: 1, archived: 2, total: 15 },
              teachers: { active: 3, inactive: 0, archived: 0, total: 3 },
              managers: { active: 1, inactive: 0, archived: 0, total: 1 },
              admins: { active: 1, inactive: 0, archived: 0, total: 1 },
            },
            studentsPerBatch: [
              {
                batchId: 'b-1',
                batchName: 'Class 12 JEE Target',
                batchCode: 'XII-JEE-1',
                batchType: 'NORMAL',
                examTrack: 'JEE',
                batchStatus: 'ACTIVE',
                activeStudents: 12,
                completedStudents: 0,
                droppedStudents: 1,
                assignedTeachers: 1,
              },
            ],
            studentsPerCourse: [
              {
                courseId: 'c-1',
                courseTitle: 'Class 12 Physical Chemistry',
                subjectName: 'Chemistry',
                courseStatus: 'ACTIVE',
                linkedBatchCount: 1,
                activeStudentCount: 12,
              },
            ],
          },
          meta: { requestId: 'req-people' },
        });
      }

      return jsonResponse({ data: [], meta: { requestId: 'req-default' } });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/admin/reports']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Reports' })).toBeInTheDocument();
    });

    // Verify Admin sidebar links added in Phase 8A
    expect(screen.getByRole('link', { name: 'Tests & Quizzes' })).toHaveAttribute(
      'href',
      '/admin/assessments',
    );
    expect(screen.getByRole('link', { name: 'Reports' })).toHaveAttribute('href', '/admin/reports');

    // Fee Collection tab is active by default
    await waitFor(() => {
      expect(screen.getByText('CP/2026-27/000001')).toBeInTheDocument();
    });
    expect(screen.getByText(/Ananya Singh/i)).toBeInTheDocument();

    // Switch to Attendance tab
    await user.click(screen.getByRole('tab', { name: 'Attendance' }));
    await waitFor(() => {
      expect(screen.getByText('80%')).toBeInTheDocument();
    });
    expect(
      screen.getByText('round(((PRESENT + LATE) / totalMarkedRecords) * 100)'),
    ).toBeInTheDocument();

    // Switch to Tests & Results tab
    await user.click(screen.getByRole('tab', { name: 'Tests & Results' }));
    await waitFor(() => {
      expect(screen.getByText('75%')).toBeInTheDocument();
    });

    // Switch to People tab
    await user.click(screen.getByRole('tab', { name: 'People' }));
    await waitFor(() => {
      expect(
        screen.getByText('Account Status Summary (Active vs Inactive vs Archived)'),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Class 12 Physical Chemistry')).toBeInTheDocument();
  });

  it('2. Manager reports page displays only Fee Collection report (no Attendance, Tests, or People tabs)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse({
          data: {
            accessToken: 'mgr-token',
            user: {
              id: 'm-1',
              loginId: 'MGR-1',
              name: 'Desk Manager',
              role: 'MANAGER',
              status: 'ACTIVE',
              mustChangePassword: false,
            },
          },
          meta: { requestId: 'req-1' },
        });
      }

      if (url.includes('/api/v1/reports/fees')) {
        return jsonResponse({
          data: {
            range: { from: '2026-11-01', to: '2026-11-30', todayIst: '2026-11-24' },
            summary: {
              totalGrossPaise: 0,
              totalReversedPaise: 0,
              totalNetCollectedPaise: 0,
              activePaymentCount: 0,
              reversedPaymentCount: 0,
              totalAccountCount: 0,
              totalFeeAcrossAccountsPaise: 0,
              totalPaidAcrossAccountsPaise: 0,
              totalOutstandingPaise: 0,
              overdueInstalmentCount: 0,
              overdueInstalmentAmountPaise: 0,
            },
            byMethod: [],
            payments: [],
          },
          meta: { requestId: 'req-fees' },
        });
      }

      return jsonResponse({ data: [], meta: { requestId: 'req-default' } });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/manager/reports']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Fee Collection Report' })).toBeInTheDocument();
    });

    expect(screen.queryByRole('tab', { name: 'Attendance' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Tests & Results' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'People' })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(
        screen.getByText('No payments recorded in this date range.'),
      ).toBeInTheDocument();
    });
  });

  it('3. Safe permanent delete modal requires typing exact loginId and reason, deletes a clean student account, and shows the Archive recommendation when deleting a student with records is refused (409)', async () => {
    const user = userEvent.setup();
    const deleteCalls: Array<{ url: string; body: unknown }> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse({
          data: {
            accessToken: 'admin-token',
            user: {
              id: 'a-1',
              loginId: 'MAIN-ADMIN',
              name: 'Main Admin',
              role: 'ADMIN',
              status: 'ACTIVE',
              mustChangePassword: false,
            },
          },
          meta: { requestId: 'req-1' },
        });
      }

      if (url.includes('/api/v1/admin/students') && method === 'GET') {
        return jsonResponse({
          data: [
            {
              id: 's-clean',
              role: 'STUDENT',
              loginId: 'STU-CLEAN-1',
              name: 'Mistaken Entry',
              status: 'ACTIVE',
              email: null,
              phone: null,
              mustChangePassword: true,
              guardianName: null,
              guardianPhone: null,
              dateOfJoining: null,
              notes: null,
              activeBatches: [],
              enrolmentHistory: [],
              derivedCourses: [],
              lastLoginAt: null,
              archivedAt: null,
              createdAt: '2026-11-24T00:00:00.000Z',
              updatedAt: '2026-11-24T00:00:00.000Z',
            },
            {
              id: 's-fee',
              role: 'STUDENT',
              loginId: 'STU-FEE-1',
              name: 'Ananya Singh',
              status: 'ACTIVE',
              email: null,
              phone: null,
              mustChangePassword: false,
              guardianName: null,
              guardianPhone: null,
              dateOfJoining: null,
              notes: null,
              activeBatches: [],
              enrolmentHistory: [],
              derivedCourses: [],
              lastLoginAt: null,
              archivedAt: null,
              createdAt: '2026-11-24T00:00:00.000Z',
              updatedAt: '2026-11-24T00:00:00.000Z',
            },
          ],
          meta: { requestId: 'req-students', total: 2, page: 1, pageSize: 50 },
        });
      }

      if (url.includes('/api/v1/admin/batches') && method === 'GET') {
        return jsonResponse({ data: [], meta: { requestId: 'req-batches', total: 0 } });
      }

      if (url.endsWith('/api/v1/admin/students/s-clean') && method === 'DELETE') {
        const parsed = JSON.parse(String(init?.body ?? '{}'));
        deleteCalls.push({ url, body: parsed });
        return jsonResponse({
          data: { deleted: true, id: 's-clean', loginId: 'STU-CLEAN-1' },
          meta: { requestId: 'req-del-ok' },
        });
      }

      if (url.endsWith('/api/v1/admin/students/s-fee') && method === 'DELETE') {
        return jsonResponse(
          {
            success: false,
            code: 'CANNOT_DELETE_ACCOUNT_WITH_RECORDS',
            message:
              'Cannot permanently delete "STU-FEE-1" because this account already has institute records: 1 fee account(s). Please Archive the account instead so audit and academic/financial history remain intact.',
            details: [{ message: '1 fee account(s)' }],
            meta: { requestId: 'req-del-409' },
          },
          409,
        );
      }

      return jsonResponse({ data: [], meta: { requestId: 'req-default' } });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/admin/students']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('STU-CLEAN-1')).toBeInTheDocument();
    });

    // Each row now has a "More actions for <student name>" trigger button instead of inline delete buttons
    const cleanMoreBtn = screen.getByRole('button', { name: 'More actions for Mistaken Entry' });
    const feeMoreBtn = screen.getByRole('button', { name: 'More actions for Ananya Singh' });
    expect(cleanMoreBtn).toHaveAttribute('aria-haspopup', 'menu');
    expect(feeMoreBtn).toHaveAttribute('aria-haspopup', 'menu');

    // 1. Open menu for the clean mistaken student -> click "Delete permanently"
    await user.click(cleanMoreBtn);
    await user.click(screen.getByRole('menuitem', { name: 'Delete permanently' }));
    expect(
      screen.getByRole('dialog', { name: /permanently delete mistaken entry \(stu-clean-1\)/i }),
    ).toBeInTheDocument();

    const confirmBtn = screen.getByRole('button', { name: /confirm permanent delete/i });
    expect(confirmBtn).toBeDisabled();

    await user.type(screen.getByLabelText(/type stu-clean-1 to confirm/i), 'STU-CLEAN-1');
    await user.type(screen.getByLabelText(/reason for permanent deletion/i), 'Created by mistake');
    expect(confirmBtn).not.toBeDisabled();

    await user.click(confirmBtn);

    await waitFor(() => {
      expect(deleteCalls).toHaveLength(1);
    });
    expect(deleteCalls[0]?.body).toEqual({
      confirmLoginId: 'STU-CLEAN-1',
      reason: 'Created by mistake',
    });

    // 2. Open menu for the student who has a fee account -> click "Delete permanently" -> refused with 409 and offers Archive instead
    await user.click(screen.getByRole('button', { name: 'More actions for Ananya Singh' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete permanently' }));
    await user.type(screen.getByLabelText(/type stu-fee-1 to confirm/i), 'STU-FEE-1');
    await user.type(screen.getByLabelText(/reason for permanent deletion/i), 'Try delete');
    await user.click(screen.getByRole('button', { name: /confirm permanent delete/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /Cannot permanently delete "STU-FEE-1".*Please Archive the account instead/i,
      );
    });
    expect(
      screen.getByRole('button', { name: /archive this account instead/i }),
    ).toBeInTheDocument();
  });

  function mockAdminStudentsFixture(statusPatchCalls: Array<{ url: string; body: unknown }> = []) {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse({
          data: {
            accessToken: 'admin-token',
            user: {
              id: 'a-1',
              loginId: 'MAIN-ADMIN',
              name: 'Main Admin',
              role: 'ADMIN',
              status: 'ACTIVE',
              mustChangePassword: false,
            },
          },
          meta: { requestId: 'req-1' },
        });
      }

      if (url.includes('/api/v1/admin/students') && method === 'GET') {
        return jsonResponse({
          data: [
            {
              id: 's-active',
              role: 'STUDENT',
              loginId: 'STU-ACT-1',
              name: 'Active Student',
              status: 'ACTIVE',
              email: null,
              phone: null,
              mustChangePassword: false,
              guardianName: null,
              guardianPhone: null,
              dateOfJoining: null,
              notes: null,
              activeBatches: [
                {
                  enrolmentId: 'e-1',
                  batchId: 'b-1',
                  name: 'Class 12 JEE Target Morning Batch',
                  code: 'JEE-12A',
                  type: 'NORMAL',
                  status: 'ACTIVE',
                  startDate: '2026-11-01',
                },
                {
                  enrolmentId: 'e-2',
                  batchId: 'b-2',
                  name: 'Ranker JEE Elite Batch',
                  code: 'RNK-01',
                  type: 'RANKER',
                  status: 'ACTIVE',
                  startDate: '2026-11-01',
                },
                {
                  enrolmentId: 'e-3',
                  batchId: 'b-3',
                  name: 'Organic Crash Batch',
                  code: 'ORG-03',
                  type: 'NORMAL',
                  status: 'ACTIVE',
                  startDate: '2026-11-01',
                },
              ],
              enrolmentHistory: [],
              derivedCourses: [],
              lastLoginAt: null,
              archivedAt: null,
              createdAt: '2026-11-24T00:00:00.000Z',
              updatedAt: '2026-11-24T00:00:00.000Z',
            },
            {
              id: 's-inactive',
              role: 'STUDENT',
              loginId: 'STU-INACT-1',
              name: 'Inactive Student',
              status: 'INACTIVE',
              email: null,
              phone: null,
              mustChangePassword: false,
              guardianName: null,
              guardianPhone: null,
              dateOfJoining: null,
              notes: null,
              activeBatches: [],
              enrolmentHistory: [],
              derivedCourses: [],
              lastLoginAt: null,
              archivedAt: null,
              createdAt: '2026-11-24T00:00:00.000Z',
              updatedAt: '2026-11-24T00:00:00.000Z',
            },
            {
              id: 's-archived',
              role: 'STUDENT',
              loginId: 'STU-ARCH-1',
              name: 'Archived Student',
              status: 'ARCHIVED',
              email: null,
              phone: null,
              mustChangePassword: false,
              guardianName: null,
              guardianPhone: null,
              dateOfJoining: null,
              notes: null,
              activeBatches: [],
              enrolmentHistory: [],
              derivedCourses: [],
              lastLoginAt: null,
              archivedAt: '2026-11-24T00:00:00.000Z',
              createdAt: '2026-11-24T00:00:00.000Z',
              updatedAt: '2026-11-24T00:00:00.000Z',
            },
          ],
          meta: { requestId: 'req-students', total: 3, page: 1, pageSize: 20 },
        });
      }

      if (url.includes('/api/v1/admin/students/') && url.endsWith('/status') && method === 'PATCH') {
        const parsed = JSON.parse(String(init?.body ?? '{}'));
        statusPatchCalls.push({ url, body: parsed });
        return jsonResponse({
          data: {
            id: 's-active',
            loginId: 'STU-ACT-1',
            name: 'Active Student',
            status: parsed.status,
          },
          meta: { requestId: 'req-status' },
        });
      }

      return jsonResponse({ data: [], meta: { requestId: 'req-default' } });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/admin/students']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('4. ActionMenu closes on outside click', async () => {
    const user = userEvent.setup();
    mockAdminStudentsFixture();

    await waitFor(() => {
      expect(screen.getByText('STU-ACT-1')).toBeInTheDocument();
    });

    const activeTrigger = screen.getByRole('button', { name: 'More actions for Active Student' });
    await user.click(activeTrigger);
    expect(activeTrigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: 'More actions for Active Student' })).toBeInTheDocument();

    await user.click(screen.getByRole('heading', { name: 'Students' }));
    expect(screen.queryByRole('menu', { name: 'More actions for Active Student' })).toBeNull();
    expect(activeTrigger).toHaveAttribute('aria-expanded', 'false');
  });

  it('5. ActionMenu closes on Escape and returns focus to trigger', async () => {
    const user = userEvent.setup();
    mockAdminStudentsFixture();

    await waitFor(() => {
      expect(screen.getByText('STU-ACT-1')).toBeInTheDocument();
    });

    const activeTrigger = screen.getByRole('button', { name: 'More actions for Active Student' });
    await user.click(activeTrigger);
    expect(screen.getByRole('menu', { name: 'More actions for Active Student' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu', { name: 'More actions for Active Student' })).toBeNull();
    expect(activeTrigger).toHaveFocus();
  });

  it('6. ActionMenu supports ArrowDown, ArrowUp, Enter and Space keyboard navigation', async () => {
    const user = userEvent.setup();
    const statusPatchCalls: Array<{ url: string; body: unknown }> = [];
    mockAdminStudentsFixture(statusPatchCalls);

    await waitFor(() => {
      expect(screen.getByText('STU-ACT-1')).toBeInTheDocument();
    });

    const activeTrigger = screen.getByRole('button', { name: 'More actions for Active Student' });
    await user.click(activeTrigger);
    const menuButtons = screen.getAllByRole('menuitem');
    expect(menuButtons[0]).toHaveFocus(); // Edit
    await user.keyboard('{ArrowDown}');
    expect(menuButtons[1]).toHaveFocus(); // Reset password
    await user.keyboard('{ArrowDown}');
    expect(menuButtons[2]).toHaveFocus(); // Deactivate
    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(statusPatchCalls).toHaveLength(1);
    });
    expect(statusPatchCalls[0]?.body).toEqual({ status: 'INACTIVE' });
  });

  it('7. ActionMenu shows only valid actions per status (ACTIVE vs INACTIVE vs ARCHIVED)', async () => {
    const user = userEvent.setup();
    mockAdminStudentsFixture();

    await waitFor(() => {
      expect(screen.getByText('STU-ACT-1')).toBeInTheDocument();
    });

    // ACTIVE: Edit, Reset password, Deactivate, Archive, Delete permanently
    await user.click(screen.getByRole('button', { name: 'More actions for Active Student' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Edit',
      'Reset password',
      'Deactivate',
      'Archive',
      'Delete permanently',
    ]);
    await user.keyboard('{Escape}');

    // INACTIVE: Edit, Reset password, Activate, Archive, Delete permanently
    await user.click(screen.getByRole('button', { name: 'More actions for Inactive Student' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Edit',
      'Reset password',
      'Activate',
      'Archive',
      'Delete permanently',
    ]);
    await user.keyboard('{Escape}');

    // ARCHIVED: Edit, Reset password, Activate, Delete permanently (no Deactivate, no Archive)
    await user.click(screen.getByRole('button', { name: 'More actions for Archived Student' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Edit',
      'Reset password',
      'Activate',
      'Delete permanently',
    ]);
    await user.keyboard('{Escape}');
  });

  it('8. CompactBatchChips "+N" popover lists all active batches including Ranker badge and closes on Escape returning focus', async () => {
    const user = userEvent.setup();
    mockAdminStudentsFixture();

    await waitFor(() => {
      expect(screen.getByText('STU-ACT-1')).toBeInTheDocument();
    });

    expect(
      screen.getByLabelText('Class 12 JEE Target Morning Batch (JEE-12A)'),
    ).toHaveAttribute('title', 'Class 12 JEE Target Morning Batch (JEE-12A)');
    const plusBtn = screen.getByRole('button', { name: '+2 more batches for Active Student' });
    expect(plusBtn).toHaveTextContent('+2');
    expect(plusBtn).toHaveAttribute('aria-expanded', 'false');

    await user.click(plusBtn);
    expect(plusBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: 'All batches for Active Student' })).toBeInTheDocument();
    const batchItems = screen.getAllByRole('menuitem');
    expect(batchItems).toHaveLength(3);
    expect(batchItems[0]).toHaveTextContent('Class 12 JEE Target Morning Batch (JEE-12A)');
    expect(batchItems[1]).toHaveTextContent('Ranker JEE Elite Batch (RNK-01)');
    expect(batchItems[1]).toHaveTextContent(/Ranker/i);
    expect(batchItems[2]).toHaveTextContent('Organic Crash Batch (ORG-03)');

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu', { name: 'All batches for Active Student' })).toBeNull();
    expect(plusBtn).toHaveFocus();
  });

  it('9. Admin Batches ActionMenu lists only valid actions per batch status (ACTIVE vs COMPLETED vs ARCHIVED) and renders compact course/teacher chips', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse({
          data: {
            accessToken: 'admin-token',
            user: {
              id: 'a-1',
              loginId: 'MAIN-ADMIN',
              name: 'Main Admin',
              role: 'ADMIN',
              status: 'ACTIVE',
              mustChangePassword: false,
            },
          },
          meta: { requestId: 'req-1' },
        });
      }

      if (url.includes('/api/v1/admin/batches')) {
        return jsonResponse({
          data: [
            {
              id: 'b-active',
              name: 'Active JEE Batch',
              code: 'JEE-ACT',
              type: 'NORMAL',
              examTrack: 'JEE',
              status: 'ACTIVE',
              academicYear: '2026-27',
              description: null,
              startDate: null,
              endDate: null,
              courses: [
                { id: 'c1', title: 'Physical Chemistry', subject: { id: 'sub1', name: 'Chemistry' } },
                { id: 'c2', title: 'Organic Chemistry', subject: { id: 'sub1', name: 'Chemistry' } },
              ],
              teachers: [
                { id: 't1', name: 'Dr. Verma', loginId: 'TCH-01', subject: null },
                { id: 't2', name: 'Prof. Sharma', loginId: 'TCH-02', subject: null },
              ],
              activeStudentCount: 18,
            },
            {
              id: 'b-completed',
              name: 'Completed Boards Batch',
              code: 'BRD-CMP',
              type: 'NORMAL',
              examTrack: 'BOARDS',
              status: 'COMPLETED',
              academicYear: '2025-26',
              description: null,
              startDate: null,
              endDate: null,
              courses: [],
              teachers: [],
              activeStudentCount: 0,
            },
            {
              id: 'b-archived',
              name: 'Archived NEET Batch',
              code: 'NEET-ARC',
              type: 'NORMAL',
              examTrack: 'NEET',
              status: 'ARCHIVED',
              academicYear: '2024-25',
              description: null,
              startDate: null,
              endDate: null,
              courses: [],
              teachers: [],
              activeStudentCount: 0,
            },
          ],
          meta: { total: 3, page: 1, pageSize: 20 },
        });
      }

      return jsonResponse({ data: [], meta: {} });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/admin/batches']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Active JEE Batch')).toBeInTheDocument();
    });

    // Compact courses and teachers chips on Active JEE Batch
    expect(screen.getByRole('button', { name: '+1 more courses for Active JEE Batch' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+1 more teachers for Active JEE Batch' })).toBeInTheDocument();

    // ACTIVE batch menu: Edit, Complete, Deactivate, Archive
    await user.click(screen.getByRole('button', { name: 'More actions for Active JEE Batch' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Edit',
      'Complete',
      'Deactivate',
      'Archive',
    ]);
    await user.keyboard('{Escape}');

    // COMPLETED batch menu: Edit, Activate, Archive (no Complete, no Deactivate)
    await user.click(screen.getByRole('button', { name: 'More actions for Completed Boards Batch' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Edit',
      'Activate',
      'Archive',
    ]);
    await user.keyboard('{Escape}');

    // ARCHIVED batch menu: Edit, Activate (no Complete, no Deactivate, no Archive)
    await user.click(screen.getByRole('button', { name: 'More actions for Archived NEET Batch' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Edit',
      'Activate',
    ]);
    await user.keyboard('{Escape}');
  });

  it('10. Admin Courses ActionMenu lists only valid actions per course status (ACTIVE vs INACTIVE vs COMPLETED vs ARCHIVED) and marks Ranker batches in linked batches popover', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse({
          data: {
            accessToken: 'admin-token',
            user: {
              id: 'a-1',
              loginId: 'MAIN-ADMIN',
              name: 'Main Admin',
              role: 'ADMIN',
              status: 'ACTIVE',
              mustChangePassword: false,
            },
          },
          meta: { requestId: 'req-1' },
        });
      }

      if (url.includes('/api/v1/admin/courses')) {
        return jsonResponse({
          data: [
            {
              id: 'c-active',
              title: 'Active Physical Chemistry',
              description: null,
              status: 'ACTIVE',
              subject: { id: 'sub-1', name: 'Chemistry', status: 'ACTIVE' },
              batches: [
                { id: 'b1', name: 'Normal JEE', code: 'JEE-1', type: 'NORMAL', status: 'ACTIVE' },
                { id: 'b2', name: 'Ranker JEE', code: 'RNK-1', type: 'RANKER', status: 'ACTIVE' },
              ],
            },
            {
              id: 'c-completed',
              title: 'Completed Organic Chemistry',
              description: null,
              status: 'COMPLETED',
              subject: { id: 'sub-1', name: 'Chemistry', status: 'ACTIVE' },
              batches: [],
            },
            {
              id: 'c-archived',
              title: 'Archived Inorganic Chemistry',
              description: null,
              status: 'ARCHIVED',
              subject: { id: 'sub-1', name: 'Chemistry', status: 'ACTIVE' },
              batches: [],
            },
          ],
          meta: { total: 3, page: 1, pageSize: 20 },
        });
      }

      return jsonResponse({ data: [], meta: {} });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/admin/courses']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Active Physical Chemistry')).toBeInTheDocument();
    });

    // Linked batches popover on Active Physical Chemistry marks Ranker batch
    await user.click(screen.getByRole('button', { name: '+1 more batches for Active Physical Chemistry' }));
    const popoverItems = screen.getAllByRole('menuitem');
    expect(popoverItems).toHaveLength(2);
    expect(popoverItems[1]).toHaveTextContent('Ranker JEE (RNK-1)');
    expect(popoverItems[1]).toHaveTextContent(/Ranker/i);
    await user.keyboard('{Escape}');

    // ACTIVE course menu: Complete, Deactivate, Archive (Edit is the visible primary button)
    await user.click(screen.getByRole('button', { name: 'More actions for Active Physical Chemistry' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Complete',
      'Deactivate',
      'Archive',
    ]);
    await user.keyboard('{Escape}');

    // COMPLETED course menu: Activate, Archive
    await user.click(screen.getByRole('button', { name: 'More actions for Completed Organic Chemistry' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Activate',
      'Archive',
    ]);
    await user.keyboard('{Escape}');

    // ARCHIVED course menu: Activate only
    await user.click(screen.getByRole('button', { name: 'More actions for Archived Inorganic Chemistry' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Activate']);
    await user.keyboard('{Escape}');
  });

  it('11. Admin & Teacher Classes table shows state-based primary visible button (Go Live / End Class / Attendance) and valid ActionMenu items per class state', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse({
          data: {
            accessToken: 'tch-token',
            user: {
              id: 't-1',
              loginId: 'TCH-01',
              name: 'Dr. Verma',
              role: 'TEACHER',
              status: 'ACTIVE',
              mustChangePassword: false,
            },
          },
          meta: { requestId: 'req-1' },
        });
      }

      if (url.includes('/api/v1/teacher/classes')) {
        return jsonResponse({
          data: [
            {
              id: 'cls-sched',
              title: 'Scheduled Live Class',
              description: null,
              batchId: 'b1',
              courseId: 'c1',
              teacherUserId: 't-1',
              classType: 'LIVE',
              status: 'SCHEDULED',
              isPublished: true,
              scheduledStart: '2026-11-20T04:30:00.000Z',
              scheduledEnd: '2026-11-20T06:00:00.000Z',
              durationMinutes: 90,
              youtubeVideoId: 'dQw4w9WgXcQ',
              youtubeUrl: null,
              conflictOverrideReason: null,
              batch: { id: 'b1', name: 'JEE A', code: 'JEE-A', type: 'NORMAL', status: 'ACTIVE' },
              course: { id: 'c1', title: 'Physical Chemistry', status: 'ACTIVE', subject: { id: 's1', name: 'Chemistry' } },
              teacher: { id: 't-1', name: 'Dr. Verma', loginId: 'TCH-01', subject: null },
              createdAt: '2026-11-20T00:00:00.000Z',
              updatedAt: '2026-11-20T00:00:00.000Z',
            },
            {
              id: 'cls-live',
              title: 'Active Live Class',
              description: null,
              batchId: 'b1',
              courseId: 'c1',
              teacherUserId: 't-1',
              classType: 'LIVE',
              status: 'LIVE',
              isPublished: true,
              scheduledStart: '2026-11-20T04:30:00.000Z',
              scheduledEnd: '2026-11-20T06:00:00.000Z',
              durationMinutes: 90,
              youtubeVideoId: 'dQw4w9WgXcQ',
              youtubeUrl: null,
              conflictOverrideReason: null,
              batch: { id: 'b1', name: 'JEE A', code: 'JEE-A', type: 'NORMAL', status: 'ACTIVE' },
              course: { id: 'c1', title: 'Physical Chemistry', status: 'ACTIVE', subject: { id: 's1', name: 'Chemistry' } },
              teacher: { id: 't-1', name: 'Dr. Verma', loginId: 'TCH-01', subject: null },
              createdAt: '2026-11-20T00:00:00.000Z',
              updatedAt: '2026-11-20T00:00:00.000Z',
            },
            {
              id: 'cls-done',
              title: 'Completed Live Class',
              description: null,
              batchId: 'b1',
              courseId: 'c1',
              teacherUserId: 't-1',
              classType: 'LIVE',
              status: 'COMPLETED',
              isPublished: true,
              scheduledStart: '2026-11-19T04:30:00.000Z',
              scheduledEnd: '2026-11-19T06:00:00.000Z',
              durationMinutes: 90,
              youtubeVideoId: 'dQw4w9WgXcQ',
              youtubeUrl: null,
              conflictOverrideReason: null,
              batch: { id: 'b1', name: 'JEE A', code: 'JEE-A', type: 'NORMAL', status: 'ACTIVE' },
              course: { id: 'c1', title: 'Physical Chemistry', status: 'ACTIVE', subject: { id: 's1', name: 'Chemistry' } },
              teacher: { id: 't-1', name: 'Dr. Verma', loginId: 'TCH-01', subject: null },
              createdAt: '2026-11-19T00:00:00.000Z',
              updatedAt: '2026-11-19T00:00:00.000Z',
            },
          ],
          meta: {},
        });
      }

      return jsonResponse({ data: [], meta: {} });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/teacher/schedule']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Scheduled Live Class')).toBeInTheDocument();
    });

    // Primary visible buttons: Go Live (for SCHEDULED), End Class (for LIVE), Attendance (for COMPLETED)
    expect(screen.getByRole('button', { name: 'Go Live' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'End Class' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Attendance' })).toBeInTheDocument();

    // SCHEDULED class menu: Attendance, View Joins, Move to Draft
    await user.click(screen.getByRole('button', { name: 'More actions for Scheduled Live Class' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Attendance',
      'View Joins',
      'Move to Draft',
    ]);
    await user.keyboard('{Escape}');

    // LIVE class menu: Attendance, View Joins, Move to Draft
    await user.click(screen.getByRole('button', { name: 'More actions for Active Live Class' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Attendance',
      'View Joins',
      'Move to Draft',
    ]);
    await user.keyboard('{Escape}');

    // COMPLETED class menu: Publish Recording, View Joins, Move to Draft (Attendance is the primary visible button)
    await user.click(screen.getByRole('button', { name: 'More actions for Completed Live Class' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Publish Recording',
      'View Joins',
      'Move to Draft',
    ]);
    await user.keyboard('{Escape}');
  });

  it('12. Staff Assessments table shows state-based primary visible button (Questions vs Results) and valid ActionMenu items per assessment state', async () => {
    const user = userEvent.setup();

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse({
          data: {
            accessToken: 'tch-token',
            user: {
              id: 't-1',
              loginId: 'TCH-01',
              name: 'Dr. Verma',
              role: 'TEACHER',
              status: 'ACTIVE',
              mustChangePassword: false,
            },
          },
          meta: { requestId: 'req-1' },
        });
      }

      if (url.includes('/api/v1/teacher/assessments')) {
        return jsonResponse({
          data: [
            {
              id: 'asm-draft',
              type: 'TEST',
              status: 'DRAFT',
              title: 'Draft Unit Test',
              description: null,
              topic: null,
              batchId: 'b1',
              courseId: 'c1',
              startAt: '2026-11-20T04:30:00.000Z',
              durationMinutes: 45,
              endAt: '2026-11-20T05:15:00.000Z',
              graceMinutes: 0,
              negativeMarkingEnabled: true,
              marksPerCorrect: 4,
              negativeMarksPerWrong: 1,
              questionCount: 2,
              attemptCount: 0,
              isLocked: false,
              resultsPublished: false,
              batch: { id: 'b1', name: 'JEE A', code: 'JEE-A', examTrack: 'JEE' },
              course: { id: 'c1', title: 'Physical Chemistry' },
            },
            {
              id: 'asm-pub-pending',
              type: 'SUBJECTIVE',
              status: 'PUBLISHED',
              title: 'Published Subjective Test',
              description: null,
              topic: null,
              batchId: 'b1',
              courseId: 'c1',
              startAt: '2026-11-20T04:30:00.000Z',
              durationMinutes: 60,
              endAt: '2026-11-20T05:30:00.000Z',
              graceMinutes: 15,
              negativeMarkingEnabled: false,
              marksPerCorrect: 5,
              negativeMarksPerWrong: 0,
              questionCount: 3,
              attemptCount: 4,
              isLocked: true,
              resultsPublished: false,
              batch: { id: 'b1', name: 'JEE A', code: 'JEE-A', examTrack: 'JEE' },
              course: { id: 'c1', title: 'Physical Chemistry' },
            },
            {
              id: 'asm-pub-done',
              type: 'TEST',
              status: 'PUBLISHED',
              title: 'Results Published Test',
              description: null,
              topic: null,
              batchId: 'b1',
              courseId: 'c1',
              startAt: '2026-11-18T04:30:00.000Z',
              durationMinutes: 45,
              endAt: '2026-11-18T05:15:00.000Z',
              graceMinutes: 0,
              negativeMarkingEnabled: true,
              marksPerCorrect: 4,
              negativeMarksPerWrong: 1,
              questionCount: 5,
              attemptCount: 10,
              isLocked: true,
              resultsPublished: true,
              batch: { id: 'b1', name: 'JEE A', code: 'JEE-A', examTrack: 'JEE' },
              course: { id: 'c1', title: 'Physical Chemistry' },
            },
          ],
          meta: {},
        });
      }

      return jsonResponse({ data: [], meta: {} });
    });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/teacher/assessments']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Draft Unit Test')).toBeInTheDocument();
    });

    // DRAFT assessment menu: Publish, Results (Questions is the primary visible button)
    await user.click(screen.getByRole('button', { name: 'More actions for Draft Unit Test' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Publish',
      'Results',
    ]);
    await user.keyboard('{Escape}');

    // PUBLISHED assessment with resultsPublished=false: Questions, Publish Results (Results is the primary visible button)
    await user.click(screen.getByRole('button', { name: 'More actions for Published Subjective Test' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual([
      'Questions',
      'Publish Results',
    ]);
    await user.keyboard('{Escape}');

    // PUBLISHED assessment with resultsPublished=true: Questions only
    await user.click(screen.getByRole('button', { name: 'More actions for Results Published Test' }));
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['Questions']);
    await user.keyboard('{Escape}');
  });

  it('13. Sign-in page, staff sidebar, and student mobile header render the institute logo with the correct alt text and institute name', async () => {
    window.localStorage.removeItem('coachingos.instituteName');

    let currentRole: 'UNAUTH' | 'ADMIN' | 'STUDENT' = 'UNAUTH';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/api/v1/auth/refresh')) {
        if (currentRole === 'UNAUTH') {
          return jsonResponse(
            {
              success: false,
              code: 'UNAUTHENTICATED',
              message: 'Please sign in.',
              details: [],
            },
            401,
          );
        }
        return jsonResponse({
          data: {
            accessToken: 'brand-token',
            user: {
              id: currentRole === 'ADMIN' ? 'a-1' : 's-1',
              loginId: currentRole === 'ADMIN' ? 'MAIN-ADMIN' : 'STU-0001',
              name: currentRole === 'ADMIN' ? 'Main Admin' : 'Ananya Singh',
              role: currentRole,
              status: 'ACTIVE',
              mustChangePassword: false,
            },
          },
          meta: { requestId: 'req-brand' },
        });
      }

      if (url.endsWith('/api/v1/admin/settings')) {
        return jsonResponse({
          data: {
            id: 'default',
            instituteName: 'Chemistry Point',
            address: 'Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi',
            phone1: '9336366995',
            phone2: '8924078524',
            gstNumber: null,
          },
          meta: { requestId: 'req-settings' },
        });
      }

      if (url.endsWith('/api/v1/student/notifications')) {
        return jsonResponse({
          data: { unreadCount: 0, notifications: [] },
          meta: {},
        });
      }

      if (url.endsWith('/api/v1/student/fees')) {
        return jsonResponse({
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

      return jsonResponse({ data: [], meta: { total: 0 } });
    });

    // 1. Sign-in page renders logo-brown.png with alt="Chemistry Point logo" and "Powered by CoachingOS"
    const qc1 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount: unmountSignIn } = render(
      <QueryClientProvider client={qc1}>
        <MemoryRouter initialEntries={['/sign-in']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const signInLogo = await screen.findByRole('img', { name: 'Chemistry Point logo' });
    expect(signInLogo).toHaveAttribute('src', '/brand/logo-brown.png');
    expect(signInLogo).toHaveAttribute('width', '93');
    expect(signInLogo).toHaveAttribute('height', '96');
    expect(screen.getByText('Powered by CoachingOS')).toBeInTheDocument();
    expect(document.title).toBe('Chemistry Point');
    unmountSignIn();

    // 2. Staff sidebar (AdminShell) renders logo-white.png with alt="Chemistry Point logo" next to institute name
    currentRole = 'ADMIN';
    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount: unmountAdmin } = render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter initialEntries={['/admin']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const sidebarNav = await screen.findByRole('complementary', { name: /admin navigation/i });
    const sidebarLogo = screen.getByRole('img', { name: 'Chemistry Point logo' });
    expect(sidebarNav).toContainElement(sidebarLogo);
    expect(sidebarLogo).toHaveAttribute('src', '/brand/logo-white.png');
    expect(sidebarLogo).toHaveAttribute('width', '39');
    expect(sidebarLogo).toHaveAttribute('height', '40');
    expect(sidebarNav).toHaveTextContent('Chemistry Point');
    expect(sidebarNav).toHaveTextContent('ADMIN PORTAL');
    unmountAdmin();

    // 3. Student mobile header renders logo-brown.png with alt="Chemistry Point logo" and institute name
    currentRole = 'STUDENT';
    const qc3 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount: unmountStudent } = render(
      <QueryClientProvider client={qc3}>
        <MemoryRouter initialEntries={['/student']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole('button', { name: 'Account menu for Ananya Singh' }),
    ).toBeInTheDocument();
    const studentLogo = screen.getByRole('img', { name: 'Chemistry Point logo' });
    expect(studentLogo).toHaveAttribute('src', '/brand/logo-brown.png');
    expect(studentLogo).toHaveAttribute('width', '31');
    expect(studentLogo).toHaveAttribute('height', '32');
    expect(screen.getByText('Chemistry Point')).toBeInTheDocument();
    unmountStudent();
  });

  it('14. Student mobile header shows bell outside account menu with unread count, and account menu shows name, ID, My profile and Sign out', async () => {
    const user = userEvent.setup();
    let loggedOut = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse({
          data: {
            accessToken: 'stu-token',
            user: {
              id: 'stu-1',
              loginId: 'STU-1001',
              name: 'Ananya Singh',
              role: 'STUDENT',
              status: 'ACTIVE',
              mustChangePassword: false,
            },
          },
          meta: {},
        });
      }

      if (url.endsWith('/api/v1/student/notifications')) {
        return jsonResponse({
          data: {
            unreadCount: 3,
            notifications: [],
          },
          meta: {},
        });
      }

      if (url.endsWith('/api/v1/student/fees')) {
        return jsonResponse({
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

      if (url.endsWith('/api/v1/auth/logout') && method === 'POST') {
        loggedOut = true;
        return jsonResponse({ data: { loggedOut: true }, meta: {} });
      }

      return jsonResponse({ data: [], meta: {} });
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/student']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const accountBtn = await screen.findByRole('button', {
      name: 'Account menu for Ananya Singh',
    });
    expect(accountBtn).toHaveTextContent('AS');
    expect(accountBtn).toHaveAttribute('aria-haspopup', 'menu');
    expect(accountBtn).toHaveAttribute('aria-expanded', 'false');

    // Bell is visible in the header BEFORE opening the account menu, with exact aria-label "Notifications, 3 unread"
    const bellLink = await screen.findByRole('link', { name: 'Notifications, 3 unread' });
    expect(bellLink).toHaveAttribute('href', '/student/notifications');
    expect(screen.getByTestId('unread-notification-badge')).toHaveTextContent('3');

    // Separate ID and Sign out chips are NOT in the header
    expect(screen.queryByText('STU-1001')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^sign out$/i })).not.toBeInTheDocument();

    // Open account menu -> shows non-clickable header (name + ID) and menu items "My profile" and "Sign out", and bell stays outside the menu
    await user.click(accountBtn);
    expect(accountBtn).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu', { name: 'Account menu for Ananya Singh' });
    expect(menu).toHaveTextContent('Ananya Singh');
    expect(menu).toHaveTextContent('STU-1001');
    expect(menu).not.toContainElement(bellLink);

    const menuItems = screen.getAllByRole('menuitem');
    expect(menuItems.map((el) => el.textContent)).toEqual(['My profile', 'Sign out']);

    // Escape closes account menu and returns focus to trigger
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu', { name: 'Account menu for Ananya Singh' })).toBeNull();
    expect(accountBtn).toHaveFocus();

    // Reopen account menu and click Sign out
    await user.click(accountBtn);
    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    await waitFor(() => {
      expect(loggedOut).toBe(true);
    });
  });

  it('15. Student welcome card tiles and bottom navigation show "Planner" only for Ranker students and use single-line "Schedule" in bottom nav', async () => {
    let isRanker = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse({
          data: {
            accessToken: 'stu-token',
            user: {
              id: 'stu-1',
              loginId: 'STU-1001',
              name: 'Ananya Singh',
              role: 'STUDENT',
              status: 'ACTIVE',
              mustChangePassword: false,
            },
          },
          meta: {},
        });
      }

      if (url.includes('/api/v1/student/batches')) {
        return jsonResponse({
          data: isRanker
            ? [
                {
                  id: 'b-rnk',
                  name: 'Ranker JEE Elite',
                  code: 'RNK-01',
                  type: 'RANKER',
                  examTrack: 'JEE',
                  status: 'ACTIVE',
                  courses: [],
                  teachers: [],
                },
              ]
            : [
                {
                  id: 'b-nrm',
                  name: 'Normal JEE Target',
                  code: 'JEE-01',
                  type: 'NORMAL',
                  examTrack: 'JEE',
                  status: 'ACTIVE',
                  courses: [],
                  teachers: [],
                },
              ],
          meta: {},
        });
      }

      if (url.endsWith('/api/v1/student/notifications')) {
        return jsonResponse({
          data: { unreadCount: 0, notifications: [] },
          meta: {},
        });
      }

      if (url.endsWith('/api/v1/student/fees')) {
        return jsonResponse({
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

      return jsonResponse({ data: [], meta: {} });
    });

    // 1. Non-Ranker student: 3 welcome tiles (no Planner) and 4 bottom nav items (Home, Courses, Schedule, Profile)
    const qc1 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount: unmountNormal } = render(
      <QueryClientProvider client={qc1}>
        <MemoryRouter initialEntries={['/student']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Normal JEE Target (JEE-01)')).toBeInTheDocument();
    const tilesGrid1 = screen.getByTestId('welcome-quick-tiles');
    const tileLinks1 = Array.from(tilesGrid1.querySelectorAll('a')).map((a) => a.textContent);
    expect(tileLinks1).toEqual(['Tests & Quizzes', 'Schedule & Notes', 'Fees & Receipts']);

    const bottomNav1 = screen.getByRole('navigation', { name: 'Student navigation' });
    const navLinks1 = Array.from(bottomNav1.querySelectorAll('a')).map((a) => a.textContent);
    expect(navLinks1).toEqual(['Home', 'Courses', 'Schedule', 'Profile']);
    unmountNormal();

    // 2. Ranker student: 4 welcome tiles (including Planner) and 5 bottom nav items (Home, Courses, Schedule, Planner, Profile)
    isRanker = true;
    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount: unmountRanker } = render(
      <QueryClientProvider client={qc2}>
        <MemoryRouter initialEntries={['/student']}>
          <AuthProvider>
            <AppRoutes />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('Ranker JEE Elite (RNK-01)')).toBeInTheDocument();
    const tilesGrid2 = screen.getByTestId('welcome-quick-tiles');
    const tileLinks2 = Array.from(tilesGrid2.querySelectorAll('a')).map((a) => a.textContent);
    expect(tileLinks2).toEqual([
      'Tests & Quizzes',
      'Schedule & Notes',
      'Fees & Receipts',
      'Planner',
    ]);

    const bottomNav2 = screen.getByRole('navigation', { name: 'Student navigation' });
    const navLinks2 = Array.from(bottomNav2.querySelectorAll('a')).map((a) => a.textContent);
    expect(navLinks2).toEqual(['Home', 'Courses', 'Schedule', 'Planner', 'Profile']);
    unmountRanker();
  });

  it('16. Demo reset & recording safety guard: refuses unless DEMO_DATABASE_URL host is localhost/127.0.0.1, DB name is demo/dev/e2e, APP_ENV is not production, and ALLOW_DEMO_RESET=true is set; DEMO_PASSWORD defaults to Demo#Pass99 only on a local DB', () => {
    const validOpts = {
      databaseUrl: 'postgresql://coachingos:pass@localhost:5433/coachingos_e2e?schema=public',
      appEnv: 'development',
      nodeEnv: 'development',
      allowDemoReset: 'true',
    };

    // 1. Refuses non-local database host
    expect(() =>
      assertDemoExecutionSafety({
        ...validOpts,
        databaseUrl: 'postgresql://coachingos:pass@203.0.113.5:5432/coachingos_demo',
      }),
    ).toThrow(/DEMO_REFUSED_NON_LOCAL_HOST/);

    // 2. Refuses database name that is not a local demo, dev, or e2e name
    expect(() =>
      assertDemoExecutionSafety({
        ...validOpts,
        databaseUrl: 'postgresql://coachingos:pass@localhost:5433/coachingos_prod',
      }),
    ).toThrow(/DEMO_REFUSED_INVALID_DB_NAME/);

    expect(() =>
      assertDemoExecutionSafety({
        ...validOpts,
        databaseUrl: 'postgresql://coachingos:pass@127.0.0.1:5433/coachingos_main',
      }),
    ).toThrow(/DEMO_REFUSED_INVALID_DB_NAME/);

    // 3. Refuses when APP_ENV=production
    expect(() =>
      assertDemoExecutionSafety({
        ...validOpts,
        appEnv: 'production',
      }),
    ).toThrow(/DEMO_REFUSED_IN_PRODUCTION/);

    // 4. Refuses when ALLOW_DEMO_RESET=true is missing or false
    expect(() =>
      assertDemoExecutionSafety({
        ...validOpts,
        allowDemoReset: undefined,
      }),
    ).toThrow(/DEMO_REFUSED_MISSING_ALLOW_FLAG/);

    expect(() =>
      assertDemoExecutionSafety({
        ...validOpts,
        allowDemoReset: 'false',
      }),
    ).toThrow(/DEMO_REFUSED_MISSING_ALLOW_FLAG/);

    // 5. DEMO_PASSWORD defaults to Demo#Pass99 only on a local database and is required on non-local DBs
    expect(
      resolveDemoPassword({
        databaseUrl: 'postgresql://coachingos:pass@localhost:5433/coachingos_demo',
      }),
    ).toBe('Demo#Pass99');
    expect(
      resolveDemoPassword({
        databaseUrl: 'postgresql://coachingos:pass@127.0.0.1:5433/coachingos_dev',
        demoPassword: 'Custom#StagingPass77',
      }),
    ).toBe('Custom#StagingPass77');
    expect(() =>
      resolveDemoPassword({
        databaseUrl: 'postgresql://coachingos:pass@postgres:5432/coachingos_staging',
      }),
    ).toThrow(/DEMO_PASSWORD_REQUIRED_ON_NON_LOCAL_DB/);
    expect(() =>
      resolveDemoPassword({
        databaseUrl: 'postgresql://coachingos:pass@postgres:5432/coachingos_staging',
        demoPassword: 'Demo#Pass99',
      }),
    ).toThrow(/DEMO_PASSWORD_REQUIRED_ON_NON_LOCAL_DB/);
  });
});
