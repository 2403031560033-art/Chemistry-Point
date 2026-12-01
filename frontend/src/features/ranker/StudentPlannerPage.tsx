import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import {
  ApiClientError,
  type PlannerTaskStatus,
  type PlannerTopicLevel,
  type RankerPlanTaskDto,
  type RankerWeekSummaryDto,
  type RankerWeeklyPlanBundleDto,
} from '../../lib/api/types';

interface TopicFormRow {
  topicName: string;
  level: PlannerTopicLevel;
  note: string;
}

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

export function StudentPlannerPage() {
  const queryClient = useQueryClient();

  const [selectedWeek, setSelectedWeek] = useState<string>('');
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  // Weekly check-in form state
  const [dailyHours, setDailyHours] = useState<[number, number, number, number, number, number, number]>([
    2, 2, 2, 2, 2, 3, 0,
  ]);
  const [topics, setTopics] = useState<TopicFormRow[]>([
    { topicName: '', level: 'WEAK', note: '' },
  ]);
  const [goalText, setGoalText] = useState('');
  const [nextTestDate, setNextTestDate] = useState('');

  // Task edit state
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTopicName, setEditTopicName] = useState('');
  const [editDurationMinutes, setEditDurationMinutes] = useState(45);
  const [editDayIndex, setEditDayIndex] = useState(0);

  const weeksQuery = useQuery({
    queryKey: ['student', 'planner', 'weeks'],
    queryFn: async () => {
      const { data } = await apiRequest<{
        todayIst: string;
        currentWeekStartDate: string;
        currentWeekEndDate: string;
        weeks: RankerWeekSummaryDto[];
      }>('/student/planner/weeks');
      return data;
    },
  });

  const activeWeekStartDate =
    selectedWeek ||
    weeksQuery.data?.weeks[0]?.weekStartDate ||
    weeksQuery.data?.currentWeekStartDate ||
    '';

  const hasCheckInForActiveWeek = (weeksQuery.data?.weeks ?? []).some(
    (w) => w.weekStartDate === activeWeekStartDate,
  );

  const planQuery = useQuery({
    queryKey: ['student', 'planner', 'week-detail', activeWeekStartDate],
    enabled: Boolean(activeWeekStartDate && hasCheckInForActiveWeek),
    queryFn: async () => {
      const { data } = await apiRequest<RankerWeeklyPlanBundleDto>(
        `/student/planner/weeks/${activeWeekStartDate}`,
      );
      return data;
    },
  });

  const submitCheckInMutation = useMutation({
    mutationFn: async () => {
      const validTopics = topics
        .map((t) => ({
          topicName: t.topicName.trim(),
          level: t.level,
          note: t.note.trim() || null,
        }))
        .filter((t) => t.topicName.length > 0);

      if (validTopics.length === 0) {
        throw new Error('Please add at least 1 study topic.');
      }

      const { data } = await apiRequest<RankerWeeklyPlanBundleDto>('/student/planner/check-ins', {
        method: 'POST',
        body: {
          weekStartDate: activeWeekStartDate || undefined,
          monHours: dailyHours[0],
          tueHours: dailyHours[1],
          wedHours: dailyHours[2],
          thuHours: dailyHours[3],
          friHours: dailyHours[4],
          satHours: dailyHours[5],
          sunHours: dailyHours[6],
          topics: validTopics,
          goalText: goalText.trim() || null,
          nextTestDate: nextTestDate.trim() || null,
        },
      });
      return data;
    },
    onSuccess: (data) => {
      setBanner({
        kind: 'success',
        text: `Weekly study plan generated for ${data.checkIn.weekStartDate} to ${data.checkIn.weekEndDate}.`,
      });
      setSelectedWeek(data.checkIn.weekStartDate);
      void queryClient.invalidateQueries({ queryKey: ['student', 'planner'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError || err instanceof Error ? err.message : 'Could not submit check-in.',
      });
    },
  });

  const updateTaskMutation = useMutation({
    mutationFn: async (payload: {
      taskId: string;
      status?: PlannerTaskStatus;
      durationMinutes?: number;
      topicName?: string;
      dayIndex?: number;
    }) => {
      const { taskId, ...body } = payload;
      const { data } = await apiRequest<{ task: RankerPlanTaskDto }>(
        `/student/planner/tasks/${taskId}`,
        {
          method: 'PATCH',
          body,
        },
      );
      return data.task;
    },
    onSuccess: () => {
      setEditingTaskId(null);
      setBanner({ kind: 'success', text: 'Study task updated.' });
      void queryClient.invalidateQueries({ queryKey: ['student', 'planner'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update task.',
      });
    },
  });

  if (weeksQuery.isLoading) {
    return <p className="text-sm text-brand-muted">Loading Ranker Batch weekly planner…</p>;
  }

  if (weeksQuery.isError) {
    const err = weeksQuery.error;
    return (
      <div
        role="alert"
        className="rounded-2xl border border-brand-error/40 bg-brand-error/10 p-6 text-sm text-brand-error"
      >
        <h1 className="text-lg font-bold">Ranker Batch Weekly Planner</h1>
        <p className="mt-1">
          {err instanceof ApiClientError
            ? err.message
            : 'The weekly planner is available only to students with an active Ranker Batch enrolment.'}
        </p>
      </div>
    );
  }

  const currentMonday = weeksQuery.data?.currentWeekStartDate ?? '';
  const weeks = weeksQuery.data?.weeks ?? [];
  const bundle = planQuery.data;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-block rounded-full bg-brand-brown px-2.5 py-0.5 text-xs font-bold text-brand-surface">
            Ranker Batch Feature
          </span>
          <h1 className="mt-1 text-2xl font-bold text-brand-brown">Weekly Study Planner</h1>
          <p className="text-xs text-brand-muted">
            Deterministic weekly check-in, study schedule, live progress tracking and weekly report (Monday–Sunday IST).
          </p>
        </div>

        {/* Week Selector */}
        <div className="flex items-center gap-2">
          <label htmlFor="planner-week-select" className="text-xs font-semibold text-brand-text">
            Week:
          </label>
          <select
            id="planner-week-select"
            value={activeWeekStartDate}
            onChange={(e) => {
              setBanner(null);
              setSelectedWeek(e.target.value);
            }}
            className="min-h-[44px] rounded-xl border border-brand-border bg-white px-3 py-2 text-xs font-semibold text-brand-text"
          >
            {!weeks.some((w) => w.weekStartDate === currentMonday) && currentMonday ? (
              <option value={currentMonday}>Current week ({currentMonday}) — New check-in</option>
            ) : null}
            {weeks.map((w) => (
              <option key={w.id} value={w.weekStartDate}>
                {w.weekStartDate} to {w.weekEndDate}
                {w.weekStartDate === currentMonday ? ' (Current)' : ''}
              </option>
            ))}
          </select>
        </div>
      </header>

      {banner ? (
        <div
          role={banner.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm ${
            banner.kind === 'error'
              ? 'border-brand-error/40 bg-brand-error/10 text-brand-error'
              : 'border-brand-success/40 bg-brand-success/10 text-brand-success'
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      {/* If no check-in exists for activeWeekStartDate, show the Weekly Check-in Form */}
      {!hasCheckInForActiveWeek ? (
        <section
          aria-label="Weekly check-in form"
          className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm space-y-5"
        >
          <div>
            <h2 className="text-lg font-bold text-brand-brown">
              Weekly Check-in (Week of {activeWeekStartDate})
            </h2>
            <p className="text-xs text-brand-muted">
              Enter your available study hours for each day (0–16, where 0 is a rest day) and 1–30 topics with their difficulty level.
            </p>
          </div>

          {/* Daily available hours Mon..Sun */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-brand-muted">
              Daily available study hours (0 = rest day, max 16h)
            </h3>
            <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {DAY_NAMES.map((dayName, idx) => (
                <div key={dayName}>
                  <label
                    htmlFor={`hours-day-${idx}`}
                    className="block text-xs font-semibold text-brand-text"
                  >
                    {dayName}
                  </label>
                  <input
                    id={`hours-day-${idx}`}
                    type="number"
                    min={0}
                    max={16}
                    value={dailyHours[idx]}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(16, Number(e.target.value) || 0));
                      setDailyHours((prev) => {
                        const copy = [...prev] as [number, number, number, number, number, number, number];
                        copy[idx] = val;
                        return copy;
                      });
                    }}
                    className="mt-1 min-h-[44px] w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Topics 1..30 */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-brand-muted">
                Study topics ({topics.length}/30)
              </h3>
              {topics.length < 30 ? (
                <button
                  type="button"
                  onClick={() =>
                    setTopics((prev) => [...prev, { topicName: '', level: 'OK', note: '' }])
                  }
                  className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-3.5 py-2 text-xs font-bold text-brand-brown hover:bg-brand-beige"
                >
                  + Add topic
                </button>
              ) : null}
            </div>

            {topics.map((top, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 gap-2 rounded-xl border border-brand-border bg-brand-beige/40 p-3 sm:grid-cols-12"
              >
                <div className="sm:col-span-5">
                  <label htmlFor={`topic-name-${idx}`} className="sr-only">
                    Topic {idx + 1} name
                  </label>
                  <input
                    id={`topic-name-${idx}`}
                    type="text"
                    maxLength={100}
                    placeholder={`Topic ${idx + 1} (e.g. Electrochemistry)`}
                    value={top.topicName}
                    onChange={(e) => {
                      const v = e.target.value;
                      setTopics((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, topicName: v } : item)),
                      );
                    }}
                    className="min-h-[44px] w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs text-brand-text"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor={`topic-level-${idx}`} className="sr-only">
                    Topic {idx + 1} level
                  </label>
                  <select
                    id={`topic-level-${idx}`}
                    aria-label={`Topic ${idx + 1} level`}
                    value={top.level}
                    onChange={(e) => {
                      const lvl = e.target.value as PlannerTopicLevel;
                      setTopics((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, level: lvl } : item)),
                      );
                    }}
                    className="min-h-[44px] w-full rounded-xl border border-brand-border bg-white px-2.5 py-2 text-xs font-semibold text-brand-text"
                  >
                    <option value="WEAK">WEAK (Weight 3)</option>
                    <option value="OK">OK (Weight 2)</option>
                    <option value="STRONG">STRONG (Weight 1 + Revision)</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor={`topic-note-${idx}`} className="sr-only">
                    Topic {idx + 1} note
                  </label>
                  <input
                    id={`topic-note-${idx}`}
                    type="text"
                    maxLength={500}
                    placeholder="Note (optional)"
                    value={top.note}
                    onChange={(e) => {
                      const v = e.target.value;
                      setTopics((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, note: v } : item)),
                      );
                    }}
                    className="min-h-[44px] w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs text-brand-text"
                  />
                </div>
                <div className="sm:col-span-1 flex items-center justify-end">
                  {topics.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => setTopics((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex min-h-[44px] items-center px-2 text-xs font-bold text-brand-error underline"
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>

          {/* Goal text and next test date */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="checkin-goal" className="block text-xs font-semibold text-brand-text">
                Weekly goal (optional, max 500 chars)
              </label>
              <input
                id="checkin-goal"
                type="text"
                maxLength={500}
                placeholder="e.g. Complete 150 JEE Advanced PYQs"
                value={goalText}
                onChange={(e) => setGoalText(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs text-brand-text"
              />
            </div>
            <div>
              <label
                htmlFor="checkin-next-test"
                className="block text-xs font-semibold text-brand-text"
              >
                Next test date (optional)
              </label>
              <input
                id="checkin-next-test"
                type="date"
                value={nextTestDate}
                onChange={(e) => setNextTestDate(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-xs text-brand-text"
              />
            </div>
          </div>

          <button
            type="button"
            disabled={submitCheckInMutation.isPending}
            onClick={() => submitCheckInMutation.mutate()}
            className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-5 py-2.5 text-sm font-bold text-brand-surface hover:bg-brand-brown-hover disabled:opacity-60"
          >
            {submitCheckInMutation.isPending ? 'Generating weekly plan…' : 'Submit weekly check-in & generate plan'}
          </button>
        </section>
      ) : null}

      {/* Generated Weekly Plan, Live Progress Tracking, and Weekly Report */}
      {bundle ? (
        <div className="space-y-6">
          {/* 1. Live Progress Summary Card */}
          <section
            aria-label="Live planner progress"
            className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-brand-brown">
                  Live Weekly Progress ({bundle.checkIn.weekStartDate} to {bundle.checkIn.weekEndDate})
                </h2>
                {bundle.checkIn.goalText ? (
                  <p className="mt-0.5 text-xs text-brand-text">
                    <strong>Weekly Goal:</strong> {bundle.checkIn.goalText}
                  </p>
                ) : null}
                {bundle.checkIn.nextTestDate ? (
                  <p className="text-xs text-brand-muted">
                    Next Test Date: {bundle.checkIn.nextTestDate}
                  </p>
                ) : null}
              </div>
              <div className="rounded-xl bg-brand-blue-pale px-4 py-2 text-right">
                <div className="text-xs font-semibold text-brand-muted">Overall Weekly Completion</div>
                <div
                  data-testid="overall-completion-pct"
                  className="text-xl font-bold text-brand-brown"
                >
                  {bundle.report.overall.completionPercentage}%
                </div>
                <div className="text-[11px] text-brand-muted">
                  {bundle.report.overall.completedMinutes} / {bundle.report.overall.plannedMinutes} min •{' '}
                  {bundle.report.overall.skippedCount} skipped
                </div>
              </div>
            </div>

            {/* Today's Tasks Highlight */}
            <div className="rounded-xl border border-brand-border bg-brand-beige/40 p-3.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-brand-brown">
                Today&apos;s Tasks ({bundle.liveProgress.todayIst})
              </h3>
              {bundle.liveProgress.todayTasks.length === 0 ? (
                <p className="mt-1 text-xs text-brand-muted">
                  No tasks scheduled for today ({bundle.liveProgress.todayIst}).
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5 text-xs">
                  {bundle.liveProgress.todayTasks.map((t) => (
                    <li
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-1.5"
                    >
                      <span>
                        <strong>{t.topicName}</strong> ({t.durationMinutes} min • {t.level}) —{' '}
                        <span className="text-brand-muted">{t.reasonText}</span>
                      </span>
                      <span className="font-bold text-brand-brown">{t.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Planned vs Completed Minutes Per Day */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-brand-muted">
                Daily Planned vs Completed Time
              </h3>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-7">
                {bundle.report.dailyBreakdown.map((d) => (
                  <div
                    key={d.dayIndex}
                    className={`rounded-xl border p-2.5 text-xs ${
                      d.isToday
                        ? 'border-brand-brown bg-brand-blue-pale/50'
                        : 'border-brand-border bg-white'
                    }`}
                  >
                    <div className="font-bold text-brand-brown">{d.dayLabel.slice(0, 3)}</div>
                    <div className="text-[11px] text-brand-muted">{d.dateIst}</div>
                    <div className="mt-1 font-semibold text-brand-text">
                      {d.completedMinutes}/{d.plannedMinutes}m
                    </div>
                    <div className="text-[11px] text-brand-muted">{d.completionPercentage}%</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Completion Percentage Per Topic */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-brand-muted">
                Per-Topic Completion & Weekly Report
              </h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-brand-border text-brand-muted">
                      <th className="py-2 pr-3">Topic</th>
                      <th className="py-2 pr-3">Level</th>
                      <th className="py-2 pr-3">Planned</th>
                      <th className="py-2 pr-3">Completed</th>
                      <th className="py-2 pr-3">Skipped</th>
                      <th className="py-2 text-right">Completion %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-brand-border">
                    {bundle.report.perTopic.map((tp) => (
                      <tr key={tp.topicName}>
                        <td className="py-2 pr-3 font-bold text-brand-text">
                          {tp.topicName}
                          {tp.note ? (
                            <span className="block font-normal text-brand-muted">{tp.note}</span>
                          ) : null}
                        </td>
                        <td className="py-2 pr-3">{tp.level}</td>
                        <td className="py-2 pr-3">{tp.plannedMinutes} min</td>
                        <td className="py-2 pr-3">{tp.completedMinutes} min</td>
                        <td className="py-2 pr-3">{tp.skippedCount}</td>
                        <td className="py-2 text-right font-bold text-brand-brown">
                          {tp.completionPercentage}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* 2. Day-by-Day Study Tasks with Complete, Skip, Edit, Reschedule */}
          <section
            aria-label="Weekly study tasks"
            className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm space-y-4"
          >
            <h2 className="text-lg font-bold text-brand-brown">Weekly Study Schedule & Tasks</h2>

            {DAY_NAMES.map((dayName, dayIndex) => {
              const dayInfo = bundle.report.dailyBreakdown[dayIndex];
              const dayTasks = bundle.tasks.filter((t) => t.dayIndex === dayIndex);

              return (
                <div
                  key={dayName}
                  className="rounded-xl border border-brand-border bg-brand-beige/30 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-brand-brown">
                      {dayName} ({dayInfo?.dateIst})
                    </h3>
                    <span className="text-xs text-brand-muted">
                      Available: {dayInfo?.availableHours ?? 0}h • Planned:{' '}
                      {dayInfo?.plannedMinutes ?? 0} min • Completed:{' '}
                      {dayInfo?.completedMinutes ?? 0} min
                    </span>
                  </div>

                  {dayTasks.length === 0 ? (
                    <p className="text-xs text-brand-muted">Rest day — no tasks scheduled.</p>
                  ) : (
                    <ul className="space-y-2">
                      {dayTasks.map((task) => (
                        <li
                          key={task.id}
                          className="rounded-xl border border-brand-border bg-white p-3 text-xs space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <span className="font-bold text-brand-text">{task.topicName}</span>{' '}
                              <span className="rounded-full bg-brand-blue-pale px-2 py-0.5 text-[11px] font-semibold text-brand-text">
                                {task.durationMinutes} min
                              </span>{' '}
                              <span className="rounded-full border border-brand-border px-2 py-0.5 text-[11px] font-semibold text-brand-brown">
                                {task.level}
                              </span>
                              <p className="mt-1 text-brand-muted">{task.reasonText}</p>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                  task.status === 'COMPLETED'
                                    ? 'bg-brand-success/15 text-brand-success'
                                    : task.status === 'SKIPPED'
                                      ? 'bg-brand-warning/20 text-brand-warning'
                                      : 'bg-brand-blue-pale text-brand-text'
                                }`}
                              >
                                {task.status}
                              </span>

                              {task.status !== 'COMPLETED' ? (
                                <button
                                  type="button"
                                  disabled={updateTaskMutation.isPending}
                                  onClick={() =>
                                    updateTaskMutation.mutate({
                                      taskId: task.id,
                                      status: 'COMPLETED',
                                    })
                                  }
                                  className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-3.5 py-2 text-xs font-semibold text-brand-surface transition hover:bg-brand-brown-hover"
                                >
                                  Complete
                                </button>
                              ) : null}

                              {task.status !== 'SKIPPED' ? (
                                <button
                                  type="button"
                                  disabled={updateTaskMutation.isPending}
                                  onClick={() =>
                                    updateTaskMutation.mutate({
                                      taskId: task.id,
                                      status: 'SKIPPED',
                                    })
                                  }
                                  className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-3.5 py-2 text-xs font-semibold text-brand-text transition hover:bg-brand-beige"
                                >
                                  Skip
                                </button>
                              ) : null}

                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTaskId(task.id);
                                  setEditTopicName(task.topicName);
                                  setEditDurationMinutes(task.durationMinutes);
                                  setEditDayIndex(task.dayIndex);
                                }}
                                className="inline-flex min-h-[44px] items-center rounded-xl border border-brand-border bg-white px-3.5 py-2 text-xs font-semibold text-brand-brown transition hover:bg-brand-beige"
                              >
                                Edit / Reschedule
                              </button>
                            </div>
                          </div>

                          {editingTaskId === task.id ? (
                            <div className="mt-2 grid grid-cols-1 gap-2 border-t border-brand-border pt-2 sm:grid-cols-4">
                              <div>
                                <label
                                  htmlFor={`edit-topic-${task.id}`}
                                  className="block text-[11px] font-semibold text-brand-muted"
                                >
                                  Topic
                                </label>
                                <input
                                  id={`edit-topic-${task.id}`}
                                  type="text"
                                  maxLength={100}
                                  value={editTopicName}
                                  onChange={(e) => setEditTopicName(e.target.value)}
                                  className="mt-0.5 min-h-[44px] w-full rounded-lg border border-brand-border px-2.5 py-2 text-xs"
                                />
                              </div>
                              <div>
                                <label
                                  htmlFor={`edit-dur-${task.id}`}
                                  className="block text-[11px] font-semibold text-brand-muted"
                                >
                                  Duration (min)
                                </label>
                                <select
                                  id={`edit-dur-${task.id}`}
                                  value={editDurationMinutes}
                                  onChange={(e) => setEditDurationMinutes(Number(e.target.value))}
                                  className="mt-0.5 min-h-[44px] w-full rounded-lg border border-brand-border px-2.5 py-2 text-xs"
                                >
                                  {[15, 30, 45, 60, 75, 90, 120].map((m) => (
                                    <option key={m} value={m}>
                                      {m} min
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label
                                  htmlFor={`edit-day-${task.id}`}
                                  className="block text-[11px] font-semibold text-brand-muted"
                                >
                                  Day of week
                                </label>
                                <select
                                  id={`edit-day-${task.id}`}
                                  value={editDayIndex}
                                  onChange={(e) => setEditDayIndex(Number(e.target.value))}
                                  className="mt-0.5 min-h-[44px] w-full rounded-lg border border-brand-border px-2.5 py-2 text-xs"
                                >
                                  {DAY_NAMES.map((dn, di) => (
                                    <option key={dn} value={di}>
                                      {dn}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="flex items-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateTaskMutation.mutate({
                                      taskId: task.id,
                                      topicName: editTopicName.trim(),
                                      durationMinutes: editDurationMinutes,
                                      dayIndex: editDayIndex,
                                    })
                                  }
                                  className="inline-flex min-h-[44px] items-center rounded-lg bg-brand-brown px-3.5 py-2 text-xs font-semibold text-brand-surface"
                                >
                                  Save task
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingTaskId(null)}
                                  className="inline-flex min-h-[44px] items-center rounded-lg border border-brand-border px-3 py-2 text-xs"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </section>
        </div>
      ) : null}
    </div>
  );
}
