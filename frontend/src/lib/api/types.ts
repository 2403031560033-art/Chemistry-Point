export type Role = 'ADMIN' | 'MANAGER' | 'TEACHER' | 'STUDENT';
export type UserStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
export type SubjectStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
export type CourseStatus = 'ACTIVE' | 'INACTIVE' | 'COMPLETED' | 'ARCHIVED';
export type BatchStatus = 'ACTIVE' | 'INACTIVE' | 'COMPLETED' | 'ARCHIVED';
export type BatchType = 'NORMAL' | 'RANKER';
export type ExamTrack = 'BOARDS' | 'JEE' | 'NEET';
export type EnrolmentStatus = 'ACTIVE' | 'COMPLETED' | 'DROPPED';
export type ClassType = 'LIVE' | 'OFFLINE';
export type ClassStatus = 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'CANCELLED';
export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
export type AssessmentType = 'TEST' | 'QUIZ' | 'SUBJECTIVE';
export type AssessmentStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';
export type AttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED' | 'NOT_ATTEMPTED';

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

export interface AttendanceCorrectionDto {
  id: string;
  previousStatus: AttendanceStatus;
  newStatus: AttendanceStatus;
  previousNote: string | null;
  newNote: string | null;
  reason: string;
  correctedBy: { id: string; loginId: string; name: string };
  correctedAt: string;
}

export interface AttendanceSheetRowDto {
  studentUserId: string;
  loginId: string;
  name: string;
  enrolmentStartDate: string;
  joinedAt: string | null;
  recordId: string | null;
  status: AttendanceStatus | null;
  suggestedStatus: AttendanceStatus | null;
  note: string | null;
  markedAt: string | null;
  markedBy: { id: string; loginId: string; name: string } | null;
  corrections: AttendanceCorrectionDto[];
}

export interface AttendanceSheetDto {
  class: {
    id: string;
    title: string;
    classType: ClassType;
    status: ClassStatus;
    scheduledStart: string;
    scheduledEnd: string;
    classDateIst: string;
    batch: { id: string; name: string; code: string; examTrack: ExamTrack; type: BatchType };
    course: { id: string; title: string };
  };
  isSaved: boolean;
  isPreFillSuggestion: boolean;
  rows: AttendanceSheetRowDto[];
}

export interface StudentAttendanceDto {
  todayIst: string;
  batchSummaries: Array<{
    batchId: string;
    batchName: string;
    batchCode: string;
    examTrack: ExamTrack;
    totalClasses: number;
    presentCount: number;
    lateCount: number;
    excusedCount: number;
    absentCount: number;
    attendancePercentage: number | null;
  }>;
  records: Array<{
    id: string;
    classId: string;
    classTitle: string;
    classType: ClassType;
    scheduledStart: string;
    batch: { id: string; name: string; code: string; examTrack: ExamTrack };
    course: { id: string; title: string };
    status: AttendanceStatus;
    note: string | null;
    markedAt: string;
  }>;
}

export interface StaffAssessmentDto {
  id: string;
  type: AssessmentType;
  status: AssessmentStatus;
  title: string;
  description: string | null;
  topic: string | null;
  batchId: string;
  courseId: string;
  startAt: string | null;
  durationMinutes: number | null;
  endAt: string | null;
  graceMinutes?: number;
  graceEndAt?: string | null;
  negativeMarkingEnabled: boolean;
  marksPerCorrect: number;
  negativeMarksPerWrong: number;
  publishedAt: string | null;
  closedAt: string | null;
  resultsPublished: boolean;
  resultsPublishedAt: string | null;
  questionCount: number;
  attemptCount: number;
  isLocked: boolean;
  batch: { id: string; name: string; code: string; examTrack: ExamTrack; type: BatchType };
  course: { id: string; title: string };
  createdBy: { id: string; loginId: string; name: string; role: Role };
  createdAt: string;
  updatedAt: string;
}

