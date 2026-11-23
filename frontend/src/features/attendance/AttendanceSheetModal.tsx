import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest, CSRF_HEADER, CSRF_HEADER_VALUE, getAccessToken } from '../../lib/api/client';
import {
  ApiClientError,
  type AttendanceSheetDto,
  type AttendanceStatus,
} from '../../lib/api/types';
import { formatIstSchedule } from '../admin/AdminClassesPage';

interface Props {
  mode: 'admin' | 'teacher';
  classId: string;
  onClose: () => void;
}

export function AttendanceSheetModal({ mode, classId, onClose }: Props) {
  const queryClient = useQueryClient();
  const basePrefix = mode === 'admin' ? '/admin' : '/teacher';

  const [draftStatuses, setDraftStatuses] = useState<Record<string, AttendanceStatus | ''>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [correctionReason, setCorrectionReason] = useState('');
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const sheetQuery = useQuery({
    queryKey: [mode, 'classes', classId, 'attendance'],
    queryFn: async () => {
      const { data } = await apiRequest<AttendanceSheetDto>(
        `${basePrefix}/classes/${classId}/attendance`,
      );
      return data;
    },
  });

  useEffect(() => {
    if (!sheetQuery.data) return;
    const nextStatuses: Record<string, AttendanceStatus | ''> = {};
    const nextNotes: Record<string, string> = {};
    for (const row of sheetQuery.data.rows) {
      nextStatuses[row.studentUserId] = row.status ?? row.suggestedStatus ?? '';
      nextNotes[row.studentUserId] = row.note ?? '';
    }
    setDraftStatuses(nextStatuses);
    setDraftNotes(nextNotes);
  }, [sheetQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const sheet = sheetQuery.data;
      if (!sheet) throw new Error('Attendance sheet not loaded.');
      const records: Array<{ studentUserId: string; status: AttendanceStatus; note: string | null }> = [];
      for (const row of sheet.rows) {
        const st = draftStatuses[row.studentUserId];
        if (!st) {
          throw new Error(`Please select an attendance status for ${row.name} (${row.loginId}).`);
        }
        records.push({
          studentUserId: row.studentUserId,
          status: st,
          note: (draftNotes[row.studentUserId] ?? '').trim() || null,
        });
      }
      return apiRequest<AttendanceSheetDto>(`${basePrefix}/classes/${classId}/attendance`, {
        method: 'PUT',
        body: {
          records,
          ...(sheet.isSaved && correctionReason.trim()
            ? { correctionReason: correctionReason.trim() }
            : {}),
        },
      });
    },
    onSuccess: () => {
      setBanner({ kind: 'success', text: 'Attendance saved successfully.' });
      setCorrectionReason('');
      void queryClient.invalidateQueries({ queryKey: [mode, 'classes', classId, 'attendance'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError || err instanceof Error ? err.message : 'Failed to save attendance.',
      });
    },
  });

  const handleExportCsv = async () => {
    setBanner(null);
    try {
      const token = getAccessToken();
      const res = await fetch(`/api/v1${basePrefix}/attendance/export.csv?classId=${classId}`, {
        credentials: 'include',
        headers: {
          [CSRF_HEADER]: CSRF_HEADER_VALUE,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!res.ok) throw new Error('Could not export CSV.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `attendance-${classId.slice(0, 8)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Could not export CSV.',
      });
    }
  };

  const sheet = sheetQuery.data;

  return (
    <div
      role="dialog"
      aria-label="Class Attendance Sheet"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
    >
      <div className="max-h-[90vh] w-full max-w-4xl space-y-4 overflow-y-auto rounded-2xl bg-brand-surface p-6 shadow-xl">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-brand-brown">
              Attendance Sheet {sheet ? `— ${sheet.class.title}` : ''}
            </h2>
            {sheet ? (
              <p className="mt-0.5 text-xs text-brand-muted">
                {sheet.class.batch.code} ({sheet.class.batch.examTrack}) • {sheet.class.course.title} •{' '}
                {sheet.class.classType} • {formatIstSchedule(sheet.class.scheduledStart)} IST
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            {sheet?.isSaved ? (
              <button
                type="button"
                onClick={() => void handleExportCsv()}
                className="rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs font-bold text-brand-text hover:bg-brand-beige"
              >
                Export CSV
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-brand-border bg-white px-3 py-1.5 text-xs font-semibold text-brand-text"
            >
              Close
            </button>
          </div>
        </div>

        {banner ? (
          <div
            role={banner.kind === 'error' ? 'alert' : 'status'}
            className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
              banner.kind === 'success'
                ? 'border-brand-success/30 bg-brand-success/10 text-brand-success'
                : 'border-brand-error/30 bg-brand-error/10 text-brand-error'
            }`}
          >
            {banner.text}
          </div>
        ) : null}

        {sheet?.isPreFillSuggestion ? (
          <div className="rounded-xl border border-brand-warning/40 bg-brand-warning/15 px-4 py-2.5 text-xs font-semibold text-brand-brown">
            Pre-filled suggestion from Live Class Join records (Joined = PRESENT, Not joined = ABSENT). Nothing is saved until you review and click Save Attendance.
          </div>
        ) : sheet && !sheet.isSaved && sheet.class.classType === 'OFFLINE' ? (
          <div className="rounded-xl border border-brand-border bg-brand-beige/60 px-4 py-2.5 text-xs font-medium text-brand-text">
            Offline class — mark each student manually (no pre-fill).
          </div>
        ) : null}

        {sheetQuery.isLoading ? (
          <p className="text-sm text-brand-muted">Loading attendance sheet…</p>
        ) : !sheet || sheet.rows.length === 0 ? (
          <p className="text-sm text-brand-muted">
            No active students enrolled in this batch on or before {sheet?.class.classDateIst}.
          </p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveMutation.mutate();
            }}
            className="space-y-4"
          >
            <div className="overflow-hidden rounded-xl border border-brand-border bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-brand-border bg-brand-beige/60 font-bold uppercase text-brand-muted">
                  <tr>
                    <th className="px-3 py-2.5">Student</th>
                    {sheet.class.classType === 'LIVE' ? (
                      <th className="px-3 py-2.5">Join Record</th>
                    ) : null}
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Note (optional)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-border">
                  {sheet.rows.map((row) => (
                    <tr key={row.studentUserId}>
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-brand-text">{row.name}</p>
                        <p className="text-[11px] text-brand-muted">{row.loginId}</p>
                        {row.corrections.length > 0 ? (
                          <div className="mt-1 space-y-0.5 text-[10px] text-brand-muted">
                            {row.corrections.map((c) => (
                              <p key={c.id}>
                                Corrected {c.previousStatus} → {c.newStatus} by {c.correctedBy.name} ({c.reason})
                              </p>
                            ))}
                          </div>
                        ) : null}
                      </td>
                      {sheet.class.classType === 'LIVE' ? (
                        <td className="px-3 py-2.5 text-[11px]">
                          {row.joinedAt ? (
                            <span className="rounded-full bg-brand-success/15 px-2 py-0.5 font-semibold text-brand-success">
                              Joined {formatIstSchedule(row.joinedAt)}
                            </span>
                          ) : (
                            <span className="text-brand-muted">Did not join</span>
                          )}
                        </td>
                      ) : null}
                      <td className="px-3 py-2.5">
                        <select
                          aria-label={`Attendance status for ${row.name}`}
                          required
                          value={draftStatuses[row.studentUserId] ?? ''}
                          onChange={(e) =>
                            setDraftStatuses((prev) => ({
                              ...prev,
                              [row.studentUserId]: e.target.value as AttendanceStatus | '',
                            }))
                          }
                          className="rounded-lg border border-brand-border bg-white px-2.5 py-1.5 text-xs font-semibold"
                        >
                          <option value="">Select…</option>
                          <option value="PRESENT">PRESENT</option>
                          <option value="ABSENT">ABSENT</option>
                          <option value="LATE">LATE</option>
                          <option value="EXCUSED">EXCUSED</option>
                        </select>
                      </td>
                      <td className="px-3 py-2.5">
                        <input
                          type="text"
                          aria-label={`Attendance note for ${row.name}`}
                          value={draftNotes[row.studentUserId] ?? ''}
                          onChange={(e) =>
                            setDraftNotes((prev) => ({
                              ...prev,
                              [row.studentUserId]: e.target.value,
                            }))
                          }
                          placeholder="Optional note…"
                          className="w-full rounded-lg border border-brand-border bg-white px-2.5 py-1.5 text-xs"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {sheet.isSaved ? (
              <div>
                <label
                  htmlFor="att-correction-reason"
                  className="block text-xs font-bold text-brand-text"
                >
                  Correction Reason (required when changing saved attendance)
                </label>
                <input
                  id="att-correction-reason"
                  type="text"
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  placeholder="e.g. Student submitted medical note / marked wrong student"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs"
                />
              </div>
            ) : null}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saveMutation.isPending}
                className="rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-white hover:bg-brand-brown-hover"
              >
                {saveMutation.isPending
                  ? 'Saving…'
                  : sheet.isSaved
                    ? 'Save Corrections'
                    : 'Save Attendance'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
