import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import { CompactBatchChips } from '../../components/ui/ActionMenu';
import {
  ApiClientError,
  type CourseFeePlanItemDto,
  type FeeAccountDto,
  type FeeFollowUpListsDto,
  type FeeStudentCandidateDto,
  type PaymentMethod,
} from '../../lib/api/types';
import { formatPaiseAsRupees, PrintableReceiptModal } from './PrintableReceiptModal';

interface Props {
  mode: 'admin' | 'manager';
}

function todayIstDefault(): string {
  const ist = new Date(Date.now() + 330 * 60_000);
  return ist.toISOString().slice(0, 10);
}

export function StaffFeesPage({ mode }: Props) {
  const queryClient = useQueryClient();
  const isAdmin = mode === 'admin';

  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [paymentAccount, setPaymentAccount] = useState<FeeAccountDto | null>(null);
  const [activeReceiptId, setActiveReceiptId] = useState<string | null>(null);
  const [showCreateAccount, setShowCreateAccount] = useState(false);

  // Admin: Course fee plan form state
  const [planCourseId, setPlanCourseId] = useState('');
  const [planTotalPaise, setPlanTotalPaise] = useState('1200000');
  const [planInstalments, setPlanInstalments] = useState('3');
  const [planDueDay, setPlanDueDay] = useState('10');

  // Admin: Create student fee account form state
  const [newStuId, setNewStuId] = useState('');
  const [newCourseId, setNewCourseId] = useState('');
  const [newStartMonth, setNewStartMonth] = useState('2026-04');

  // Admin & Manager: Record payment form state
  const [payAmountPaise, setPayAmountPaise] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('UPI');
  const [payDate, setPayDate] = useState(todayIstDefault);
  const [payRef, setPayRef] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payIdemKey, setPayIdemKey] = useState('');

  // Admin: Reversal modal state
  const [reversingPaymentId, setReversingPaymentId] = useState<string | null>(null);
  const [reversalReason, setReversalReason] = useState('');

  const plansQuery = useQuery({
    queryKey: ['fees', 'plans'],
    queryFn: async () => {
      const { data } = await apiRequest<CourseFeePlanItemDto[]>('/fees/plans');
      return data;
    },
  });

  const studentsQuery = useQuery({
    queryKey: ['fees', 'students'],
    queryFn: async () => {
      const { data } = await apiRequest<FeeStudentCandidateDto[]>('/fees/students');
      return data;
    },
  });

  const accountsQuery = useQuery({
    queryKey: ['fees', 'accounts'],
    queryFn: async () => {
      const { data } = await apiRequest<FeeAccountDto[]>('/fees/accounts');
      return data;
    },
  });

  const listsQuery = useQuery({
    queryKey: ['fees', 'lists'],
    queryFn: async () => {
      const { data } = await apiRequest<FeeFollowUpListsDto>('/fees/lists');
      return data;
    },
  });

  const detailQuery = useQuery({
    queryKey: ['fees', 'accounts', selectedAccountId],
    enabled: Boolean(selectedAccountId),
    queryFn: async () => {
      const { data } = await apiRequest<FeeAccountDto>(`/fees/accounts/${selectedAccountId}`);
      return data;
    },
  });

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['fees'] });
  };

  const savePlanMutation = useMutation({
    mutationFn: async () => {
      return apiRequest(`/admin/courses/${planCourseId}/fee-plan`, {
        method: 'PUT',
        body: {
          totalFeePaise: Number(planTotalPaise),
          instalmentCount: Number(planInstalments),
          dueDayOfMonth: Number(planDueDay),
        },
      });
    },
    onSuccess: () => {
      setBanner({ kind: 'success', text: 'Course fee plan saved.' });
      refreshAll();
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to save fee plan.',
      });
    },
  });

  const createAccountMutation = useMutation({
    mutationFn: async () => {
      return apiRequest<FeeAccountDto>('/admin/fees/accounts', {
        method: 'POST',
        body: {
          studentUserId: newStuId,
          courseId: newCourseId,
          startMonth: newStartMonth,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Fee account created for ${data.student.name} (${data.course.title}).`,
      });
      setShowCreateAccount(false);
      refreshAll();
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to create fee account.',
      });
    },
  });

  const recordPaymentMutation = useMutation({
    mutationFn: async () => {
      if (!paymentAccount) throw new Error('No fee account selected.');
      return apiRequest<{
        replayed: boolean;
        paymentEntryId: string;
        receipt: { id: string; receiptNumber: string } | null;
        account: FeeAccountDto;
      }>(`/fees/accounts/${paymentAccount.id}/payments`, {
        method: 'POST',
        body: {
          amountPaise: Number(payAmountPaise),
          method: payMethod,
          paymentDate: payDate,
          reference: payRef.trim() || null,
          note: payNote.trim() || null,
          idempotencyKey: payIdemKey || `ui-${Date.now()}`,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({
        kind: 'success',
        text: `Payment recorded. Receipt ${data.receipt?.receiptNumber ?? ''} issued.`,
      });
      setPaymentAccount(null);
      setPayAmountPaise('');
      setPayRef('');
      setPayNote('');
      if (data.receipt?.id) {
        setActiveReceiptId(data.receipt.id);
      }
      refreshAll();
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to record payment.',
      });
    },
  });

  const reversePaymentMutation = useMutation({
    mutationFn: async () => {
      if (!reversingPaymentId) throw new Error('No payment selected.');
      return apiRequest<FeeAccountDto>(`/admin/fees/payments/${reversingPaymentId}/reverse`, {
        method: 'POST',
        body: { reason: reversalReason.trim() },
      });
    },
    onSuccess: () => {
      setBanner({
        kind: 'success',
        text: 'Payment reversed and receipt marked REVERSED.',
      });
      setReversingPaymentId(null);
      setReversalReason('');
      refreshAll();
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Failed to reverse payment.',
      });
    },
  });

  const selectedCandidate = (studentsQuery.data ?? []).find((s) => s.id === newStuId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-brown">
            Fees, Manual Payments & Receipts
          </h1>
          <p className="mt-1 text-sm text-brand-muted">
            {isAdmin
              ? 'Manage course fee plans, create student fee accounts, record payments, issue sequential FY receipts, and reverse payments.'
              : 'View student fee accounts, upcoming & overdue lists, record payments, and print receipts.'}
          </p>
        </div>
        {isAdmin ? (
          <button
            type="button"
            onClick={() => setShowCreateAccount(true)}
            className="rounded-xl bg-brand-brown px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-brand-brown-hover"
          >
            + Create Student Fee Account
          </button>
        ) : null}
      </div>

      {banner ? (
        <div
          role={banner.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm font-medium ${
            banner.kind === 'success'
              ? 'border-brand-success/30 bg-brand-success/10 text-brand-success'
              : 'border-brand-error/30 bg-brand-error/10 text-brand-error'
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      {/* Admin-only Course Fee Plan Setup */}
      {isAdmin ? (
        <section className="space-y-4 rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <h2 className="text-base font-bold text-brand-brown">Course Fee Plans (Admin Only)</h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              savePlanMutation.mutate();
            }}
            className="grid gap-3 sm:grid-cols-5"
          >
            <div className="sm:col-span-2">
              <label htmlFor="plan-course" className="block text-xs font-bold text-brand-text">
                Course
              </label>
              <select
                id="plan-course"
                required
                value={planCourseId}
                onChange={(e) => setPlanCourseId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
              >
                <option value="">Select course…</option>
                {(plansQuery.data ?? []).map((p) => (
                  <option key={p.courseId} value={p.courseId}>
                    {p.courseTitle} ({p.subject.name})
                    {p.feePlan ? ` — ${formatPaiseAsRupees(p.feePlan.totalFeePaise)}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="plan-total-paise" className="block text-xs font-bold text-brand-text">
                Total Fee (in paise)
              </label>
              <input
                id="plan-total-paise"
                type="number"
                min={1}
                required
                value={planTotalPaise}
                onChange={(e) => setPlanTotalPaise(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="plan-instalments" className="block text-xs font-bold text-brand-text">
                Monthly Instalments
              </label>
              <input
                id="plan-instalments"
                type="number"
                min={1}
                max={60}
                required
                value={planInstalments}
                onChange={(e) => setPlanInstalments(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="plan-due-day" className="block text-xs font-bold text-brand-text">
                Due Day (1–28)
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  id="plan-due-day"
                  type="number"
                  min={1}
                  max={28}
                  required
                  value={planDueDay}
                  onChange={(e) => setPlanDueDay(e.target.value)}
                  className="w-20 rounded-xl border border-brand-border bg-white px-2.5 py-2 text-xs"
                />
                <button
                  type="submit"
                  disabled={savePlanMutation.isPending}
                  className="rounded-xl bg-brand-blue px-3.5 py-2 text-xs font-bold text-brand-text hover:bg-brand-blue-dark"
                >
                  Save Plan
                </button>
              </div>
            </div>
          </form>
        </section>
      ) : null}

      {/* Student Fee Accounts Table */}
      <section className="space-y-3 rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
        <h2 className="text-base font-bold text-brand-brown">Student Fee Accounts</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-brand-border bg-brand-beige/60 font-bold uppercase text-brand-muted">
              <tr>
                <th className="px-3 py-2.5">Student & Phone</th>
                <th className="px-3 py-2.5">Course & Batch</th>
                <th className="px-3 py-2.5">Total Fee</th>
                <th className="px-3 py-2.5">Paid</th>
                <th className="px-3 py-2.5">Outstanding</th>
                <th className="px-3 py-2.5">Next Due</th>
                <th className="px-3 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-border bg-white">
              {accountsQuery.isLoading ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-brand-muted">
                    Loading fee accounts…
                  </td>
                </tr>
              ) : (accountsQuery.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-brand-muted">
                    No student fee accounts created yet.
                  </td>
                </tr>
              ) : (
                (accountsQuery.data ?? []).map((acc) => (
                  <tr key={acc.id}>
                    <td className="px-3 py-2.5">
                      <p className="font-bold text-brand-brown">
                        {acc.student.name} ({acc.student.loginId})
                      </p>
                      <p className="text-brand-muted">Phone: {acc.student.phone ?? '—'}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-brand-text">{acc.course.title}</p>
                      <div className="mt-1">
                        <CompactBatchChips
                          personName={acc.student.name}
                          batches={acc.student.batches.map((b) => ({
                            id: b.id,
                            name: b.name,
                            code: b.code,
                          }))}
                          emptyLabel="—"
                        />
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-semibold">
                      {formatPaiseAsRupees(acc.totalFeePaise)}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-brand-success">
                      {formatPaiseAsRupees(acc.paidPaise)}
                    </td>
                    <td className="px-3 py-2.5 font-bold text-brand-brown">
                      {formatPaiseAsRupees(acc.outstandingPaise)}
                    </td>
                    <td className="px-3 py-2.5">{acc.nextDueDate ?? 'All Paid'}</td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        {acc.outstandingPaise > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPaymentAccount(acc);
                              const nextInst = acc.instalments.find((i) => i.unpaidPaise > 0);
                              setPayAmountPaise(
                                String(nextInst ? nextInst.unpaidPaise : acc.outstandingPaise),
                              );
                              setPayIdemKey(`idem-${acc.id}-${Date.now()}`);
                            }}
                            className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-3.5 py-2 text-xs font-bold text-white transition hover:bg-brand-brown-hover"
                          >
                            Record Payment
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => setSelectedAccountId(acc.id)}
                          className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-3.5 py-2 text-xs font-semibold transition hover:bg-brand-beige"
                        >
                          Ledger & Receipts
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Due in Next 7 Days & Overdue Lists */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-3 rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <h2 className="text-sm font-bold text-brand-brown">
            Due in Next 7 Days ({listsQuery.data?.dueInNext7Days.length ?? 0})
          </h2>
          {(listsQuery.data?.dueInNext7Days ?? []).length === 0 ? (
            <p className="text-xs text-brand-muted">No instalments due in the next 7 days.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {(listsQuery.data?.dueInNext7Days ?? []).map((item) => (
                <li
                  key={item.instalmentId}
                  className="rounded-xl border border-brand-border bg-white p-3"
                >
                  <div className="flex justify-between font-bold text-brand-brown">
                    <span>
                      {item.student.name} ({item.student.loginId})
                    </span>
                    <span>{formatPaiseAsRupees(item.unpaidPaise)}</span>
                  </div>
                  <p className="mt-0.5 text-brand-muted">
                    {item.course.title} • Due: {item.dueDate} • Phone: {item.student.phone ?? '—'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-3 rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <h2 className="text-sm font-bold text-brand-error">
            Overdue Instalments ({listsQuery.data?.overdue.length ?? 0})
          </h2>
          {(listsQuery.data?.overdue ?? []).length === 0 ? (
            <p className="text-xs text-brand-muted">No overdue instalments.</p>
          ) : (
            <ul className="space-y-2 text-xs">
              {(listsQuery.data?.overdue ?? []).map((item) => (
                <li
                  key={item.instalmentId}
                  className="rounded-xl border border-brand-error/30 bg-brand-error/5 p-3"
                >
                  <div className="flex justify-between font-bold text-brand-brown">
                    <span>
                      {item.student.name} ({item.student.loginId})
                    </span>
                    <span className="text-brand-error">
                      {formatPaiseAsRupees(item.unpaidPaise)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-brand-muted">
                    {item.course.title} • Due: {item.dueDate} ({item.daysOverdue}d overdue) • Phone:{' '}
                    {item.student.phone ?? '—'}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Selected Fee Account Detail Drawer (Instalments, Ledger, Receipts & Reversal) */}
      {selectedAccountId && detailQuery.data ? (
        <section className="space-y-4 rounded-2xl border-2 border-brand-brown bg-brand-surface p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-brand-brown">
                Payment History & Receipts — {detailQuery.data.student.name} (
                {detailQuery.data.student.loginId})
              </h2>
              <p className="text-xs text-brand-muted">
                {detailQuery.data.course.title} • Total:{' '}
                {formatPaiseAsRupees(detailQuery.data.totalFeePaise)} • Paid:{' '}
                {formatPaiseAsRupees(detailQuery.data.paidPaise)} • Outstanding:{' '}
                {formatPaiseAsRupees(detailQuery.data.outstandingPaise)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedAccountId(null)}
              className="rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs font-semibold"
            >
              Close
            </button>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {/* Instalments */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase text-brand-muted">Instalment Schedule</h3>
              {detailQuery.data.instalments.map((inst) => (
                <div
                  key={inst.id}
                  className="flex items-center justify-between rounded-xl border border-brand-border bg-white p-3 text-xs"
                >
                  <div>
                    <p className="font-bold text-brand-brown">
                      Instalment #{inst.instalmentNumber} — Due {inst.dueDate}
                    </p>
                    <p className="text-brand-muted">
                      Paid: {formatPaiseAsRupees(inst.paidPaise)} /{' '}
                      {formatPaiseAsRupees(inst.amountPaise)}
                    </p>
                  </div>
                  <span className="rounded-full bg-brand-beige px-2.5 py-0.5 font-bold text-brand-brown">
                    {inst.status}
                  </span>
                </div>
              ))}
            </div>

            {/* Payment History & Receipts */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase text-brand-muted">
                Payment History & Receipts
              </h3>
              {detailQuery.data.ledgerEntries.length === 0 ? (
                <p className="text-xs text-brand-muted">No payments recorded yet.</p>
              ) : (
                detailQuery.data.ledgerEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="space-y-1.5 rounded-xl border border-brand-border bg-white p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-brand-brown">
                        {entry.kind} • {formatPaiseAsRupees(entry.amountPaise)} ({entry.method})
                      </span>
                      <span className="text-brand-muted">{entry.paymentDate}</span>
                    </div>
                    <p className="text-[11px] text-brand-muted">
                      Actor: {entry.actorName} ({entry.actorLoginId} • {entry.actorRole})
                      {entry.receipt ? ` • Receipt: ${entry.receipt.receiptNumber}` : ''}
                    </p>
                    {entry.reversalReason ? (
                      <p className="text-[11px] font-semibold text-brand-error">
                        Reason: {entry.reversalReason}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {entry.receipt ? (
                        <button
                          type="button"
                          onClick={() => setActiveReceiptId(entry.receipt!.id)}
                          className="rounded-lg border border-brand-border bg-brand-beige/40 px-2.5 py-1 text-[11px] font-bold text-brand-brown"
                        >
                          View / Print Receipt ({entry.receipt.status})
                        </button>
                      ) : null}
                      {isAdmin && entry.kind === 'PAYMENT' && !entry.isReversed ? (
                        <button
                          type="button"
                          onClick={() => {
                            setReversingPaymentId(entry.id);
                            setReversalReason('');
                          }}
                          className="rounded-lg border border-brand-error/40 bg-brand-error/10 px-2.5 py-1 text-[11px] font-bold text-brand-error"
                        >
                          Reverse Payment
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      ) : null}

      {/* Admin-only Create Student Fee Account Modal */}
      {isAdmin && showCreateAccount ? (
        <div
          role="dialog"
          aria-label="Create Student Fee Account"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createAccountMutation.mutate();
            }}
            className="w-full max-w-md space-y-4 rounded-2xl bg-brand-surface p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-brand-brown">Create Student Fee Account</h2>
            <div>
              <label htmlFor="fa-student" className="block text-xs font-bold text-brand-text">
                Student
              </label>
              <select
                id="fa-student"
                required
                value={newStuId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setNewStuId(sid);
                  const cand = (studentsQuery.data ?? []).find((s) => s.id === sid);
                  setNewCourseId(cand?.suggestedCourses[0]?.courseId ?? '');
                }}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
              >
                <option value="">Select student…</option>
                {(studentsQuery.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.loginId})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fa-course" className="block text-xs font-bold text-brand-text">
                Course (Suggested from Active Non-Ranker Enrolments)
              </label>
              <select
                id="fa-course"
                required
                value={newCourseId}
                onChange={(e) => setNewCourseId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
              >
                <option value="">Select course…</option>
                {(selectedCandidate?.suggestedCourses ?? []).map((c) => (
                  <option key={c.courseId} value={c.courseId}>
                    {c.courseTitle} — Batch {c.batchCode}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="fa-start-month" className="block text-xs font-bold text-brand-text">
                Start Month (YYYY-MM)
              </label>
              <input
                id="fa-start-month"
                required
                value={newStartMonth}
                onChange={(e) => setNewStartMonth(e.target.value)}
                placeholder="2026-04"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateAccount(false)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={createAccountMutation.isPending}
                className="rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-white"
              >
                {createAccountMutation.isPending ? 'Creating…' : 'Create Fee Account'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Record Payment Modal (Admin & Manager) */}
      {paymentAccount ? (
        <div
          role="dialog"
          aria-label="Record Fee Payment"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              recordPaymentMutation.mutate();
            }}
            className="w-full max-w-md space-y-4 rounded-2xl bg-brand-surface p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-brand-brown">
              Record Payment — {paymentAccount.student.name}
            </h2>
            <p className="text-xs text-brand-muted">
              {paymentAccount.course.title} • Outstanding:{' '}
              {formatPaiseAsRupees(paymentAccount.outstandingPaise)}
            </p>
            <div>
              <label htmlFor="pay-amount-paise" className="block text-xs font-bold text-brand-text">
                Amount (in paise)
              </label>
              <input
                id="pay-amount-paise"
                type="number"
                min={1}
                max={paymentAccount.outstandingPaise}
                required
                value={payAmountPaise}
                onChange={(e) => setPayAmountPaise(e.target.value)}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs font-bold"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="pay-method" className="block text-xs font-bold text-brand-text">
                  Payment Method
                </label>
                <select
                  id="pay-method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
                >
                  <option value="CASH">CASH</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">BANK_TRANSFER</option>
                  <option value="CHEQUE">CHEQUE</option>
                </select>
              </div>
              <div>
                <label htmlFor="pay-date" className="block text-xs font-bold text-brand-text">
                  Payment Date (IST)
                </label>
                <input
                  id="pay-date"
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label htmlFor="pay-ref" className="block text-xs font-bold text-brand-text">
                Reference (Optional)
              </label>
              <input
                id="pay-ref"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="UTR / Cheque # / Receipt note"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPaymentAccount(null)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={recordPaymentMutation.isPending}
                className="rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-white"
              >
                {recordPaymentMutation.isPending ? 'Recording…' : 'Confirm Payment'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Admin-only Reversal Modal */}
      {isAdmin && reversingPaymentId ? (
        <div
          role="dialog"
          aria-label="Reverse Fee Payment"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              reversePaymentMutation.mutate();
            }}
            className="w-full max-w-md space-y-4 rounded-2xl bg-brand-surface p-6 shadow-xl"
          >
            <h2 className="text-lg font-bold text-brand-error">Reverse Payment (Admin Only)</h2>
            <div>
              <label htmlFor="rev-reason" className="block text-xs font-bold text-brand-text">
                Mandatory Reversal Reason
              </label>
              <textarea
                id="rev-reason"
                rows={3}
                required
                value={reversalReason}
                onChange={(e) => setReversalReason(e.target.value)}
                placeholder="Explain why this payment is being reversed…"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReversingPaymentId(null)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={reversePaymentMutation.isPending}
                className="rounded-xl bg-brand-error px-4 py-2 text-xs font-bold text-white"
              >
                {reversePaymentMutation.isPending ? 'Reversing…' : 'Confirm Reversal'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {activeReceiptId ? (
        <PrintableReceiptModal
          receiptId={activeReceiptId}
          onClose={() => setActiveReceiptId(null)}
        />
      ) : null}
    </div>
  );
}