export interface StaffAssessmentDetailDto extends StaffAssessmentDto {
  questions: Array<{
    id: string;
    orderIndex: number;
    prompt: string;
    options: string[];
    correctOptionIndex: number;
    marks: number | null;
    modelAnswer?: string | null;
    markingChecklist?: string | null;
    hasImage: boolean;
    imageOriginalName: string | null;
  }>;
  reattemptGrants: Array<{
    id: string;
    student: { id: string; loginId: string; name: string };
    grantedBy: { id: string; loginId: string; name: string };
    reason: string;
    windowStartAt: string;
    windowEndAt: string;
    consumedAt: string | null;
  }>;
}

export interface StaffAssessmentResultsDto {
  assessment: StaffAssessmentDto;
  rows: Array<{
    studentUserId: string;
    loginId: string;
    name: string;
    attemptId?: string | null;
    status: AttemptStatus | 'NOT_ATTEMPTED';
    attemptNumber: number;
    totalAttempts: number;
    totalMarks: number | null;
    maxMarks: number | null;
    correctCount: number;
    wrongCount: number;
    unattemptedCount: number;
    negativeMarksDeducted: number;
    isGraded?: boolean;
    photoCount?: number;
    hasLateUpload?: boolean;
    submittedAt: string | null;
  }>;
}

export interface SubjectivePhotoDto {
  id: string;
  questionId: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  isLateUpload: boolean;
  uploadedAt: string;
  url: string;
}

export interface SubjectiveQuestionGradeDto {
  questionId: string;
  orderIndex: number;
  prompt: string;
  maxMarks: number;
  marksAwarded: number;
  comment: string | null;
}

export interface StaffGradingSheetDto {
  assessment: {
    id: string;
    title: string;
    resultsPublished: boolean;
    batch: { id: string; name: string; code: string; examTrack: ExamTrack };
  };
  attempt: {
    id: string;
    attemptNumber: number;
    status: AttemptStatus | 'NOT_ATTEMPTED';
    isGraded: boolean;
    totalMarks: number;
    maxMarks: number;
    submittedAt: string | null;
    student: { id: string; loginId: string; name: string };
  };
  questions: Array<{
    questionId: string;
    orderIndex: number;
    prompt: string;
    maxMarks: number;
    modelAnswer: string | null;
    markingChecklist: string | null;
    questionImageUrl: string | null;
    photos: Array<{
      id: string;
      originalName: string;
      mimeType: string;
      sizeBytes: number;
      isLateUpload: boolean;
      uploadedAt: string;
      url: string;
    }>;
    grade: {
      marksAwarded: number;
      comment: string | null;
      gradedBy: { id: string; loginId: string; name: string };
      gradedAt: string;
    } | null;
  }>;
}

export interface StudentResultSummaryDto {
  totalMarks: number;
  maxMarks: number;
  correctCount: number;
  wrongCount: number;
  unattemptedCount: number;
  negativeMarksDeducted: number;
  isNotAttempted?: boolean;
  questionGrades?: SubjectiveQuestionGradeDto[];
}

export interface StudentAssessmentItemDto {
  id: string;
  type: AssessmentType;
  status: AssessmentStatus;
  title: string;
  description: string | null;
  topic: string | null;
  batch: { id: string; name: string; code: string; examTrack: ExamTrack };
  course: { id: string; title: string };
  startAt: string | null;
  durationMinutes: number | null;
  endAt: string | null;
  graceMinutes?: number;
  graceEndAt?: string | null;
  negativeMarkingEnabled: boolean;
  marksPerCorrect: number;
  negativeMarksPerWrong: number;
  questionCount: number;
  resultsPublished: boolean;
  hasActiveReattemptGrant: boolean;
  serverNow: string;
  resultStatus: 'NOT_ATTEMPTED' | 'IN_PROGRESS' | 'PENDING' | 'PUBLISHED';
  myLatestAttempt: {
    id: string;
    attemptNumber: number;
    status: AttemptStatus;
    startedAt: string;
    deadlineAt: string | null;
    submittedAt: string | null;
  } | null;
  myResult: StudentResultSummaryDto | null;
}

