import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import { ApiClientError, type Role } from '../../lib/api/types';

export interface PermanentDeleteTarget {
  id: string;
  loginId: string;
  name: string;
  role: Role;
  endpoint: string; // e.g. `/admin/students/${id}` or `/admin/users/${id}`
}

export function PermanentDeleteModal({
  target,
  onClose,
  onDeleted,
  onArchiveInstead,
}: {
  target: PermanentDeleteTarget;
  onClose: () => void;
  onDeleted: (message: string) => void;
  onArchiveInstead?: () => void;
}) {
  const [confirmLoginId, setConfirmLoginId] = useState('');
  const [reason, setReason] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const { message } = await apiRequest<{
        deletedUserId: string;
        loginId: string;
        name: string;
        role: Role;
      }>(target.endpoint, {
        method: 'DELETE',
        body: {
          confirmLoginId: confirmLoginId.trim(),
          reason: reason.trim(),
        },
      });
      return message;
    },
    onSuccess: (msg) => {
      onDeleted(msg || `Account "${target.loginId}" permanently deleted and ID reserved.`);
    },
    onError: (err) => {
      setErrorText(
        err instanceof ApiClientError
          ? err.message
          : 'Could not permanently delete this account.',
      );
    },
  });

  const isIdMatch =
    confirmLoginId.trim().toLowerCase() === target.loginId.trim().toLowerCase();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="perm-delete-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
    >
      <div className="w-full max-w-lg rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg space-y-4">
        <div>
          <span className="inline-block rounded-full bg-brand-error/15 px-2.5 py-0.5 text-xs font-bold text-brand-error">
            Permanent Delete (For Mistaken Accounts Only)
          </span>
          <h2 id="perm-delete-title" className="mt-1 text-lg font-bold text-brand-brown">
            Permanently delete {target.name} ({target.loginId})?
          </h2>
        </div>

        <div className="rounded-xl border border-brand-border bg-brand-beige/50 p-3.5 text-xs space-y-1.5 text-brand-text">
          <p>
            <strong>Archive vs Permanent Delete:</strong>
          </p>
          <ul className="list-disc pl-4 space-y-1 text-brand-muted">
            <li>
              <strong>Archive (recommended for real students/staff who left):</strong> Immediately blocks login and hides the account from active lists while keeping all fee receipts, attendance, test results, and batch history intact. Restorable anytime.
            </li>
            <li>
              <strong>Permanent Delete (only for accounts created by mistake):</strong> Allowed <em>only</em> if the account has zero fee accounts/payments, attendance, test attempts, enrolments, classes, materials, or planner data. The login ID <strong>{target.loginId}</strong> will remain permanently reserved and can never be reused.
            </li>
          </ul>
        </div>

        {errorText ? (
          <div
            role="alert"
            className="rounded-xl border border-brand-error/40 bg-brand-error/10 px-3.5 py-2.5 text-xs font-semibold text-brand-error space-y-2"
          >
            <p>{errorText}</p>
            {onArchiveInstead ? (
              <button
                type="button"
                onClick={onArchiveInstead}
                className="rounded-lg bg-brand-brown px-3 py-1 text-xs font-bold text-brand-surface"
              >
                Archive this account instead
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-3">
          <div>
            <label
              htmlFor="confirm-delete-login-id"
              className="block text-xs font-semibold text-brand-text"
            >
              Type <span className="font-mono font-bold text-brand-brown">{target.loginId}</span> to confirm
            </label>
            <input
              id="confirm-delete-login-id"
              type="text"
              value={confirmLoginId}
              onChange={(e) => setConfirmLoginId(e.target.value)}
              placeholder={target.loginId}
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
            />
          </div>

          <div>
            <label
              htmlFor="confirm-delete-reason"
              className="block text-xs font-semibold text-brand-text"
            >
              Reason for permanent deletion (required, saved in audit log)
            </label>
            <input
              id="confirm-delete-reason"
              type="text"
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Duplicate account created by mistake"
              className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
            />
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-brand-border bg-white px-4 py-2 text-xs font-semibold text-brand-text"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!isIdMatch || !reason.trim() || deleteMutation.isPending}
            onClick={() => deleteMutation.mutate()}
            className="rounded-xl bg-brand-error px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            {deleteMutation.isPending ? 'Deleting…' : 'Confirm permanent delete'}
          </button>
        </div>
      </div>
    </div>
  );
}
