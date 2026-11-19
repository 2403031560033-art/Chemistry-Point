import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { apiRequest } from '../../lib/api/client';
import {
  ApiClientError,
  type CourseDto,
  type CourseStatus,
  type SubjectDto,
  type SubjectStatus,
} from '../../lib/api/types';

const subjectFormSchema = z.object({
  name: z.string().trim().min(1, 'Subject name is required.').max(80),
});
type SubjectFormValues = z.infer<typeof subjectFormSchema>;

const courseFormSchema = z.object({
  title: z.string().trim().min(1, 'Course title is required.').max(160),
  subjectId: z.string().uuid('Select a subject.'),
  description: z.string().trim().max(1000).optional().or(z.literal('')),
});
type CourseFormValues = z.infer<typeof courseFormSchema>;

/**
 * D-18, D-19, D-30:
 * - Admin manages both the short Subjects list and Courses on the "Courses" menu item (no new top-level menu item).
 * - Phase 2 courses have title, subject, description, status (ACTIVE / INACTIVE / COMPLETED / ARCHIVED).
 */
export function AdminCoursesPage() {
  const queryClient = useQueryClient();

  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [showSubjectArchived, setShowSubjectArchived] = useState(false);
  const [editingSubject, setEditingSubject] = useState<SubjectDto | null>(null);
  const [editSubjectName, setEditSubjectName] = useState('');

  const [showCreateCourse, setShowCreateCourse] = useState(false);
  const [editingCourse, setEditingCourse] = useState<CourseDto | null>(null);
  const [courseSearch, setCourseSearch] = useState('');
  const [courseSubjectFilter, setCourseSubjectFilter] = useState('ALL');
  const [courseStatusFilter, setCourseStatusFilter] = useState<CourseStatus | 'DEFAULT'>('DEFAULT');
  const [sortBy, setSortBy] = useState<'createdAt' | 'title'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const subjectsQuery = useQuery({
    queryKey: ['admin', 'subjects', { showSubjectArchived }],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (showSubjectArchived) params.set('includeArchived', 'true');
      const { data } = await apiRequest<SubjectDto[]>(`/admin/subjects?${params.toString()}`);
      return data;
    },
  });

  const coursesQuery = useQuery({
    queryKey: [
      'admin',
      'courses',
      { courseSearch, courseSubjectFilter, courseStatusFilter, sortBy, sortOrder, page },
    ],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '20',
        sortBy,
        sortOrder,
      });
      if (courseSearch.trim()) params.set('q', courseSearch.trim());
      if (courseSubjectFilter !== 'ALL') params.set('subjectId', courseSubjectFilter);
      if (courseStatusFilter !== 'DEFAULT') params.set('status', courseStatusFilter);
      const { data, meta } = await apiRequest<CourseDto[]>(`/admin/courses?${params.toString()}`);
      return { items: data, total: Number(meta.total ?? data.length) };
    },
  });

  const subjectForm = useForm<SubjectFormValues>({
    resolver: zodResolver(subjectFormSchema),
    defaultValues: { name: '' },
  });

  const courseForm = useForm<CourseFormValues>({
    resolver: zodResolver(courseFormSchema),
    defaultValues: { title: '', subjectId: '', description: '' },
  });

  const editCourseForm = useForm<CourseFormValues>({
    resolver: zodResolver(courseFormSchema),
  });

  const createSubjectMutation = useMutation({
    mutationFn: async (values: SubjectFormValues) => {
      return apiRequest<SubjectDto>('/admin/subjects', {
        method: 'POST',
        body: { name: values.name },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Subject "${data.name}" added.` });
      subjectForm.reset({ name: '' });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'subjects'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not add subject.',
      });
    },
  });

  const updateSubjectMutation = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      return apiRequest<SubjectDto>(`/admin/subjects/${id}`, {
        method: 'PATCH',
        body: { name },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Subject updated to "${data.name}".` });
      setEditingSubject(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'subjects'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'courses'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update subject.',
      });
    },
  });

  const subjectStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: SubjectStatus }) => {
      return apiRequest<SubjectDto>(`/admin/subjects/${id}/status`, {
        method: 'PATCH',
        body: { status },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Subject "${data.name}" is now ${data.status}.` });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'subjects'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update subject status.',
      });
    },
  });

  const createCourseMutation = useMutation({
    mutationFn: async (values: CourseFormValues) => {
      return apiRequest<CourseDto>('/admin/courses', {
        method: 'POST',
        body: {
          title: values.title,
          subjectId: values.subjectId,
          description: values.description || null,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Course "${data.title}" created.` });
      setShowCreateCourse(false);
      courseForm.reset({ title: '', subjectId: '', description: '' });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'courses'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not create course.',
      });
    },
  });

  const updateCourseMutation = useMutation({
    mutationFn: async ({ id, values }: { id: string; values: CourseFormValues }) => {
      return apiRequest<CourseDto>(`/admin/courses/${id}`, {
        method: 'PATCH',
        body: {
          title: values.title,
          subjectId: values.subjectId,
          description: values.description || null,
        },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Course "${data.title}" updated.` });
      setEditingCourse(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'courses'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update course.',
      });
    },
  });

  const courseStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: CourseStatus }) => {
      return apiRequest<CourseDto>(`/admin/courses/${id}/status`, {
        method: 'PATCH',
        body: { status },
      });
    },
    onSuccess: ({ data }) => {
      setBanner({ kind: 'success', text: `Course "${data.title}" is now ${data.status}.` });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'courses'] });
    },
    onError: (err) => {
      setBanner({
        kind: 'error',
        text: err instanceof ApiClientError ? err.message : 'Could not update course status.',
      });
    },
  });

  const activeSubjects = (subjectsQuery.data ?? []).filter((s) => s.status === 'ACTIVE');

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-brand-brown">Courses & subjects</h1>
          <p className="mt-0.5 text-sm text-brand-muted">
            Manage the institute&apos;s subjects list and academic courses. Only Admin can create, edit or archive courses.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setBanner(null);
            setShowCreateCourse((v) => !v);
          }}
          className="rounded-xl bg-brand-brown px-4 py-2.5 text-sm font-semibold text-brand-surface transition hover:bg-brand-brown-hover"
        >
          {showCreateCourse ? 'Close course form' : 'Create course'}
        </button>
      </div>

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

      {/* Subjects Manager (nested inside Courses per D-30) */}
      <section
        aria-label="Subjects"
        className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-brand-brown">Subjects</h2>
            <p className="text-xs text-brand-muted">
              Used for Teacher profiles and Courses (e.g. Chemistry, Physics, Mathematics, Biology).
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-brand-muted">
            <input
              type="checkbox"
              checked={showSubjectArchived}
              onChange={(e) => setShowSubjectArchived(e.target.checked)}
            />
            Show archived subjects
          </label>
        </div>

        <form
          onSubmit={subjectForm.handleSubmit((v) => createSubjectMutation.mutate(v))}
          noValidate
          className="mt-4 flex flex-wrap items-start gap-3"
        >
          <div className="min-w-[220px] flex-1">
            <label htmlFor="subject-name-input" className="sr-only">
              New subject name
            </label>
            <input
              id="subject-name-input"
              type="text"
              placeholder="New subject name (e.g. Organic Chemistry)…"
              className="w-full rounded-xl border border-brand-border bg-white px-3.5 py-2 text-sm text-brand-text"
              {...subjectForm.register('name')}
            />
            {subjectForm.formState.errors.name ? (
              <p role="alert" className="mt-1 text-xs text-brand-error">
                {subjectForm.formState.errors.name.message}
              </p>
            ) : null}
          </div>
          <button
            type="submit"
            disabled={createSubjectMutation.isPending}
            className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface hover:bg-brand-brown-hover disabled:opacity-60"
          >
            {createSubjectMutation.isPending ? 'Adding…' : 'Add subject'}
          </button>
        </form>

        {subjectsQuery.isLoading ? (
          <p className="mt-4 text-sm text-brand-muted">Loading subjects…</p>
        ) : !subjectsQuery.data || subjectsQuery.data.length === 0 ? (
          <p className="mt-4 text-sm text-brand-muted">No subjects configured yet. Add one above first.</p>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            {subjectsQuery.data.map((s) => (
              <div
                key={s.id}
                className="inline-flex items-center gap-2 rounded-xl border border-brand-border bg-brand-beige/60 px-3 py-1.5 text-xs"
              >
                <span className="font-bold text-brand-text">{s.name}</span>
                <span className="rounded-full bg-brand-blue-pale px-2 py-0.5 text-[11px] font-semibold text-brand-text">
                  {s.status}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingSubject(s);
                    setEditSubjectName(s.name);
                  }}
                  className="font-semibold text-brand-brown underline"
                >
                  Rename
                </button>
                {s.status !== 'ACTIVE' ? (
                  <button
                    type="button"
                    onClick={() => subjectStatusMutation.mutate({ id: s.id, status: 'ACTIVE' })}
                    className="font-semibold text-brand-success underline"
                  >
                    Activate
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => subjectStatusMutation.mutate({ id: s.id, status: 'ARCHIVED' })}
                    className="font-semibold text-brand-error underline"
                  >
                    Archive
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Create Course Form */}
      {showCreateCourse ? (
        <section
          aria-label="Create course"
          className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm"
        >
          <h2 className="text-lg font-bold text-brand-brown">Create new course</h2>
          <form
            onSubmit={courseForm.handleSubmit((v) => createCourseMutation.mutate(v))}
            noValidate
            className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2"
          >
            <div>
              <label htmlFor="course-title" className="block text-xs font-semibold text-brand-text">
                Course title
              </label>
              <input
                id="course-title"
                type="text"
                placeholder="e.g. Class 12 Physical & Organic Chemistry"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...courseForm.register('title')}
              />
              {courseForm.formState.errors.title ? (
                <p role="alert" className="mt-1 text-xs text-brand-error">
                  {courseForm.formState.errors.title.message}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="course-subject" className="block text-xs font-semibold text-brand-text">
                Subject
              </label>
              <select
                id="course-subject"
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...courseForm.register('subjectId')}
              >
                <option value="">Select subject…</option>
                {activeSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              {courseForm.formState.errors.subjectId ? (
                <p role="alert" className="mt-1 text-xs text-brand-error">
                  {courseForm.formState.errors.subjectId.message}
                </p>
              ) : null}
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="course-description" className="block text-xs font-semibold text-brand-text">
                Description (optional)
              </label>
              <textarea
                id="course-description"
                rows={3}
                className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                {...courseForm.register('description')}
              />
            </div>

            <div className="sm:col-span-2 flex gap-3">
              <button
                type="submit"
                disabled={createCourseMutation.isPending}
                className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface hover:bg-brand-brown-hover disabled:opacity-60"
              >
                {createCourseMutation.isPending ? 'Creating…' : 'Create course'}
              </button>
              <button
                type="button"
                onClick={() => setShowCreateCourse(false)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text"
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {/* Courses List */}
      <section className="rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[200px] flex-1">
            <label htmlFor="search-courses" className="sr-only">
              Search courses
            </label>
            <input
              id="search-courses"
              type="search"
              value={courseSearch}
              onChange={(e) => {
                setCourseSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search courses by title or description…"
              className="w-full rounded-xl border border-brand-border bg-white px-3.5 py-2 text-sm text-brand-text"
            />
          </div>

          <select
            aria-label="Filter courses by subject"
            value={courseSubjectFilter}
            onChange={(e) => {
              setCourseSubjectFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
          >
            <option value="ALL">All subjects</option>
            {(subjectsQuery.data ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter courses by status"
            value={courseStatusFilter}
            onChange={(e) => {
              setCourseStatusFilter(e.target.value as CourseStatus | 'DEFAULT');
              setPage(1);
            }}
            className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
          >
            <option value="DEFAULT">Non-archived (default)</option>
            <option value="ACTIVE">ACTIVE only</option>
            <option value="INACTIVE">INACTIVE only</option>
            <option value="COMPLETED">COMPLETED only</option>
            <option value="ARCHIVED">ARCHIVED only</option>
          </select>

          <select
            aria-label="Sort courses"
            value={`${sortBy}:${sortOrder}`}
            onChange={(e) => {
              const [sb, so] = e.target.value.split(':') as ['createdAt' | 'title', 'asc' | 'desc'];
              setSortBy(sb);
              setSortOrder(so);
            }}
            className="rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
          >
            <option value="createdAt:desc">Newest first</option>
            <option value="createdAt:asc">Oldest first</option>
            <option value="title:asc">Title A–Z</option>
            <option value="title:desc">Title Z–A</option>
          </select>
        </div>

        {coursesQuery.isLoading ? (
          <p className="mt-6 text-sm text-brand-muted">Loading courses…</p>
        ) : coursesQuery.isError ? (
          <p role="alert" className="mt-6 text-sm text-brand-error">
            Could not load courses.
          </p>
        ) : !coursesQuery.data || coursesQuery.data.items.length === 0 ? (
          <div className="mt-6 rounded-xl bg-brand-blue-pale/60 px-4 py-6 text-center text-sm text-brand-muted">
            No courses found.
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-brand-border text-xs uppercase tracking-wider text-brand-muted">
                  <th className="py-2.5 pr-4">Course title</th>
                  <th className="py-2.5 pr-4">Subject</th>
                  <th className="py-2.5 pr-4">Linked batches</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-brand-border">
                {coursesQuery.data.items.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 pr-4">
                      <div className="font-semibold text-brand-text">{c.title}</div>
                      {c.description ? (
                        <div className="text-xs text-brand-muted">{c.description}</div>
                      ) : null}
                    </td>
                    <td className="py-3 pr-4">
                      <span className="rounded-full bg-brand-blue-pale px-2.5 py-0.5 text-xs font-semibold text-brand-text">
                        {c.subject.name}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-xs text-brand-muted">
                      {c.batches && c.batches.length > 0
                        ? c.batches.map((b) => `${b.name} (${b.code})`).join(', ')
                        : '—'}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          c.status === 'ACTIVE'
                            ? 'bg-brand-success/15 text-brand-success'
                            : c.status === 'COMPLETED'
                              ? 'bg-brand-blue-pale text-brand-text'
                              : c.status === 'INACTIVE'
                                ? 'bg-brand-warning/20 text-brand-warning'
                                : 'bg-brand-muted/20 text-brand-muted'
                        }`}
                      >
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCourse(c);
                            editCourseForm.reset({
                              title: c.title,
                              subjectId: c.subject.id,
                              description: c.description ?? '',
                            });
                          }}
                          className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold text-brand-text hover:bg-brand-beige"
                        >
                          Edit
                        </button>
                        {c.status !== 'ACTIVE' ? (
                          <button
                            type="button"
                            onClick={() => courseStatusMutation.mutate({ id: c.id, status: 'ACTIVE' })}
                            className="rounded-lg border border-brand-success/40 px-2.5 py-1 text-xs font-semibold text-brand-success"
                          >
                            Activate
                          </button>
                        ) : null}
                        {c.status !== 'COMPLETED' && c.status !== 'ARCHIVED' ? (
                          <button
                            type="button"
                            onClick={() => courseStatusMutation.mutate({ id: c.id, status: 'COMPLETED' })}
                            className="rounded-lg border border-brand-border bg-white px-2.5 py-1 text-xs font-semibold text-brand-text"
                          >
                            Complete
                          </button>
                        ) : null}
                        {c.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            onClick={() => courseStatusMutation.mutate({ id: c.id, status: 'INACTIVE' })}
                            className="rounded-lg border border-brand-warning/40 px-2.5 py-1 text-xs font-semibold text-brand-warning"
                          >
                            Deactivate
                          </button>
                        ) : null}
                        {c.status !== 'ARCHIVED' ? (
                          <button
                            type="button"
                            onClick={() => courseStatusMutation.mutate({ id: c.id, status: 'ARCHIVED' })}
                            className="rounded-lg border border-brand-error/40 px-2.5 py-1 text-xs font-semibold text-brand-error"
                          >
                            Archive
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Rename Subject Dialog */}
      {editingSubject ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rename-subject-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg">
            <h2 id="rename-subject-title" className="text-lg font-bold text-brand-brown">
              Rename subject
            </h2>
            <input
              type="text"
              value={editSubjectName}
              onChange={(e) => setEditSubjectName(e.target.value)}
              className="mt-3 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingSubject(null)}
                className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!editSubjectName.trim() || updateSubjectMutation.isPending}
                onClick={() =>
                  updateSubjectMutation.mutate({
                    id: editingSubject.id,
                    name: editSubjectName.trim(),
                  })
                }
                className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Edit Course Dialog */}
      {editingCourse ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-course-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-text/40 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-brand-border bg-brand-surface p-6 shadow-lg">
            <h2 id="edit-course-title" className="text-lg font-bold text-brand-brown">
              Edit course
            </h2>
            <form
              onSubmit={editCourseForm.handleSubmit((values) =>
                updateCourseMutation.mutate({ id: editingCourse.id, values }),
              )}
              noValidate
              className="mt-4 space-y-3"
            >
              <div>
                <label htmlFor="edit-course-title-input" className="block text-xs font-semibold text-brand-text">
                  Title
                </label>
                <input
                  id="edit-course-title-input"
                  type="text"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editCourseForm.register('title')}
                />
              </div>
              <div>
                <label htmlFor="edit-course-subject" className="block text-xs font-semibold text-brand-text">
                  Subject
                </label>
                <select
                  id="edit-course-subject"
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editCourseForm.register('subjectId')}
                >
                  {(subjectsQuery.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="edit-course-desc" className="block text-xs font-semibold text-brand-text">
                  Description
                </label>
                <textarea
                  id="edit-course-desc"
                  rows={3}
                  className="mt-1 w-full rounded-xl border border-brand-border bg-white px-3 py-2 text-sm text-brand-text"
                  {...editCourseForm.register('description')}
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingCourse(null)}
                  className="rounded-xl border border-brand-border bg-white px-4 py-2 text-sm font-semibold text-brand-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateCourseMutation.isPending}
                  className="rounded-xl bg-brand-brown px-4 py-2 text-sm font-semibold text-brand-surface"
                >
                  Save changes
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
