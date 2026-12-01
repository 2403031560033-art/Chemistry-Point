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

describe('Phase 7A Frontend — Ranker Batch Weekly Planner, Navigation Gate, Candidates & Teacher Recommendations', () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Non-Ranker student does NOT see Planner menu item; Ranker student sees Planner menu item, submits weekly check-in, views live progress, and marks a task COMPLETED', async () => {
    let isRanker = false;
    let hasSubmittedCheckIn = false;

    const mockBundle = {
      checkIn: {
        id: 'ci-1',
        studentUserId: 'stu-1',
        weekStartDate: '2026-11-23',
        weekEndDate: '2026-11-29',
        monHours: 2,
        tueHours: 2,
        wedHours: 2,
        thuHours: 2,
        friHours: 2,
        satHours: 3,
        sunHours: 0,
        totalAvailableHours: 13,
        totalAvailableMinutes: 780,
        goalText: 'Solve 100 Electrochemistry PYQs',
        nextTestDate: '2026-11-30',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      topics: [
        {
          id: 'top-1',
          sortOrder: 1,
          topicName: 'Electrochemistry',
          level: 'WEAK',
          note: 'Focus on Nernst equation',
        },
      ],
      tasks: [
        {
          id: 'task-1',
          topicId: 'top-1',
          dayIndex: 0,
          dayLabel: 'Monday',
          dateIst: '2026-11-23',
          sortOrder: 1,
          topicName: 'Electrochemistry',
          level: 'WEAK',
          durationMinutes: 60,
          plannedMinutes: 60,
          isRevision: false,
          reasonText: 'Marked weak: extra practice time',
          status: 'PENDING',
          completedAt: null,
          skippedAt: null,
          history: [],
        },
      ],
      liveProgress: {
        todayIst: '2026-11-23',
        todayTasks: [
          {
            id: 'task-1',
            dayIndex: 0,
            dateIst: '2026-11-23',
            topicName: 'Electrochemistry',
            level: 'WEAK',
            durationMinutes: 60,
            isRevision: false,
            reasonText: 'Marked weak: extra practice time',
            status: 'PENDING',
          },
        ],
        dailyPlannedVsCompleted: Array.from({ length: 7 }, (_, i) => ({
          dayIndex: i,
          dayLabel: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][i],
          dateIst: `2026-11-${23 + i}`,
          isToday: i === 0,
          availableHours: i === 6 ? 0 : 2,
          availableMinutes: i === 6 ? 0 : 120,
          plannedMinutes: i === 0 ? 60 : 0,
          completedMinutes: 0,
          skippedMinutes: 0,
          pendingMinutes: i === 0 ? 60 : 0,
          taskCount: i === 0 ? 1 : 0,
          completedCount: 0,
          skippedCount: 0,
          completionPercentage: 0,
        })),
        topicCompletion: [
          {
            topicId: 'top-1',
            topicName: 'Electrochemistry',
            level: 'WEAK',
            note: 'Focus on Nernst equation',
            plannedMinutes: 60,
            completedMinutes: 0,
            skippedMinutes: 0,
            pendingMinutes: 60,
            taskCount: 1,
            completedCount: 0,
            skippedCount: 0,
            completionPercentage: 0,
          },
        ],
        overallCompletionPercentage: 0,
      },
      report: {
        weekStartDate: '2026-11-23',
        weekEndDate: '2026-11-29',
        overall: {
          plannedMinutes: 60,
          completedMinutes: 0,
          skippedMinutes: 0,
          pendingMinutes: 60,
          totalTaskCount: 1,
          completedTaskCount: 0,
          skippedCount: 0,
          pendingTaskCount: 1,
          completionPercentage: 0,
        },
        perTopic: [
          {
            topicId: 'top-1',
            topicName: 'Electrochemistry',
            level: 'WEAK',
            note: 'Focus on Nernst equation',
            plannedMinutes: 60,
            completedMinutes: 0,
            skippedMinutes: 0,
            pendingMinutes: 60,
            taskCount: 1,
            completedCount: 0,
            skippedCount: 0,
            completionPercentage: 0,
          },
        ],
        dailyBreakdown: Array.from({ length: 7 }, (_, i) => ({
          dayIndex: i,
          dayLabel: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][i],
          dateIst: `2026-11-${23 + i}`,
          isToday: i === 0,
          availableHours: i === 6 ? 0 : 2,
          availableMinutes: i === 6 ? 0 : 120,
          plannedMinutes: i === 0 ? 60 : 0,
          completedMinutes: 0,
          skippedMinutes: 0,
          pendingMinutes: i === 0 ? 60 : 0,
          taskCount: i === 0 ? 1 : 0,
          completedCount: 0,
          skippedCount: 0,
          completionPercentage: 0,
        })),
      },
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            accessToken: 'stu-token',
            accessTokenExpiresIn: 900,
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            user: {
              id: 'stu-1',
              role: 'STUDENT',
              status: 'ACTIVE',
              loginId: 'STU-7A',
              name: 'Aarav Ranker',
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
      if (url.includes('/api/v1/student/batches')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: isRanker
            ? [
                {
                  id: 'b-ranker',
                  name: 'Ranker JEE 2027',
                  code: 'RNK-7A',
                  type: 'RANKER',
                  examTrack: 'JEE',
                  status: 'ACTIVE',
                  courses: [],
                  teachers: [],
                },
              ]
            : [
                {
                  id: 'b-normal',
                  name: 'Normal JEE 2027',
                  code: 'NRM-7A',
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
      if (url.endsWith('/api/v1/student/planner/weeks') && method === 'GET') {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            todayIst: '2026-11-23',
            currentWeekStartDate: '2026-11-23',
            currentWeekEndDate: '2026-11-29',
            weeks: hasSubmittedCheckIn
              ? [
                  {
                    id: 'ci-1',
                    weekStartDate: '2026-11-23',
                    weekEndDate: '2026-11-29',
                    goalText: 'Solve 100 Electrochemistry PYQs',
                    nextTestDate: '2026-11-30',
                    createdAt: new Date().toISOString(),
                  },
                ]
              : [],
          },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/student/planner/check-ins') && method === 'POST') {
        hasSubmittedCheckIn = true;
        return jsonResponse(201, {
          success: true,
          message: 'Created',
          data: mockBundle,
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/student/planner/weeks/2026-11-23') && method === 'GET') {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: mockBundle,
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/student/planner/tasks/task-1') && method === 'PATCH') {
        mockBundle.tasks[0]!.status = 'COMPLETED';
        mockBundle.report.overall.completedMinutes = 60;
        mockBundle.report.overall.completionPercentage = 100;
        mockBundle.liveProgress.overallCompletionPercentage = 100;
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: { task: mockBundle.tasks[0] },
          meta: {},
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
    });

    // 1. Render as non-Ranker student: Planner nav link is NOT visible
    const { unmount } = renderWithRouter('/student/courses');
    expect(
      await screen.findByRole('button', { name: 'Account menu for Aarav Ranker' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Planner' })).not.toBeInTheDocument();
    unmount();

    // 2. Render as Ranker student: Planner nav link IS visible
    isRanker = true;
    renderWithRouter('/student/planner');
    expect(await screen.findByRole('link', { name: 'Planner' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /Weekly Study Planner/i })).toBeInTheDocument();

    // 3. Fill & submit weekly check-in
    fireEvent.change(screen.getByPlaceholderText(/Topic 1 \(e\.g\. Electrochemistry\)/i), {
      target: { value: 'Electrochemistry' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Complete 150 JEE Advanced PYQs/i), {
      target: { value: 'Solve 100 Electrochemistry PYQs' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit weekly check-in & generate plan/i }));

    // 4. Verify generated plan and live progress appear
    expect((await screen.findAllByText(/Marked weak: extra practice time/i)).length).toBeGreaterThan(0);
    expect(screen.getByTestId('overall-completion-pct')).toHaveTextContent('0%');

    // 5. Mark task as COMPLETED
    fireEvent.click(screen.getByRole('button', { name: 'Complete' }));
    expect(await screen.findByText(/Study task updated\./i)).toBeInTheDocument();
    expect(screen.getByTestId('overall-completion-pct')).toHaveTextContent('100%');
  });

  it('2. Teacher views Ranker candidates and recommends a student with a required note; Admin sees recommendation and approves it', async () => {
    let currentRole: 'TEACHER' | 'ADMIN' = 'TEACHER';
    let recommendationStatus: 'PENDING' | 'APPROVED' = 'PENDING';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.endsWith('/api/v1/auth/refresh')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            accessToken: 'staff-token',
            accessTokenExpiresIn: 900,
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            user: {
              id: currentRole === 'TEACHER' ? 'tch-1' : 'adm-1',
              role: currentRole,
              status: 'ACTIVE',
              loginId: currentRole === 'TEACHER' ? 'TCH-01' : 'ADM-01',
              name: currentRole === 'TEACHER' ? 'Dr. Verma' : 'Admin User',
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
              id: 'b-1',
              name: 'Normal JEE 2027',
              code: 'NRM-7A',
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
      if (url.includes('/api/v1/admin/batches')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [],
          meta: { total: 0 },
        });
      }
      if (url.includes('/api/v1/ranker/candidates')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            candidates: [
              {
                studentUserId: 'stu-normal-1',
                studentName: 'Priya Sharma',
                studentLoginId: 'STU-N01',
                averagePercentage: 91.5,
                publishedResultCount: 4,
                isInRankerBatch: false,
                batches: [
                  {
                    id: 'b-1',
                    name: 'Normal JEE 2027',
                    code: 'NRM-7A',
                    type: 'NORMAL',
                    examTrack: 'JEE',
                  },
                ],
                recommendations: [],
              },
            ],
          },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/teacher/ranker/recommendations') && method === 'POST') {
        return jsonResponse(201, {
          success: true,
          message: 'Created',
          data: {
            recommendation: {
              id: 'rec-1',
              studentUserId: 'stu-normal-1',
              teacherUserId: 'tch-1',
              batchId: 'b-1',
              note: 'Top scorer in offline mock exams.',
              averagePercentage: 91.5,
              publishedResultCount: 4,
              status: 'PENDING',
              decidedByUserId: null,
              decidedAt: null,
              decisionNote: null,
              createdAt: new Date().toISOString(),
              student: { id: 'stu-normal-1', name: 'Priya Sharma', loginId: 'STU-N01' },
              teacher: { id: 'tch-1', name: 'Dr. Verma', loginId: 'TCH-01' },
              batch: { id: 'b-1', name: 'Normal JEE 2027', code: 'NRM-7A', type: 'NORMAL' },
              decidedBy: null,
            },
          },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/ranker/recommendations') && method === 'GET') {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            recommendations: [
              {
                id: 'rec-1',
                studentUserId: 'stu-normal-1',
                teacherUserId: 'tch-1',
                batchId: 'b-1',
                note: 'Top scorer in offline mock exams.',
                averagePercentage: 91.5,
                publishedResultCount: 4,
                status: recommendationStatus,
                decidedByUserId: null,
                decidedAt: null,
                decisionNote: null,
                createdAt: new Date().toISOString(),
                student: { id: 'stu-normal-1', name: 'Priya Sharma', loginId: 'STU-N01' },
                teacher: { id: 'tch-1', name: 'Dr. Verma', loginId: 'TCH-01' },
                batch: { id: 'b-1', name: 'Normal JEE 2027', code: 'NRM-7A', type: 'NORMAL' },
                decidedBy: null,
              },
            ],
          },
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/admin/ranker/recommendations/rec-1/decision') && method === 'PATCH') {
        recommendationStatus = 'APPROVED';
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            recommendation: {
              id: 'rec-1',
              studentUserId: 'stu-normal-1',
              teacherUserId: 'tch-1',
              batchId: 'b-1',
              note: 'Top scorer in offline mock exams.',
              averagePercentage: 91.5,
              publishedResultCount: 4,
              status: 'APPROVED',
              decidedByUserId: 'adm-1',
              decidedAt: new Date().toISOString(),
              decisionNote: 'Approved for Ranker Batch',
              createdAt: new Date().toISOString(),
              student: { id: 'stu-normal-1', name: 'Priya Sharma', loginId: 'STU-N01' },
              teacher: { id: 'tch-1', name: 'Dr. Verma', loginId: 'TCH-01' },
              batch: { id: 'b-1', name: 'Normal JEE 2027', code: 'NRM-7A', type: 'NORMAL' },
              decidedBy: { id: 'adm-1', name: 'Admin User', loginId: 'ADM-01' },
            },
          },
          meta: {},
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
    });

    // 1. Teacher views My Batches -> sees Ranker Candidates section -> recommends Priya Sharma
    const { unmount } = renderWithRouter('/teacher/batches');
    expect((await screen.findAllByText(/91\.5%/)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Recommend for Ranker/i }));
    fireEvent.change(
      screen.getByPlaceholderText(/Explain why this student is ready for the Ranker Batch/i),
      { target: { value: 'Top scorer in offline mock exams.' } },
    );
    fireEvent.click(screen.getByRole('button', { name: /Submit recommendation/i }));
    expect(
      await screen.findByText(/Recommendation submitted for Priya Sharma \(STU-N01\)\./i),
    ).toBeInTheDocument();
    unmount();

    // 2. Admin views Batches -> sees recommendation and approves it
    currentRole = 'ADMIN';
    setAccessToken(null);
    renderWithRouter('/admin/batches');
    expect((await screen.findAllByText(/Top scorer in offline mock exams\./i)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(
      await screen.findByText(/Recommendation for Priya Sharma marked APPROVED\./i),
    ).toBeInTheDocument();
  });
});
