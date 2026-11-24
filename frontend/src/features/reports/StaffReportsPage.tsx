import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest, getAccessToken } from '../../lib/api/client';
import type {
  AttendanceReportDto,
  FeeCollectionReportDto,
  PeopleReportDto,
  TestsReportDto,
} from '../../lib/api/types';

function getCurrentMonthIstBounds(): { from: string; to: string } {
  const istNow = new Date(Date.now() + 330 * 60_000);
  const y = istNow.getUTCFullYear();
  const m = istNow.getUTCMonth() + 1;
  const mPad = String(m).padStart(2, '0');
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    from: `${y}-${mPad}-01`,
    to: `${y}-${mPad}-${String(lastDay).padStart(2, '0')}`,
  };
}

function formatRupees(paise: number): string {
  const rupees = (paise / 100).toFixed(2);
  return `₹${rupees} (${paise} paise)`;
}

export function StaffReportsPage({ mode }: { mode: 'admin' | 'manager' }) {
  const defaultBounds = getCurrentMonthIstBounds();
  const [from, setFrom] = useState(defaultBounds.from);
  const [to, setTo] = useState(defaultBounds.to);
  const [activeTab, setActiveTab] = useState<'fees' | 'attendance' | 'tests' | 'people'>('fees');
  const [csvNotice, setCsvNotice] = useState<string | null>(null);

  const rangeParams = new URLSearchParams();
  if (from) rangeParams.set('from', from);
  if (to) rangeParams.set('to', to);
  const qs = rangeParams.toString() ? `?${rangeParams.toString()}` : '';

  const feeReportQuery = useQuery({
    queryKey: ['reports', 'fees', mode, from, to],
    queryFn: async () => {
      const { data } = await apiRequest<FeeCollectionReportDto>(`/reports/fees${qs}`);
      return data;
    },
  });

  const attendanceReportQuery = useQuery({
    queryKey: ['reports', 'attendance', from, to],
    enabled: mode === 'admin',
    queryFn: async () => {
      const { data } = await apiRequest<AttendanceReportDto>(`/admin/reports/attendance${qs}`);
      return data;
    },
  });

  const testsReportQuery = useQuery({
    queryKey: ['reports', 'tests', from, to],
    enabled: mode === 'admin',
    queryFn: async () => {
      const { data } = await apiRequest<TestsReportDto>(`/admin/reports/tests${qs}`);
      return data;
    },
  });

  const peopleReportQuery = useQuery({
    queryKey: ['reports', 'people'],
    enabled: mode === 'admin',
    queryFn: async () => {
      const { data } = await apiRequest<PeopleReportDto>('/admin/reports/people');
      return data;
    },
  });

  const downloadCsv = async (path: string, filename: string) => {
    setCsvNotice(null);
    const token = getAccessToken();
    const res = await fetch(`/api/v1${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'include',
    });
    if (!res.ok) {
      setCsvNotice('Could not download CSV export.');
      return;
    }
    const text = await res.text();
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setCsvNotice(`Downloaded ${filename}.`);
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-brown">
            {mode === 'admin' ? 'Reports' : 'Fee Collection Report'}
          </h1>
          <p className="mt-0.5 text-sm text-brand-muted">
            {mode === 'admin'
              ? 'Real database reports for Fee Collection, Batch Attendance, Published Tests, and Institute People (Asia/Kolkata IST).'
              : 'Real database fee collection report net of reversals, split by payment method, and overdue instalments (Asia/Kolkata IST).'}
          </p>
        </div>

        {/* IST Date Range Filter */}
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-brand-border bg-brand-surface px-4 py-2.5 shadow-sm text-xs">
          <label htmlFor="report-from-date" className="font-semibold text-brand-text">
            From (IST):
          </label>
          <input
            id="report-from-date"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs text-brand-text"
          />
          <label htmlFor="report-to-date" className="font-semibold text-brand-text">
            To (IST):
          </label>
          <input
            id="report-to-date"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs text-brand-text"
          />
        </div>
      </header>

      {csvNotice ? (
        <div
          role="status"
          className="rounded-xl border border-brand-success/40 bg-brand-success/10 px-4 py-2.5 text-xs font-semibold text-brand-success"
        >
          {csvNotice}
        </div>
      ) : null}

      {/* Admin Report Section Tabs (Manager sees ONLY Fee Collection) */}
      {mode === 'admin' ? (
        <div role="tablist" aria-label="Report categories" className="flex flex-wrap gap-2">
          {(
            [
              { id: 'fees', label: 'Fee Collection' },
              { id: 'attendance', label: 'Attendance' },
              { id: 'tests', label: 'Tests & Results' },
              { id: 'people', label: 'People' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                activeTab === tab.id
                  ? 'bg-brand-brown text-brand-surface'
                  : 'border border-brand-border bg-brand-surface text-brand-text hover:bg-brand-beige'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* =====================================================================
          TAB 1: FEE COLLECTION REPORT (Admin AND Manager)
          ===================================================================== */}
      {(mode === 'manager' || activeTab === 'fees') ? (
        <section
          aria-label="Fee collection report"
          className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-brand-brown">
                Fee Collection ({from} to {to} IST)
              </h2>
              <p className="text-xs text-brand-muted">
                Net collected excludes reversed payments. Outstanding and overdue figures are computed live across all student fee accounts.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void downloadCsv(
                  `/reports/fees.csv${qs}`,
                  `fee-collection-${from}-to-${to}.csv`,
                )
              }
              className="rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-brand-surface hover:bg-brand-brown-hover"
            >
              Export Fee Report CSV
            </button>
          </div>

          {feeReportQuery.isLoading ? (
            <p className="text-sm text-brand-muted">Loading fee collection report…</p>
          ) : feeReportQuery.data ? (
            <div className="space-y-6">
              {/* Summary Table */}
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-brand-border uppercase text-brand-muted">
                      <th className="py-2 pr-4">Net Collected in Range</th>
                      <th className="py-2 pr-4">Active Payments</th>
                      <th className="py-2 pr-4">Reversed in Range</th>
                      <th className="py-2 pr-4">Total Outstanding (All Accounts)</th>
                      <th className="py-2">Overdue Instalments</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td
                        data-testid="report-net-collected"
                        className="py-3 pr-4 text-sm font-bold text-brand-brown"
                      >
                        {formatRupees(feeReportQuery.data.summary.totalNetCollectedPaise)}
                      </td>
                      <td className="py-3 pr-4 font-semibold text-brand-text">
                        {feeReportQuery.data.summary.activePaymentCount}
                      </td>
                      <td className="py-3 pr-4 text-brand-muted">
                        {feeReportQuery.data.summary.reversedPaymentCount} (
                        {formatRupees(feeReportQuery.data.summary.totalReversedPaise)})
                      </td>
                      <td className="py-3 pr-4 font-bold text-brand-text">
                        {formatRupees(feeReportQuery.data.summary.totalOutstandingPaise)}
                      </td>
                      <td className="py-3 font-bold text-brand-error">
                        {feeReportQuery.data.summary.overdueInstalmentCount} instalments (
                        {formatRupees(feeReportQuery.data.summary.overdueInstalmentAmountPaise)})
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Split by Payment Method Table */}
              <div>
                <h3 className="text-sm font-bold text-brand-brown">Split by Payment Method</h3>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-brand-border uppercase text-brand-muted">
                        <th className="py-2 pr-4">Method</th>
                        <th className="py-2 pr-4">Active Payments</th>
                        <th className="py-2 pr-4">Gross Collected</th>
                        <th className="py-2 pr-4">Reversed</th>
                        <th className="py-2 text-right">Net Collected</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-brand-border">
                      {feeReportQuery.data.byMethod.map((m) => (
                        <tr key={m.method}>
                          <td className="py-2 pr-4 font-bold text-brand-text">{m.method}</td>
                          <td className="py-2 pr-4">{m.activePaymentCount}</td>
                          <td className="py-2 pr-4">{formatRupees(m.grossPaise)}</td>
                          <td className="py-2 pr-4 text-brand-muted">
                            {m.reversedPaymentCount} ({formatRupees(m.reversedPaise)})
                          </td>
                          <td className="py-2 text-right font-bold text-brand-brown">
                            {formatRupees(m.netCollectedPaise)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Individual Payments in Range */}
              <div>
                <h3 className="text-sm font-bold text-brand-brown">
                  Payments in Selected Date Range ({feeReportQuery.data.payments.length})
                </h3>
                {feeReportQuery.data.payments.length === 0 ? (
                  <p className="mt-2 rounded-xl bg-brand-blue-pale/50 px-4 py-4 text-xs text-brand-muted">
                    No payments recorded in this date range.
                  </p>
                ) : (
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-brand-border uppercase text-brand-muted">
                          <th className="py-2 pr-3">Date (IST)</th>
                          <th className="py-2 pr-3">Receipt</th>
                          <th className="py-2 pr-3">Student</th>
                          <th className="py-2 pr-3">Course</th>
                          <th className="py-2 pr-3">Method</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2 text-right">Net Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-brand-border">
                        {feeReportQuery.data.payments.map((p) => (
                          <tr key={p.id}>
                            <td className="py-2 pr-3">{p.paymentDate}</td>
                            <td className="py-2 pr-3 font-mono">{p.receiptNumber ?? '—'}</td>
                            <td className="py-2 pr-3">
                              <strong>{p.studentName}</strong> ({p.studentLoginId})
                            </td>
                            <td className="py-2 pr-3">{p.courseTitle}</td>
                            <td className="py-2 pr-3">{p.method}</td>
                            <td className="py-2 pr-3">
                              {p.isReversed ? (
                                <span className="rounded-full bg-brand-error/15 px-2 py-0.5 text-[11px] font-bold text-brand-error">
                                  REVERSED
                                </span>
                              ) : (
                                <span className="rounded-full bg-brand-success/15 px-2 py-0.5 text-[11px] font-bold text-brand-success">
                                  ISSUED
                                </span>
                              )}
                            </td>
                            <td className="py-2 text-right font-bold text-brand-brown">
                              {formatRupees(p.netAmountPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* =====================================================================
          TAB 2: ATTENDANCE REPORT (Admin ONLY)
          ===================================================================== */}
      {mode === 'admin' && activeTab === 'attendance' ? (
        <section
          aria-label="Attendance report"
          className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-brand-brown">
                Batch Attendance Report ({from} to {to} IST)
              </h2>
              <p className="text-xs text-brand-muted">
                Formula (Phase 5A): <code>round(((PRESENT + LATE) / totalMarkedRecords) * 100)</code>.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                void downloadCsv(
                  `/admin/attendance/export.csv${qs}`,
                  `attendance-export-${from}-to-${to}.csv`,
                )
              }
              className="rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-brand-surface hover:bg-brand-brown-hover"
            >
              Export Attendance CSV
            </button>
          </div>

          {attendanceReportQuery.isLoading ? (
            <p className="text-sm text-brand-muted">Loading attendance report…</p>
          ) : !attendanceReportQuery.data || attendanceReportQuery.data.batches.length === 0 ? (
            <p className="rounded-xl bg-brand-blue-pale/50 px-4 py-4 text-xs text-brand-muted">
              No batches found.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-brand-border uppercase text-brand-muted">
                    <th className="py-2 pr-3">Batch</th>
                    <th className="py-2 pr-3">Track / Type</th>
                    <th className="py-2 pr-3">Classes in Range</th>
                    <th className="py-2 pr-3">Marked Records</th>
                    <th className="py-2 pr-3">Present</th>
                    <th className="py-2 pr-3">Late</th>
                    <th className="py-2 pr-3">Excused</th>
                    <th className="py-2 pr-3">Absent</th>
                    <th className="py-2 text-right">Attendance %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-border">
                  {attendanceReportQuery.data.batches.map((b) => (
                    <tr key={b.batchId}>
                      <td className="py-2.5 pr-3 font-bold text-brand-text">
                        {b.batchName} ({b.batchCode})
                      </td>
                      <td className="py-2.5 pr-3">
                        {b.examTrack} • {b.batchType}
                      </td>
                      <td className="py-2.5 pr-3">
                        {b.markedClassCount} / {b.classSessionCount}
                      </td>
                      <td className="py-2.5 pr-3">{b.totalMarkedRecords}</td>
                      <td className="py-2.5 pr-3">{b.presentCount}</td>
                      <td className="py-2.5 pr-3">{b.lateCount}</td>
                      <td className="py-2.5 pr-3">{b.excusedCount}</td>
                      <td className="py-2.5 pr-3">{b.absentCount}</td>
                      <td className="py-2.5 text-right font-bold text-brand-brown">
                        {b.attendancePercentage !== null ? `${b.attendancePercentage}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {/* =====================================================================
          TAB 3: TESTS & RESULTS REPORT (Admin ONLY)
          ===================================================================== */}
      {mode === 'admin' && activeTab === 'tests' ? (
        <section
          aria-label="Tests report"
          className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm space-y-4"
        >
          <div>
            <h2 className="text-lg font-bold text-brand-brown">
              Batch Tests & Published Results Report ({from} to {to} IST)
            </h2>
            <p className="text-xs text-brand-muted">
              Per batch: number of published assessments, average percentage over published results, and attempted vs not-attempted counts.
            </p>
          </div>

          {testsReportQuery.isLoading ? (
            <p className="text-sm text-brand-muted">Loading tests report…</p>
          ) : !testsReportQuery.data || testsReportQuery.data.batches.length === 0 ? (
            <p className="rounded-xl bg-brand-blue-pale/50 px-4 py-4 text-xs text-brand-muted">
              No batches found.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-brand-border uppercase text-brand-muted">
                    <th className="py-2 pr-3">Batch</th>
                    <th className="py-2 pr-3">Track / Type</th>
                    <th className="py-2 pr-3">Active Students</th>
                    <th className="py-2 pr-3">Published Assessments</th>
                    <th className="py-2 pr-3">Attempted</th>
                    <th className="py-2 pr-3">Not Attempted</th>
                    <th className="py-2 text-right">Published Avg %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-border">
                  {testsReportQuery.data.batches.map((b) => (
                    <tr key={b.batchId}>
                      <td className="py-2.5 pr-3 font-bold text-brand-text">
                        {b.batchName} ({b.batchCode})
                      </td>
                      <td className="py-2.5 pr-3">
                        {b.examTrack} • {b.batchType}
                      </td>
                      <td className="py-2.5 pr-3">{b.activeStudentCount}</td>
                      <td className="py-2.5 pr-3">{b.publishedAssessmentCount}</td>
                      <td className="py-2.5 pr-3 font-semibold text-brand-success">
                        {b.attemptedCount}
                      </td>
                      <td className="py-2.5 pr-3 text-brand-muted">{b.notAttemptedCount}</td>
                      <td className="py-2.5 text-right font-bold text-brand-brown">
                        {b.averagePublishedPercentage !== null
                          ? `${b.averagePublishedPercentage}%`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {/* =====================================================================
          TAB 4: PEOPLE REPORT (Admin ONLY)
          ===================================================================== */}
      {mode === 'admin' && activeTab === 'people' ? (
        <section
          aria-label="People report"
          className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm space-y-6"
        >
          <div>
            <h2 className="text-lg font-bold text-brand-brown">
              People Report — Students, Teachers & Enrolment Distribution
            </h2>
            <p className="text-xs text-brand-muted">
              Active vs archived accounts and students per batch and per course.
            </p>
          </div>

          {peopleReportQuery.isLoading ? (
            <p className="text-sm text-brand-muted">Loading people report…</p>
          ) : peopleReportQuery.data ? (
            <div className="space-y-6">
              {/* Active vs Archived Accounts Table */}
              <div>
                <h3 className="text-sm font-bold text-brand-brown">
                  Account Status Summary (Active vs Inactive vs Archived)
                </h3>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-brand-border uppercase text-brand-muted">
                        <th className="py-2 pr-4">Role</th>
                        <th className="py-2 pr-4">Active</th>
                        <th className="py-2 pr-4">Inactive</th>
                        <th className="py-2 pr-4">Archived</th>
                        <th className="py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-brand-border">
                      {(
                        [
                          { label: 'Students', row: peopleReportQuery.data.userCounts.students },
                          { label: 'Teachers', row: peopleReportQuery.data.userCounts.teachers },
                          { label: 'Managers', row: peopleReportQuery.data.userCounts.managers },
                          { label: 'Admins', row: peopleReportQuery.data.userCounts.admins },
                        ] as const
                      ).map((item) => (
                        <tr key={item.label}>
                          <td className="py-2 pr-4 font-bold text-brand-text">{item.label}</td>
                          <td className="py-2 pr-4 font-semibold text-brand-success">
                            {item.row.active}
                          </td>
                          <td className="py-2 pr-4 text-brand-warning">{item.row.inactive}</td>
                          <td className="py-2 pr-4 text-brand-muted">{item.row.archived}</td>
                          <td className="py-2 text-right font-bold text-brand-brown">
                            {item.row.total}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Students per Batch Table */}
              <div>
                <h3 className="text-sm font-bold text-brand-brown">Students per Batch</h3>
                {peopleReportQuery.data.studentsPerBatch.length === 0 ? (
                  <p className="mt-2 rounded-xl bg-brand-blue-pale/50 px-4 py-3 text-xs text-brand-muted">
                    No batches created yet.
                  </p>
                ) : (
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-brand-border uppercase text-brand-muted">
                          <th className="py-2 pr-3">Batch</th>
                          <th className="py-2 pr-3">Type / Track</th>
                          <th className="py-2 pr-3">Active Students</th>
                          <th className="py-2 pr-3">Completed</th>
                          <th className="py-2 pr-3">Dropped</th>
                          <th className="py-2 text-right">Assigned Teachers</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-brand-border">
                        {peopleReportQuery.data.studentsPerBatch.map((b) => (
                          <tr key={b.batchId}>
                            <td className="py-2 pr-3 font-bold text-brand-text">
                              {b.batchName} ({b.batchCode})
                            </td>
                            <td className="py-2 pr-3">
                              {b.batchType} • {b.examTrack}
                            </td>
                            <td className="py-2 pr-3 font-bold text-brand-brown">
                              {b.activeStudents}
                            </td>
                            <td className="py-2 pr-3">{b.completedStudents}</td>
                            <td className="py-2 pr-3">{b.droppedStudents}</td>
                            <td className="py-2 text-right">{b.assignedTeachers}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Students per Course Table */}
              <div>
                <h3 className="text-sm font-bold text-brand-brown">Students per Course</h3>
                {peopleReportQuery.data.studentsPerCourse.length === 0 ? (
                  <p className="mt-2 rounded-xl bg-brand-blue-pale/50 px-4 py-3 text-xs text-brand-muted">
                    No courses created yet.
                  </p>
                ) : (
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-brand-border uppercase text-brand-muted">
                          <th className="py-2 pr-3">Course</th>
                          <th className="py-2 pr-3">Subject</th>
                          <th className="py-2 pr-3">Linked Batches</th>
                          <th className="py-2 text-right">Active Enrolled Students</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-brand-border">
                        {peopleReportQuery.data.studentsPerCourse.map((c) => (
                          <tr key={c.courseId}>
                            <td className="py-2 pr-3 font-bold text-brand-text">{c.courseTitle}</td>
                            <td className="py-2 pr-3">{c.subjectName}</td>
                            <td className="py-2 pr-3">{c.linkedBatchCount}</td>
                            <td className="py-2 text-right font-bold text-brand-brown">
                              {c.activeStudentCount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
