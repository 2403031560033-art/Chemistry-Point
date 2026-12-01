import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import type { StudentFeesViewDto } from '../../lib/api/types';
import { formatPaiseAsRupees, PrintableReceiptModal } from './PrintableReceiptModal';

export function StudentFeesPage() {
  const [activeReceiptId, setActiveReceiptId] = useState<string | null>(null);

  const feesQuery = useQuery({
    queryKey: ['student', 'fees'],
    queryFn: async () => {
      const { data } = await apiRequest<StudentFeesViewDto>('/student/fees');
      return data;
    },
    refetchInterval: 45_000,
  });

  const data = feesQuery.data;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-brand-brown">My Fees & Receipts</h1>
        <p className="mt-1 text-xs text-brand-muted">
          Your course fee accounts, monthly instalment schedule, payment history, and printable receipts.
        </p>
      </div>

      {/* In-app warnings (5 days before due date, on due date, and while overdue — never blocks access) */}
      {(data?.activeWarnings ?? []).map((w) => (
        <div
          key={w.instalmentId}
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
            w.kind === 'OVERDUE'
              ? 'border-brand-error/30 bg-brand-error/10 text-brand-error'
              : 'border-brand-warning/30 bg-brand-warning/15 text-brand-brown'
          }`}
        >
          {w.message}
        </div>
      ))}

      {feesQuery.isLoading ? (
        <p className="text-xs text-brand-muted">Loading fee details…</p>
      ) : !data || data.accounts.length === 0 ? (
        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 text-xs text-brand-muted">
          No fee accounts are assigned to your profile yet.
        </div>
      ) : (
        <div className="space-y-5">
          {data.accounts.map((acc) => (
            <section
              key={acc.id}
              className="space-y-4 rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-brand-brown">{acc.course.title}</h2>
                  <p className="text-xs text-brand-muted">
                    Next Due Date: {acc.nextDueDate ?? 'All Instalments Paid'}
                  </p>
                </div>
                <div className="text-right text-xs">
                  <p className="font-semibold text-brand-muted">
                    Total: {formatPaiseAsRupees(acc.totalFeePaise)}
                  </p>
                  <p className="font-semibold text-brand-success">
                    Paid: {formatPaiseAsRupees(acc.paidPaise)}
                  </p>
                  <p className="text-sm font-bold text-brand-brown">
                    Outstanding: {formatPaiseAsRupees(acc.outstandingPaise)}
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase text-brand-muted">
                  Instalment Schedule
                </h3>
                {acc.instalments.map((inst) => (
                  <div
                    key={inst.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-border bg-white p-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-brand-brown">
                        Instalment #{inst.instalmentNumber} • Due {inst.dueDate}
                      </p>
                      <p className="break-words text-brand-muted">
                        Paid: {formatPaiseAsRupees(inst.paidPaise)} /{' '}
                        {formatPaiseAsRupees(inst.amountPaise)}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-brand-beige px-2.5 py-0.5 font-bold text-brand-brown">
                      {inst.status}
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase text-brand-muted">
                  Receipts & Payment History
                </h3>
                {acc.receipts.length === 0 ? (
                  <p className="text-xs text-brand-muted">No payments recorded yet.</p>
                ) : (
                  acc.receipts.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-border bg-white p-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-brand-brown">
                          {r.receiptNumber} — {formatPaiseAsRupees(r.amountPaise)} ({r.method})
                        </p>
                        <p className="text-brand-muted">
                          Date: {r.paymentDate} • Status: {r.status}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveReceiptId(r.id)}
                        className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-3.5 py-2 text-xs font-bold text-white transition hover:bg-brand-brown-hover"
                      >
                        View / Print Receipt
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          ))}
        </div>
      )}

      {activeReceiptId ? (
        <PrintableReceiptModal
          receiptId={activeReceiptId}
          onClose={() => setActiveReceiptId(null)}
        />
      ) : null}
    </div>
  );
}
