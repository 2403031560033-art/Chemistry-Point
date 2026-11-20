export type Role = 'ADMIN' | 'TEACHER' | 'STUDENT';
export type UserStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
export type SubjectStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
export type CourseStatus = 'ACTIVE' | 'INACTIVE' | 'COMPLETED' | 'ARCHIVED';
export type BatchStatus = 'ACTIVE' | 'INACTIVE' | 'COMPLETED' | 'ARCHIVED';
export type BatchType = 'NORMAL' | 'RANKER';
export type EnrolmentStatus = 'ACTIVE' | 'COMPLETED' | 'DROPPED';
export type ClassType = 'LIVE' | 'OFFLINE';
export type ClassStatus = 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'CANCELLED';

export interface ClassSessionDto {
  id: string;
  title: string;
  description: string | null;
  batchId: string;
  courseId: string;
  teacherUserId: string;
  classType: ClassType;
  status: ClassStatus;
  isPublished: boolean;
  scheduledStart: string;
  scheduledEnd: string;
  durationMinutes: number;
  youtubeVideoId: string | null;
  youtubeUrl: string | null;
  embedUrl?: string | null;
  canJoin?: boolean;
  conflictOverrideReason: string | null;
  liveStartedAt?: string | null;
  liveEndedAt?: string | null;
  statusChangeReason?: string | null;
  batch: {
    id: string;
    name: string;
    code: string;
    type: BatchType;
    status: BatchStatus;
  };
  course: {
    id: string;
    title: string;
    status: CourseStatus;
    subject: { id: string; name: string };
  };
  teacher: {
    id: string;
    loginId: string;
    name: string;
    subject: { id: string; name: string } | null;
  };
  createdAt: string;
  updatedAt: string;
}

export interface StudyMaterialDto {
  id: string;
  title: string;
  description: string | null;
  batchId: string;
  courseId: string;
  classId: string | null;
  isPublished: boolean;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  batch: {
    id: string;
    name: string;
    code: string;
    type: BatchType;
    status: BatchStatus;
  };
  course: {
    id: string;
    title: string;
    status: CourseStatus;
    subject: { id: string; name: string };
  };
  class: {
    id: string;
    title: string;
    scheduledStart: string;
    classType: ClassType;
  } | null;
  uploadedBy: {
    id: string;
    loginId: string;
    name: string;
    role: Role;
  };
  createdAt: string;
  updatedAt: string;
}

export interface SignedFileAccessDto {
  signedUrl: string;
  expiresInSeconds: number;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface RecordedLectureDto {
  id: string;
  title: string;
  description: string | null;
  batchId: string;
  courseId: string;
  classId: string | null;
  youtubeVideoId: string;
  youtubeUrl: string | null;
  embedUrl?: string;
  durationMinutes: number | null;
  isPublished: boolean;
  publishedAt: string | null;
  batch: {
    id: string;
    name: string;
    code: string;
    type: BatchType;
    status: BatchStatus;
  };
  course: {
    id: string;
    title: string;
    status: CourseStatus;
    subject: { id: string; name: string };
  };
  class: {
    id: string;
    title: string;
    scheduledStart: string;
    classType: ClassType;
  } | null;
  uploadedBy: {
    id: string;
    loginId: string;
    name: string;
    role: Role;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ClassJoinResponseDto {
  join: {
    id: string;
    classId: string;
    studentUserId: string;
    joinedAt: string;
    alreadyJoined: boolean;
  };
  player: {
    classId: string;
    title: string;
    classType: ClassType;
    status: ClassStatus;
    embedUrl: string;
  };
}

export interface ClassJoinsListDto {
  classId: string;
  title: string;
  status: ClassStatus;
  totalJoins: number;
  joins: Array<{
    id: string;
    studentUserId: string;
    loginId: string;
    name: string;
    joinedAt: string;
  }>;
}

export interface SubjectDto {
  id: string;
  name: string;
  status: SubjectStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface CourseDto {
  id: string;
  title: string;
  description: string | null;
  status: CourseStatus;
  subject: {
    id: string;
    name: string;
    status?: SubjectStatus;
  };
  batches?: Array<{
    id: string;
    name: string;
    code: string;
    type: BatchType;
    status: BatchStatus;
  }>;
  fromBatches?: Array<{
    id: string;
    name: string;
    code: string;
    type: BatchType;
  }>;
  createdAt?: string;
  updatedAt?: string;
}

export interface TeacherDto {
  id: string;
  role: 'TEACHER';
  status: UserStatus;
  loginId: string;
  name: string;
  email: string | null;
  phone: string | null;
  mustChangePassword: boolean;
  subject: {
    id: string;
    name: string;
    status: SubjectStatus;
  } | null;
  qualification: string | null;
  assignedBatches: Array<{
    id: string;
    name: string;
    code: string;
    type: BatchType;
    status: BatchStatus;
  }>;
  lastLoginAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudentEnrolmentItemDto {
  id: string;
  batchId: string;
  batchName: string;
  batchCode: string;
  batchType: BatchType;
  batchStatus: BatchStatus;
  status: EnrolmentStatus;
  startDate: string | null;
  endDate: string | null;
  reason: string | null;
  endedReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudentDto {
  id: string;
  role: 'STUDENT';
  status: UserStatus;
  loginId: string;
  name: string;
  email: string | null;
  phone: string | null;
  mustChangePassword: boolean;
  guardianName: string | null;
  guardianPhone: string | null;
  dateOfJoining: string | null;
  notes: string | null;
  activeBatches: Array<{
    enrolmentId: string;
    batchId: string;
    name: string;
    code: string;
    type: BatchType;
    status: BatchStatus;
    startDate: string | null;
  }>;
  enrolmentHistory: StudentEnrolmentItemDto[];
  derivedCourses: CourseDto[];
  lastLoginAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BatchDto {
  id: string;
  name: string;
  code: string;
  type: BatchType;
  status: BatchStatus;
  academicYear: string | null;
  description: string | null;
  startDate: string | null;
  endDate: string | null;
  courses: Array<{
    id: string;
    title: string;
    status: CourseStatus;
    subject: { id: string; name: string };
  }>;
  teachers: Array<{
    id: string;
    loginId?: string;
    name: string;
    status?: UserStatus;
    subject: { id: string; name: string } | null;
    assignedAt?: string;
  }>;
  activeStudentCount?: number;
  activeStudents?: Array<{
    enrolmentId: string;
    studentUserId: string;
    loginId: string;
    name: string;
    email: string | null;
    phone: string | null;
    status: UserStatus;
    guardianName: string | null;
    guardianPhone: string | null;
    startDate: string | null;
    reason: string | null;
  }>;
  enrolmentHistory?: Array<{
    id: string;
    studentUserId: string;
    studentLoginId: string;
    studentName: string;
    status: EnrolmentStatus;
    startDate: string | null;
    endDate: string | null;
    reason: string | null;
    endedReason: string | null;
  }>;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserDto {
  id: string;
  role: Role;
  status: UserStatus;
  loginId: string;
  name: string;
  email: string | null;
  phone: string | null;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionDto {
  id: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  userAgent: string | null;
  ip: string | null;
  current: boolean;
}

export interface AuthTokensResponse {
  accessToken: string;
  accessTokenExpiresIn: number;
  sessionExpiresAt: string;
  user: UserDto;
}

export interface ApiEnvelope<T> {
  success: true;
  message: string;
  data: T;
  meta: Record<string, unknown>;
}

export interface ApiErrorPayload {
  success: false;
  message: string;
  code: string;
  details: Array<{ path?: string; message?: string }>;
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: Array<{ path?: string; message?: string }> = [],
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}
