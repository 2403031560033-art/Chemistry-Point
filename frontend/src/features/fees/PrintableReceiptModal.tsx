import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import type { FeeReceiptDto } from '../../lib/api/types';
import { cacheInstituteName, DEFAULT_INSTITUTE_NAME } from '../../lib/brand/useInstituteBrand';

export function formatPaiseAsRupees(paise: number): string {
  const rupees = (paise / 100).toFixed(2);
  return `₹${rupees} (${paise} paise)`;
}

interface Props {
  receiptId: string;
  onClose: () => void;
}

export function PrintableReceiptModal({ receiptId, onClose }: Props) {
  const receiptQuery = useQuery({
    queryKey: ['fees', 'receipt', receiptId],
    queryFn: async () => {
      const { data } = await apiRequest<FeeReceiptDto>(`/fees/receipts/${receiptId}`);
      return data;
    },
  });

  const r = receiptQuery.data;
  const instituteName = r?.institute?.instituteName ?? DEFAULT_INSTITUTE_NAME;

  useEffect(() => {
    if (r?.institute?.instituteName) {
      cacheInstituteName(r.institute.instituteName);
    }
  }, [r?.institute?.instituteName]);

  return (
    <div
      role="dialog"
      aria-label="Fee Receipt"
      className="printable-receipt-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="printable-receipt-sheet max-h-[92vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6 text-brand-text shadow-xl">
        {receiptQuery.isLoading || !r ? (
          <p className="text-sm text-brand-muted">Loading receipt…</p>
        ) : (
          <>
            <div className="flex items-start gap-4 border-b-2 border-brand-brown pb-4">
              <div className="shrink-0 p-2">
                <img
                  src="/brand/logo-black.png"
                  alt={`${instituteName} logo`}
                  width={54}
                  height={56}
                  className="h-14 w-auto object-contain"
                />
              </div>
              <div className="min-w-0 flex-1 text-left">
                <h2 className="text-xl font-bold text-brand-brown">
                  {instituteName}
                </h2>
                <p className="mt-1 text-xs text-brand-text">
                  {r.institute?.address ??
                    'Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi'}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-brand-muted">
                  Phone: {r.institute?.phone1 ?? '9336366995'}
                  {r.institute?.phone2 ? `, ${r.institute.phone2}` : ''}
                </p>
                {r.institute?.gstNumber ? (
                  <p className="mt-0.5 text-xs font-bold text-brand-brown">
                    GST Number: {r.institute.gstNumber}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase text-brand-muted">Receipt Number</p>
                <p className="text-base font-bold text-brand-brown">{r.receiptNumber}</p>
              </div>
              <div className="text-right">
                <span
                  className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${
                    r.status === 'REVERSED'
                      ? 'bg-brand-error/15 text-brand-error'
                      : 'bg-brand-success/15 text-brand-success'
                  }`}
                >
                  {r.status}
                </span>
                <p className="mt-1 text-xs text-brand-muted">Date: {r.paymentDate}</p>
              </div>
            </div>

            {r.status === 'REVERSED' ? (
              <div className="rounded-xl border border-brand-error/30 bg-brand-error/10 p-3 text-xs font-semibold text-brand-error">
                REVERSED RECEIPT — Reason: {r.reversalReason ?? 'Payment reversed by Admin'}
              </div>
            ) : null}

            <div className="space-y-2 rounded-xl border border-brand-border bg-brand-beige/30 p-4 text-xs">
              <div className="flex justify-between">
                <span className="font-semibold text-brand-muted">Student:</span>
                <span className="font-bold text-brand-brown">
                  {r.studentName} ({r.studentLoginId})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-semibold text-brand-muted">Course:</span>
                <span className="font-semibold text-brand-text">{r.courseTitle}</span>
              </div>
              <div className="flex justify-between">
                <span className="font-semibold text-brand-muted">Amount Paid:</span>
                <span className="text-sm font-bold text-brand-brown">
                  {formatPaiseAsRupees(r.amountPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-semibold text-brand-muted">Payment Method:</span>
                <span className="font-semibold text-brand-text">{r.method}</span>
              </div>
              {r.reference ? (
                <div className="flex justify-between">
                  <span className="font-semibold text-brand-muted">Reference:</span>
                  <span className="font-semibold text-brand-text">{r.reference}</span>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-brand-border pt-2">
                <span className="font-semibold text-brand-muted">Balance After Payment:</span>
                <span className="font-bold text-brand-brown">
                  {formatPaiseAsRupees(r.balanceAfterPaise)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-semibold text-brand-muted">Received By:</span>
                <span className="font-semibold text-brand-text">
                  {r.receivedByName} ({r.receivedByLoginId} • {r.receivedByRole})
                </span>
              </div>
            </div>

            <div className="no-print flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-white hover:bg-brand-brown-hover"
              >
                Print / Save PDF
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-xs font-semibold"
              >
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
