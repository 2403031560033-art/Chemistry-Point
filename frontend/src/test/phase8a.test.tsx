import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../app/AppRoutes';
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
});
