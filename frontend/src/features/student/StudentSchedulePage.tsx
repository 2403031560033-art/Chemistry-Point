import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api/client';
import {
  ApiClientError,
  type ClassJoinResponseDto,
  type ClassSessionDto,
  type RecordedLectureDto,
  type SignedFileAccessDto,
  type StudentAttendanceDto,
  type StudyMaterialDto,
} from '../../lib/api/types';
import { formatFileSize, formatIstSchedule } from '../admin/AdminClassesPage';

export function StudentSchedulePage() {
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [activeLivePlayer, setActiveLivePlayer] = useState<{
    classId: string;
    title: string;
    embedUrl: string;
    joinedAt: string;
  } | null>(null);
  const [activeLectureId, setActiveLectureId] = useState<string | null>(null);

  const scheduleQuery = useQuery({
    queryKey: ['student', 'schedule'],
    queryFn: async () => {
      const { data } = await apiRequest<ClassSessionDto[]>('/student/schedule');
      return data;
    },
    refetchInterval: 30_000,
  });

  const materialsQuery = useQuery({
    queryKey: ['student', 'materials'],
    queryFn: async () => {
      const { data } = await apiRequest<StudyMaterialDto[]>('/student/materials');
      return data;
    },
    refetchInterval: 45_000,
  });

  const lecturesQuery = useQuery({
    queryKey: ['student', 'lectures'],
    queryFn: async () => {
      const { data } = await apiRequest<RecordedLectureDto[]>('/student/lectures');
      return data;
    },
    refetchInterval: 45_000,
  });

  const attendanceQuery = useQuery({
    queryKey: ['student', 'attendance'],
    queryFn: async () => {
      const { data } = await apiRequest<StudentAttendanceDto>('/student/attendance');
      return data;
    },
    refetchInterval: 60_000,
  });

  const joinClassMutation = useMutation({
    mutationFn: async (classId: string) => {
      return apiRequest<ClassJoinResponseDto>(`/student/classes/${classId}/join`, {
        method: 'POST',
      });
    },
    onSuccess: ({ data }) => {
      setActiveLivePlayer({
        classId: data.player.classId,
        title: data.player.title,
        embedUrl: data.player.embedUrl,
        joinedAt: data.join.joinedAt,
      });
      setBanner({
        kind: 'success',
        text: data.join.alreadyJoined
          ? `Re-opened "${data.player.title}" (first join recorded at ${formatIstSchedule(data.join.joinedAt)}).`
          : `Joined "${data.player.title}". Your join time has been recorded.`,
      });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not join live class.',
      });
    },
  });

  const handleDownload = async (materialId: string) => {
    setBanner(null);
    try {
      const { data } = await apiRequest<SignedFileAccessDto>(`/files/${materialId}/access`);
      window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not generate download link.',
      });
    }
  };

  const classes = scheduleQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-brand-brown">
          Class Schedule, Study Material & Recorded Lectures
        </h1>
        <p className="mt-1 text-xs text-brand-muted">
          Published classes, study notes and recorded lectures for your active batches. All times are in Indian Standard Time.
        </p>
      </div>

      {banner ? (
        <div
          role={banner.kind === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-xs font-medium ${
            banner.kind === 'success'
              ? 'border-brand-success/30 bg-brand-success/10 text-brand-success'
              : 'border-brand-error/30 bg-brand-error/10 text-brand-error'
          }`}
        >
          {banner.text}
        </div>
      ) : null}

      {/* Active Live Class Embedded Player (D-14: youtube-nocookie.com, autoplay=0) */}
      {activeLivePlayer ? (
        <section
          aria-label="Live Class Player"
          className="space-y-3 rounded-2xl border-2 border-brand-brown bg-brand-surface p-4 shadow-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <span className="inline-block rounded-full bg-brand-error px-2.5 py-0.5 text-[11px] font-bold text-white">
                ● LIVE NOW
              </span>
              <h2 className="mt-1 truncate text-base font-bold text-brand-brown">
                {activeLivePlayer.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setActiveLivePlayer(null)}
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-xl border border-brand-border bg-white px-3.5 py-2 text-xs font-semibold text-brand-text transition hover:bg-brand-beige"
            >
              Close player
            </button>
          </div>

          <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
            <iframe
              title={`Live class player: ${activeLivePlayer.title}`}
              src={activeLivePlayer.embedUrl}
              className="h-full w-full border-0"
              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
          <p className="text-[11px] text-brand-muted">
            Joined at {formatIstSchedule(activeLivePlayer.joinedAt)} IST. Press play to start the stream.
          </p>
        </section>
      ) : null}

      {/* Published Class Schedule */}
      <section className="space-y-3 rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
        <h2 className="text-base font-bold text-brand-brown">Class Schedule (IST)</h2>

        {scheduleQuery.isLoading ? (
          <p className="text-xs text-brand-muted">Loading schedule…</p>
        ) : classes.length === 0 ? (
          <p className="text-xs text-brand-muted">
            No published classes scheduled for your batches yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {classes.map((c) => {
              const isLiveNow = c.classType === 'LIVE' && c.status === 'LIVE';
              return (
                <div
                  key={c.id}
                  className="rounded-xl border border-brand-border bg-brand-beige/40 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-brand-brown">{c.title}</span>
                    <div className="flex items-center gap-1.5">
                      {isLiveNow ? (
                        <span className="rounded-full bg-brand-error px-2.5 py-0.5 text-[11px] font-bold text-white">
                          ● LIVE NOW
                        </span>
                      ) : (
                        <span className="rounded-full bg-brand-beige px-2.5 py-0.5 text-[11px] font-bold text-brand-muted">
                          {c.status}
                        </span>
                      )}
                      <span className="rounded-full bg-brand-blue-pale px-2.5 py-0.5 text-xs font-bold text-brand-text">
                        {c.classType}
                      </span>
                    </div>
                  </div>
                  <p className="mt-1 text-xs font-semibold text-brand-text">
                    {formatIstSchedule(c.scheduledStart)} ({c.durationMinutes} min)
                  </p>
                  <p className="mt-0.5 text-xs text-brand-muted">
                    {c.batch.name} ({c.batch.code}) • {c.course.title} • {c.teacher.name}
                  </p>
                  {isLiveNow ? (
                    <div className="mt-3">
                      <button
                        type="button"
                        disabled={joinClassMutation.isPending}
                        onClick={() => joinClassMutation.mutate(c.id)}
                        className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-brown px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-brand-brown-hover"
                      >
                        {joinClassMutation.isPending ? 'Joining…' : 'Join class'}
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Notes & Study Materials */}
      <section className="space-y-3 rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
        <h2 className="text-base font-bold text-brand-brown">
          Notes & Study Material
        </h2>
        {materialsQuery.isLoading ? (
          <p className="text-xs text-brand-muted">Loading study materials…</p>
        ) : (materialsQuery.data ?? []).length === 0 ? (
          <p className="text-xs text-brand-muted">
            No study materials published for your batches yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {(materialsQuery.data ?? []).map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-border bg-white p-3.5"
              >
                <div>
                  <p className="text-sm font-bold text-brand-brown">{m.title}</p>
                  <p className="text-xs text-brand-muted">
                    {m.batch.name} ({m.batch.code}) • {m.course.title} • {m.originalName} (
                    {formatFileSize(m.sizeBytes)})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDownload(m.id)}
                  className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-blue px-3.5 py-2 text-xs font-bold text-brand-text transition hover:bg-brand-blue-dark"
                >
                  Download
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recorded Lectures (D-14: youtube-nocookie.com embedded player, autoplay=0, no raw link) */}
      <section className="space-y-3 rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
        <h2 className="text-base font-bold text-brand-brown">Recorded Lectures</h2>
        {lecturesQuery.isLoading ? (
          <p className="text-xs text-brand-muted">Loading recorded lectures…</p>
        ) : (lecturesQuery.data ?? []).length === 0 ? (
          <p className="text-xs text-brand-muted">
            No recorded lectures published for your batches yet.
          </p>
        ) : (
          <div className="space-y-3">
            {(lecturesQuery.data ?? []).map((l) => {
              const isOpen = activeLectureId === l.id;
              return (
                <div
                  key={l.id}
                  className="space-y-3 rounded-xl border border-brand-border bg-white p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-brand-brown">{l.title}</p>
                      <p className="text-xs text-brand-muted">
                        {l.batch.name} ({l.batch.code}) • {l.course.title} • {l.uploadedBy.name}
                        {l.durationMinutes ? ` • ${l.durationMinutes} mins` : ''}
                      </p>
                    </div>
                    {l.embedUrl ? (
                      <button
                        type="button"
                        onClick={() => setActiveLectureId(isOpen ? null : l.id)}
                        className="inline-flex min-h-[44px] items-center rounded-xl bg-brand-blue px-3.5 py-2 text-xs font-bold text-brand-text transition hover:bg-brand-blue-dark"
                      >
                        {isOpen ? 'Hide player' : 'Watch recording'}
                      </button>
                    ) : null}
                  </div>
                  {isOpen && l.embedUrl ? (
                    <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
                      <iframe
                        title={`Recorded lecture player: ${l.title}`}
                        src={l.embedUrl}
                        className="h-full w-full border-0"
                        allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                      />
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* My Attendance (D-16c: own attendance & simple percentage per batch) */}
      <section className="space-y-3 rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
        <h2 className="text-base font-bold text-brand-brown">My Attendance</h2>
        {attendanceQuery.isLoading ? (
          <p className="text-xs text-brand-muted">Loading attendance…</p>
        ) : (
          <>
            {(attendanceQuery.data?.batchSummaries ?? []).length > 0 ? (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {(attendanceQuery.data?.batchSummaries ?? []).map((b) => (
                  <div
                    key={b.batchId}
                    className="rounded-xl border border-brand-border bg-brand-beige/50 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-brand-brown">
                        {b.batchName} ({b.batchCode})
                      </span>
                      <span className="rounded-full bg-brand-blue-pale px-2 py-0.5 font-bold text-brand-text">
                        {b.attendancePercentage !== null ? `${b.attendancePercentage}%` : '—'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-brand-muted">
                      Present: {b.presentCount} • Late: {b.lateCount} • Excused: {b.excusedCount} •
                      Absent: {b.absentCount} (Total: {b.totalClasses})
                    </p>
                  </div>
                ))}
              </div>
            ) : null}

            {(attendanceQuery.data?.records ?? []).length === 0 ? (
              <p className="text-xs text-brand-muted">No attendance records marked yet.</p>
            ) : (
              <div className="space-y-2">
                {(attendanceQuery.data?.records ?? []).map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-border bg-white p-3 text-xs"
                  >
                    <div>
                      <p className="font-bold text-brand-brown">{r.classTitle}</p>
                      <p className="text-[11px] text-brand-muted">
                        {formatIstSchedule(r.scheduledStart)} IST • {r.batch.code} • {r.course.title}
                      </p>
                      {r.note ? <p className="mt-0.5 text-[11px] text-brand-text">{r.note}</p> : null}
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-bold ${
                        r.status === 'PRESENT'
                          ? 'bg-brand-success/15 text-brand-success'
                          : r.status === 'LATE' || r.status === 'EXCUSED'
                            ? 'bg-brand-warning/20 text-brand-warning'
                            : 'bg-brand-error/15 text-brand-error'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
