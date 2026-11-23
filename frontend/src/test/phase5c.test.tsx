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

describe('Phase 5C Frontend — Subjective Answer Photo Upload & Own Per-Question Marks Breakdown', () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Student sees published subjective test result with per-question marks & teacher comments (never model answer or checklist)', async () => {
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
      if (url.endsWith('/api/v1/student/assessments')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000901',
              type: 'SUBJECTIVE',
              status: 'PUBLISHED',
              title: 'Boards Electrochemistry Subjective',
              description: null,
              topic: null,
              batch: { id: 'b1', name: 'Boards 12', code: 'BRD-12', examTrack: 'BOARDS' },
              course: { id: 'c1', title: 'Boards Chemistry' },
              startAt: new Date(Date.now() - 3_600_000).toISOString(),
              durationMinutes: 60,
              endAt: new Date(Date.now() - 600_000).toISOString(),
              graceMinutes: 15,
              negativeMarkingEnabled: false,
              marksPerCorrect: 5,
              negativeMarksPerWrong: 0,
              questionCount: 1,
              resultsPublished: true,
              hasActiveReattemptGrant: false,
              serverNow: new Date().toISOString(),
              resultStatus: 'PUBLISHED',
              myLatestAttempt: {
                id: '00000000-0000-0000-0000-000000000951',
                attemptNumber: 1,
                status: 'SUBMITTED',
                startedAt: new Date(Date.now() - 3_000_000).toISOString(),
                deadlineAt: new Date(Date.now() + 300_000).toISOString(),
                submittedAt: new Date(Date.now() - 1_200_000).toISOString(),
              },
              myResult: {
                totalMarks: 4,
                maxMarks: 5,
                correctCount: 0,
                wrongCount: 0,
                unattemptedCount: 0,
                negativeMarksDeducted: 0,
                isNotAttempted: false,
              },
            },
          ],
          meta: {},
        });
      }
      if (url.endsWith('/api/v1/student/attempts/00000000-0000-0000-0000-000000000951')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: {
            serverNow: new Date().toISOString(),
            attempt: {
              id: '00000000-0000-0000-0000-000000000951',
              assessmentId: '00000000-0000-0000-0000-000000000901',
              attemptNumber: 1,
              status: 'SUBMITTED',
              startedAt: new Date().toISOString(),
              deadlineAt: new Date().toISOString(),
              submittedAt: new Date().toISOString(),
            },
            assessment: {
              id: '00000000-0000-0000-0000-000000000901',
              type: 'SUBJECTIVE',
              title: 'Boards Electrochemistry Subjective',
              description: null,
              topic: null,
              batch: { id: 'b1', name: 'Boards 12', code: 'BRD-12', examTrack: 'BOARDS' },
              course: { id: 'c1', title: 'Boards Chemistry' },
              negativeMarkingEnabled: false,
              marksPerCorrect: 5,
              negativeMarksPerWrong: 0,
            },
            questions: [],
            savedAnswers: {},
            photos: [],
            resultStatus: 'PUBLISHED',
            result: {
              totalMarks: 4,
              maxMarks: 5,
              correctCount: 0,
              wrongCount: 0,
              unattemptedCount: 0,
              negativeMarksDeducted: 0,
              isNotAttempted: false,
              questionGrades: [
                {
                  questionId: 'q1',
                  orderIndex: 1,
                  prompt: 'Derive the Nernst equation.',
                  maxMarks: 5,
                  marksAwarded: 4,
                  comment: 'Neat derivation, include units next time.',
                },
              ],
            },
          },
          meta: {},
        });
      }
      return jsonResponse(404, { success: false, message: 'Not mocked', code: 'NOT_FOUND', details: [] });
    });

    renderWithRouter('/student/assessments');

    expect(await screen.findByText('Boards Electrochemistry Subjective')).toBeInTheDocument();
    expect(screen.getByText(/Your Score: 4 \/ 5/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /View Per-Question Marks & Comments/i }));

    expect(await screen.findByText(/Derive the Nernst equation\./)).toBeInTheDocument();
    expect(screen.getByText(/Neat derivation, include units next time\./)).toBeInTheDocument();
    expect(screen.queryByText(/Model Answer/i)).not.toBeInTheDocument();
  });
});