export interface StudentAttemptPayloadDto {
  serverNow: string;
  attempt: {
    id: string;
    assessmentId: string;
    attemptNumber: number;
    status: AttemptStatus;
    startedAt: string;
    deadlineAt: string | null;
    submittedAt: string | null;
  };
  assessment: {
    id: string;
    type: AssessmentType;
    title: string;
    description: string | null;
    topic: string | null;
    batch: { id: string; name: string; code: string; examTrack: ExamTrack };
    course: { id: string; title: string };
    startAt?: string | null;
    endAt?: string | null;
    durationMinutes?: number | null;
    graceMinutes?: number;
    graceEndAt?: string | null;
    negativeMarkingEnabled: boolean;
    marksPerCorrect: number;
    negativeMarksPerWrong: number;
  };
  questions: Array<{
    id: string;
    orderIndex: number;
    prompt: string;
    options: string[];
    marks: number;
    imageUrl: string | null;
  }>;
  savedAnswers: Record<string, number | null>;
  photos?: SubjectivePhotoDto[];
  resultStatus: 'IN_PROGRESS' | 'PENDING' | 'PUBLISHED' | 'NOT_ATTEMPTED';
  result: StudentResultSummaryDto | null;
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
  examTrack?: ExamTrack;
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

export type PaymentMethod = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE';
export type LedgerEntryKind = 'PAYMENT' | 'REVERSAL';
export type ReceiptStatus = 'ISSUED' | 'REVERSED';
export type InstalmentStatus = 'PAID' | 'PARTIAL' | 'DUE' | 'OVERDUE';

export interface InstituteSettingsDto {
  id: string;
  instituteName: string;
  address: string;
  phone1: string;
  phone2: string | null;
  gstNumber: string | null;
  updatedAt?: string;
}

export interface CourseFeePlanItemDto {
  courseId: string;
  courseTitle: string;
  courseStatus: CourseStatus;
  subject: { id: string; name: string };
  feePlan: {
    id: string;
    totalFeePaise: number;
    instalmentCount: number;
    dueDayOfMonth: number;
    updatedAt: string;
  } | null;
}

export interface FeeStudentCandidateDto {
  id: string;
  loginId: string;
  name: string;
  phone: string | null;
  activeBatches: Array<{
    batchId: string;
    name: string;
    code: string;
    type: BatchType;
  }>;
  suggestedCourses: Array<{
    courseId: string;
    courseTitle: string;
    batchName: string;
    batchCode: string;
    hasFeeAccount: boolean;
    feePlan: {
      totalFeePaise: number;
      instalmentCount: number;
      dueDayOfMonth: number;
    } | null;
  }>;
}

export interface FeeInstalmentDto {
  id: string;
  instalmentNumber: number;
  dueDate: string;
  amountPaise: number;
  paidPaise: number;
  unpaidPaise: number;
  status: InstalmentStatus;
}

export interface FeeLedgerEntryDto {
  id: string;
  kind: LedgerEntryKind;
  amountPaise: number;
  method: PaymentMethod;
  paymentDate: string;
  reference: string | null;
  note: string | null;
  reversedPaymentId: string | null;
  reversalReason: string | null;
  isReversed: boolean;
  balanceAfterPaise: number;
  actorUserId: string;
  actorRole: Role;
  actorName: string;
  actorLoginId: string;
  receipt: { id: string; receiptNumber: string; status: ReceiptStatus } | null;
  createdAt: string;
}

export interface FeeReceiptDto {
  id: string;
  receiptNumber: string;
  financialYear: string;
  sequenceNumber?: number;
  feeAccountId?: string;
  paymentEntryId: string;
  status: ReceiptStatus;
  reversedAt: string | null;
  reversalReason: string | null;
  studentName?: string;
  studentLoginId?: string;
  courseTitle?: string;
  amountPaise: number;
  method: PaymentMethod;
  paymentDate: string;
  reference: string | null;
  balanceAfterPaise: number;
  receivedByName: string;
  receivedByLoginId: string;
  receivedByRole: Role;
  createdAt: string;
  institute?: {
    instituteName: string;
    address: string;
    phone1: string;
    phone2: string | null;
    gstNumber: string | null;
  };
}

export interface FeeAccountDto {
  id: string;
  student: {
    id: string;
    loginId: string;
    name: string;
    phone: string | null;
    batches: Array<{ id: string; name: string; code: string; type: BatchType }>;
  };
  course: { id: string; title: string };
  startMonth: string;
  totalFeePaise: number;
  paidPaise: number;
  outstandingPaise: number;
  instalmentCount: number;
  dueDayOfMonth: number;
  nextDueDate: string | null;
  instalments: FeeInstalmentDto[];
  ledgerEntries: FeeLedgerEntryDto[];
  receipts: FeeReceiptDto[];
  createdAt: string;
}

export interface FeeFollowUpListsDto {
  todayIst: string;
  dueInNext7Days: Array<{
    instalmentId: string;
    instalmentNumber: number;
    feeAccountId: string;
    dueDate: string;
    amountPaise: number;
    paidPaise: number;
    unpaidPaise: number;
    status: InstalmentStatus;
    daysUntilDue: number;
    student: {
      id: string;
      loginId: string;
      name: string;
      phone: string | null;
      batches: Array<{ id: string; name: string; code: string; type: string }>;
    };
    course: { id: string; title: string };
  }>;
  overdue: Array<{
    instalmentId: string;
    instalmentNumber: number;
    feeAccountId: string;
    dueDate: string;
    amountPaise: number;
    paidPaise: number;
    unpaidPaise: number;
    status: InstalmentStatus;
    daysOverdue: number;
    student: {
      id: string;
      loginId: string;
      name: string;
      phone: string | null;
      batches: Array<{ id: string; name: string; code: string; type: string }>;
    };
    course: { id: string; title: string };
  }>;
}

export interface StudentFeesViewDto {
  todayIst: string;
  summary: {
    totalFeePaise: number;
    totalPaidPaise: number;
    totalOutstandingPaise: number;
  };
  activeWarnings: Array<{
    instalmentId: string;
    courseTitle: string;
    instalmentNumber: number;
    dueDate: string;
    unpaidPaise: number;
    kind: 'UPCOMING_WITHIN_5_DAYS' | 'DUE_TODAY' | 'OVERDUE';
    message: string;
  }>;
  reminders: Array<{
    id: string;
    feeAccountId: string;
    instalmentId: string;
    triggerKind: string;
    triggerDateIst: string;
    dueDate: string;
    unpaidPaise: number;
    message: string;
    createdAt: string;
  }>;
  accounts: FeeAccountDto[];
}

export type PlannerTopicLevel = 'WEAK' | 'OK' | 'STRONG';
export type PlannerTaskStatus = 'PENDING' | 'COMPLETED' | 'SKIPPED';
export type RecommendationStatus = 'PENDING' | 'APPROVED' | 'DECLINED';

export interface RankerWeekSummaryDto {
  id: string;
  weekStartDate: string;
  weekEndDate: string;
  goalText: string | null;
  nextTestDate: string | null;
  createdAt: string;
}

export interface RankerCheckInDto {
  id: string;
  studentUserId: string;
  weekStartDate: string;
  weekEndDate: string;
  monHours: number;
  tueHours: number;
  wedHours: number;
  thuHours: number;
  friHours: number;
  satHours: number;
  sunHours: number;
  totalAvailableHours: number;
  totalAvailableMinutes: number;
  goalText: string | null;
  nextTestDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RankerTopicDto {
  id: string;
  sortOrder: number;
  topicName: string;
  level: PlannerTopicLevel;
  note: string | null;
}

export interface RankerTaskHistoryDto {
  id: string;
  action: string;
  fromStatus: PlannerTaskStatus | null;
  toStatus: PlannerTaskStatus;
  fromDayIndex: number | null;
  toDayIndex: number;
  fromDurationMinutes: number | null;
  toDurationMinutes: number;
  fromTopicName: string | null;
  toTopicName: string;
  createdAt: string;
}

export interface RankerPlanTaskDto {
  id: string;
  topicId: string | null;
  dayIndex: number;
  dayLabel: string;
  dateIst: string;
  sortOrder: number;
  topicName: string;
  level: PlannerTopicLevel;
  durationMinutes: number;
  plannedMinutes: number;
  isRevision: boolean;
  reasonText: string;
  status: PlannerTaskStatus;
  completedAt: string | null;
  skippedAt: string | null;
  history: RankerTaskHistoryDto[];
}

export interface RankerDailyBreakdownDto {
  dayIndex: number;
  dayLabel: string;
  dateIst: string;
  isToday: boolean;
  availableHours: number;
  availableMinutes: number;
  plannedMinutes: number;
  completedMinutes: number;
  skippedMinutes: number;
  pendingMinutes: number;
  taskCount: number;
  completedCount: number;
  skippedCount: number;
  completionPercentage: number;
}

export interface RankerTopicProgressDto {
  topicId: string | null;
  topicName: string;
  level: PlannerTopicLevel;
  note: string | null;
  plannedMinutes: number;
  completedMinutes: number;
  skippedMinutes: number;
  pendingMinutes: number;
  taskCount: number;
  completedCount: number;
  skippedCount: number;
  completionPercentage: number;
}

export interface RankerWeeklyPlanBundleDto {
  student?: { id: string; name: string; loginId: string };
  checkIn: RankerCheckInDto;
  topics: RankerTopicDto[];
  tasks: RankerPlanTaskDto[];
  liveProgress: {
    todayIst: string;
    todayTasks: Array<{
      id: string;
      dayIndex: number;
      dateIst: string;
      topicName: string;
      level: PlannerTopicLevel;
      durationMinutes: number;
      isRevision: boolean;
      reasonText: string;
      status: PlannerTaskStatus;
    }>;
    dailyPlannedVsCompleted: RankerDailyBreakdownDto[];
    topicCompletion: RankerTopicProgressDto[];
    overallCompletionPercentage: number;
  };
  report: {
    weekStartDate: string;
    weekEndDate: string;
    overall: {
      plannedMinutes: number;
      completedMinutes: number;
      skippedMinutes: number;
      pendingMinutes: number;
      totalTaskCount: number;
      completedTaskCount: number;
      skippedCount: number;
      pendingTaskCount: number;
      completionPercentage: number;
    };
    perTopic: RankerTopicProgressDto[];
    dailyBreakdown: RankerDailyBreakdownDto[];
  };
}

export interface RankerCandidateDto {
  studentUserId: string;
  studentName: string;
  studentLoginId: string;
  averagePercentage: number;
  publishedResultCount: number;
  isInRankerBatch: boolean;
  batches: Array<{
    id: string;
    name: string;
    code: string;
    type: BatchType;
    examTrack: ExamTrack;
  }>;
  recommendations: Array<{
    id: string;
    status: RecommendationStatus;
    note: string;
    decisionNote: string | null;
    createdAt: string;
    teacher: { id: string; name: string; loginId: string };
  }>;
}

export interface RankerRecommendationDto {
  id: string;
  studentUserId: string;
  teacherUserId: string;
  batchId: string | null;
  note: string;
  averagePercentage: number;
  publishedResultCount: number;
  currentAveragePercentage?: number;
  currentPublishedResultCount?: number;
  status: RecommendationStatus;
  decidedByUserId: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  student: { id: string; name: string; loginId: string };
  teacher: { id: string; name: string; loginId: string };
  batch: { id: string; name: string; code: string; type: BatchType } | null;
  decidedBy: { id: string; name: string; loginId: string } | null;
}

export interface FeedbackFormLinkDto {
  id: string;
  title: string;
  url: string;
  description: string | null;
  isActive?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export type NotificationKind =
  | 'UPCOMING_CLASS'
  | 'LIVE_NOW_CLASS'
  | 'UPCOMING_TEST'
  | 'QUIZ_OPENED'
  | 'FEE_REMINDER'
  | 'RESULT_PUBLISHED';

export interface NotificationDto {
  id: string;
  studentUserId: string;
  batchId: string | null;
  kind: NotificationKind;
  title: string;
  body: string;
  link: string;
  reference: string;
  dedupeKey: string;
  readAt: string | null;
  createdAt: string;
}

export interface FeeCollectionReportDto {
  range: { from: string; to: string; todayIst: string };
  summary: {
    totalGrossPaise: number;
    totalReversedPaise: number;
    totalNetCollectedPaise: number;
    activePaymentCount: number;
    reversedPaymentCount: number;
    totalAccountCount: number;
    totalFeeAcrossAccountsPaise: number;
    totalPaidAcrossAccountsPaise: number;
    totalOutstandingPaise: number;
    overdueInstalmentCount: number;
    overdueInstalmentAmountPaise: number;
  };
  byMethod: Array<{
    method: PaymentMethod;
    grossPaise: number;
    reversedPaise: number;
    netCollectedPaise: number;
    activePaymentCount: number;
    reversedPaymentCount: number;
  }>;
  payments: Array<{
    id: string;
    paymentDate: string;
    method: PaymentMethod;
    amountPaise: number;
    isReversed: boolean;
    reversalReason: string | null;
    netAmountPaise: number;
    reference: string | null;
    receiptNumber: string | null;
    receiptStatus: ReceiptStatus | null;
    studentName: string;
    studentLoginId: string;
    courseTitle: string;
    actorName: string;
    actorLoginId: string;
    actorRole: Role;
  }>;
}

export interface AttendanceReportDto {
  range: { from: string; to: string };
  formula: string;
  batches: Array<{
    batchId: string;
    batchName: string;
    batchCode: string;
    batchType: BatchType;
    examTrack: ExamTrack;
    batchStatus: BatchStatus;
    classSessionCount: number;
    markedClassCount: number;
    totalMarkedRecords: number;
    presentCount: number;
    lateCount: number;
    excusedCount: number;
    absentCount: number;
    attendancePercentage: number | null;
  }>;
}

export interface TestsReportDto {
  range: { from: string; to: string };
  batches: Array<{
    batchId: string;
    batchName: string;
    batchCode: string;
    batchType: BatchType;
    examTrack: ExamTrack;
    activeStudentCount: number;
    publishedAssessmentCount: number;
    resultsPublishedAssessmentCount: number;
    attemptedCount: number;
    notAttemptedCount: number;
    averagePublishedPercentage: number | null;
  }>;
}

export interface PeopleReportDto {
  userCounts: {
    students: { active: number; inactive: number; archived: number; total: number };
    teachers: { active: number; inactive: number; archived: number; total: number };
    managers: { active: number; inactive: number; archived: number; total: number };
    admins: { active: number; inactive: number; archived: number; total: number };
  };
  studentsPerBatch: Array<{
    batchId: string;
    batchName: string;
    batchCode: string;
    batchType: BatchType;
    examTrack: ExamTrack;
    batchStatus: BatchStatus;
    activeStudents: number;
    completedStudents: number;
    droppedStudents: number;
    assignedTeachers: number;
  }>;
  studentsPerCourse: Array<{
    courseId: string;
    courseTitle: string;
    subjectName: string;
    courseStatus: CourseStatus;
    linkedBatchCount: number;
    activeStudentCount: number;
  }>;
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
