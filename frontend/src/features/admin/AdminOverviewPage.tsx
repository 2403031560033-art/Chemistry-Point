import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiRequest } from '../../lib/api/client';
import type {
  BatchDto,
  ClassSessionDto,
  CourseDto,
  RecordedLectureDto,
  StaffAssessmentDto,
  StudentDto,
  StudyMaterialDto,
  SubjectDto,
  TeacherDto,
} from '../../lib/api/types';

export function AdminOverviewPage() {
  const studentsQuery = useQuery({
    queryKey: ['admin', 'overview', 'students'],
    queryFn: async () => {
      const { meta } = await apiRequest<StudentDto[]>('/admin/students?page=1&pageSize=1');
      return Number(meta.total ?? 0);
    },
  });

  const teachersQuery = useQuery({
    queryKey: ['admin', 'overview', 'teachers'],
    queryFn: async () => {
      const { meta } = await apiRequest<TeacherDto[]>('/admin/teachers?page=1&pageSize=1');
      return Number(meta.total ?? 0);
    },
  });

  const batchesQuery = useQuery({
    queryKey: ['admin', 'overview', 'batches'],
    queryFn: async () => {
      const { meta } = await apiRequest<BatchDto[]>('/admin/batches?page=1&pageSize=1');
      return Number(meta.total ?? 0);
    },
  });

  const coursesQuery = useQuery({
    queryKey: ['admin', 'overview', 'courses'],
    queryFn: async () => {
      const { meta } = await apiRequest<CourseDto[]>('/admin/courses?page=1&pageSize=1');
      return Number(meta.total ?? 0);
    },
  });

  const subjectsQuery = useQuery({
    queryKey: ['admin', 'overview', 'subjects'],
    queryFn: async () => {
      const { data } = await apiRequest<SubjectDto[]>('/admin/subjects');
      return data.length;
    },
  });

  const classesQuery = useQuery({
    queryKey: ['admin', 'overview', 'classes'],
    queryFn: async () => {
      const { data } = await apiRequest<ClassSessionDto[]>('/admin/classes');
      return data.length;
    },
  });

  const materialsQuery = useQuery({
    queryKey: ['admin', 'overview', 'materials'],
    queryFn: async () => {
      const { data } = await apiRequest<StudyMaterialDto[]>('/admin/materials');
      return data.length;
    },
  });

  const lecturesQuery = useQuery({
    queryKey: ['admin', 'overview', 'lectures'],
    queryFn: async () => {
      const { data } = await apiRequest<RecordedLectureDto[]>('/admin/lectures');
      return data.length;
    },
  });

  const assessmentsQuery = useQuery({
    queryKey: ['admin', 'overview', 'assessments'],
    queryFn: async () => {
      const { data } = await apiRequest<StaffAssessmentDto[]>('/admin/assessments');
      return data.length;
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-brand-brown">Institute overview</h1>
        <p className="mt-1 text-sm text-brand-muted">
          Chemistry Point, Jhansi — Students, Teachers, Batches, Courses, Classes, Study Materials, Recorded Lectures, Tests & Reports.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-xs font-semibold text-brand-muted">Students</p>
          <p className="mt-1 text-2xl font-bold text-brand-brown">
            {studentsQuery.data ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-brand-muted">
            {(studentsQuery.data ?? 0) === 0 ? 'No students enrolled yet' : 'Real student profiles'}
          </p>
          <Link
            to="/admin/students"
            className="mt-2 inline-block text-xs font-bold text-brand-brown underline"
          >
            Manage students & enrolments →
          </Link>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-xs font-semibold text-brand-muted">Teachers</p>
          <p className="mt-1 text-2xl font-bold text-brand-brown">
            {teachersQuery.data ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-brand-muted">
            {(teachersQuery.data ?? 0) === 0 ? 'No teachers added yet' : 'Assigned faculty'}
          </p>
          <Link
            to="/admin/teachers"
            className="mt-2 inline-block text-xs font-bold text-brand-brown underline"
          >
            Manage teachers & batch links →
          </Link>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-xs font-semibold text-brand-muted">Batches (Normal + Ranker)</p>
          <p className="mt-1 text-2xl font-bold text-brand-brown">
            {batchesQuery.data ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-brand-muted">
            {(batchesQuery.data ?? 0) === 0 ? 'No batches created yet' : 'Active institute batches'}
          </p>
          <Link
            to="/admin/batches"
            className="mt-2 inline-block text-xs font-bold text-brand-brown underline"
          >
            Manage batches →
          </Link>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-xs font-semibold text-brand-muted">Courses & Subjects</p>
          <p className="mt-1 text-2xl font-bold text-brand-brown">
            {coursesQuery.data ?? 0}{' '}
            <span className="text-sm font-normal text-brand-muted">
              ({subjectsQuery.data ?? 0} subjects)
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-brand-muted">
            {(coursesQuery.data ?? 0) === 0 ? 'No courses configured yet' : 'Subjects & courses'}
          </p>
          <Link
            to="/admin/courses"
            className="mt-2 inline-block text-xs font-bold text-brand-brown underline"
          >
            Manage courses & subjects →
          </Link>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-xs font-semibold text-brand-muted">Scheduled Classes (IST)</p>
          <p className="mt-1 text-2xl font-bold text-brand-brown">
            {classesQuery.data ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-brand-muted">
            {(classesQuery.data ?? 0) === 0 ? 'No classes scheduled yet' : 'Live & offline classes'}
          </p>
          <Link
            to="/admin/classes"
            className="mt-2 inline-block text-xs font-bold text-brand-brown underline"
          >
            Manage class schedule →
          </Link>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-xs font-semibold text-brand-muted">Study Materials (Private Bucket)</p>
          <p className="mt-1 text-2xl font-bold text-brand-brown">
            {materialsQuery.data ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-brand-muted">
            {(materialsQuery.data ?? 0) === 0 ? 'No notes uploaded yet' : 'Authenticated PDF/image notes'}
          </p>
          <Link
            to="/admin/classes"
            className="mt-2 inline-block text-xs font-bold text-brand-brown underline"
          >
            Manage uploaded notes →
          </Link>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-xs font-semibold text-brand-muted">Recorded Lectures (YouTube ID)</p>
          <p className="mt-1 text-2xl font-bold text-brand-brown">
            {lecturesQuery.data ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-brand-muted">
            {(lecturesQuery.data ?? 0) === 0 ? 'No recorded lectures yet' : 'Sanitized video lectures'}
          </p>
          <Link
            to="/admin/classes"
            className="mt-2 inline-block text-xs font-bold text-brand-brown underline"
          >
            Manage recorded lectures →
          </Link>
        </div>

        <div className="rounded-2xl border border-brand-border bg-brand-surface p-5 shadow-sm">
          <p className="text-xs font-semibold text-brand-muted">Tests, Quizzes & Reports</p>
          <p className="mt-1 text-2xl font-bold text-brand-brown">
            {assessmentsQuery.data ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-brand-muted">
            {(assessmentsQuery.data ?? 0) === 0 ? 'No assessments created yet' : 'Assessments & institute reports'}
          </p>
          <div className="mt-2 flex gap-3 text-xs font-bold text-brand-brown underline">
            <Link to="/admin/assessments">Tests & Quizzes →</Link>
            <Link to="/admin/reports">Reports →</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
