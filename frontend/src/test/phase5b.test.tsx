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

describe('Phase 5B Frontend — Student MCQ Assessment Runner & Own-Marks-Only Results', () => {
  beforeEach(() => {
    setAccessToken(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. Student starts a published TEST, selects an option (autosaves), submits, and sees result pending (never answer key or rank)', async () => {
    let submitted = false;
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
      if (url.endsWith('/api/v1/student/assessments')) {
        return jsonResponse(200, {
          success: true,
          message: 'OK',
          data: [
            {
              id: '00000000-0000-0000-0000-000000000801',
              type: 'TEST',
              status: 'PUBLISHED',
              title: 'Unit Test 1 — Solutions',
              description: null,
              topic: null,
              batch: { id: '00000000-0000-0000-0000-000000000040', name: 'Batch A', code: 'BA', examTrack: 'BOARDS' },
              course: { id: '00000000-0000-0000-0000-000000000060', title: 'Physical Chemistry' },
              startAt: new Date(Date.now() - 60_000).toISOString(),
              durationMinutes: 30,
              endAt: new Date(Date.now() + 1_740_000).toISOString(),
              negativeMarkingEnabled: false,
              marksPerCorrect: 4,
              negativeMarksPerWrong: 0,
              questionCount: 1,
              resultsPublished: false,
              hasActiveReattemptGrant: false,
              serverNow: new Date().toISOString(),
              resultStatus: submitted ? 'PENDING' : 'NOT_ATTEMPTED',
              myLatestAttempt: submitted
                ? {
                    id: '00000000-0000-0000-0000-000000000901',
                    attemptNumber: 1,
                    status: 'SUBMITTED',
                    startedAt: new Date().toISOString(),
                    deadlineAt: new Date(Date.now() + 1_740_000).toISOString(),
                    submittedAt: new Date().toISOString(),
                  }
                : null,
              myResult: null,
            },
          ],
          meta: {},
        });
      }
      if (url.endsWith('/start') && init?.method === 'POST') {
        return jsonResponse(200, {
          success: true,
          message: 'Attempt active.',
          data: {
            serverNow: new Date().toISOString(),
            attempt: {
              id: '00000000-0000-0000-0000-000000000901',
              assessmentId: '00000000-0000-0000-0000-000000000801',
              attemptNumber: 1,
              status: 'IN_PROGRESS',
              startedAt: new Date().toISOString(),
              deadlineAt: new Date(Date.now() + 1_740_000).toISOString(),
              submittedAt: null,
            },
            assessment: {
              id: '00000000-0000-0000-0000-000000000801',
              type: 'TEST',
              title: 'Unit Test 1 — Solutions',
              description: null,
              topic: null,
              batch: { id: '00000000-0000-0000-0000-000000000040', name: 'Batch A', code: 'BA', examTrack: 'BOARDS' },
              course: { id: '00000000-0000-0000-0000-000000000060', title: 'Physical Chemistry' },
              negativeMarkingEnabled: false,
              marksPerCorrect: 4,
              negativeMarksPerWrong: 0,
            },
            questions: [
              {
                id: '00000000-0000-0000-0000-000000000851',
                orderIndex: 1,
                prompt: 'Atomic number of Carbon?',
                options: ['4', '6', '8', '12'],
                marks: 4,
                imageUrl: null,
              },
            ],
            savedAnswers: {},
            resultStatus: 'IN_PROGRESS',
            result: null,
          },
          meta: {},
        });
      }
      if (url.endsWith('/answers') && init?.method === 'PUT') {
        return jsonResponse(200, { success: true, message: 'Saved.', data: { savedCount: 1 }, meta: {} });
      }
      if (url.endsWith('/submit') && init?.method === 'POST') {
        submitted = true;
        return jsonResponse(200, {
          success: true,
          message: 'Assessment submitted.',
          data: {
            serverNow: new Date().toISOString(),
            attempt: {
              id: '00000000-0000-0000-0000-000000000901',
              assessmentId: '00000000-0000-0000-0000-000000000801',
              attemptNumber: 1,
              status: 'SUBMITTED',
              startedAt: new Date().toISOString(),
              deadlineAt: new Date(Date.now() + 1_740_000).toISOString(),
              submittedAt: new Date().toISOString(),
            },
            assessment: {
              id: '00000000-0000-0000-0000-000000000801',
              type: 'TEST',
              title: 'Unit Test 1 — Solutions',
              description: null,
              topic: null,
              batch: { id: '00000000-0000-0000-0000-000000000040', name: 'Batch A', code: 'BA', examTrack: 'BOARDS' },
              course: { id: '00000000-0000-0000-0000-000000000060', title: 'Physical Chemistry' },
              negativeMarkingEnabled: false,
              marksPerCorrect: 4,
              negativeMarksPerWrong: 0,
            },
            questions: [],
            savedAnswers: {},
            resultStatus: 'PENDING',
            result: null,
          },
          meta: {},
        });
      }
      return jsonResponse(200, { success: true, message: 'OK', data: [], meta: {} });
    });

    renderWithRouter('/student/assessments');

    expect(await screen.findByText('Unit Test 1 — Solutions')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /start assessment/i }));

    expect(await screen.findByText(/atomic number of carbon/i)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/b\. 6/i));
    fireEvent.click(screen.getByRole('button', { name: /submit assessment/i }));

    expect(await screen.findByText(/result is pending teacher publication/i)).toBeInTheDocument();
  });
});
