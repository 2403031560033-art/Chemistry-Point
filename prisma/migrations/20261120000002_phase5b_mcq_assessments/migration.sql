-- Phase 5B: MCQ Tests, Quizzes, Attempts, Saved Answers & Re-attempt Grants (D-28a to D-28c)

CREATE TYPE "AssessmentType" AS ENUM ('TEST', 'QUIZ');
CREATE TYPE "AssessmentStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CLOSED');
CREATE TYPE "AttemptStatus" AS ENUM ('IN_PROGRESS', 'SUBMITTED', 'AUTO_SUBMITTED');

CREATE TABLE "Assessment" (
  "id" UUID NOT NULL,
  "type" "AssessmentType" NOT NULL,
  "status" "AssessmentStatus" NOT NULL DEFAULT 'DRAFT',
  "title" VARCHAR(160) NOT NULL,
  "description" VARCHAR(1000),
  "topic" VARCHAR(160),
  "batchId" UUID NOT NULL,
  "courseId" UUID NOT NULL,
  "createdById" UUID NOT NULL,
  "startAt" TIMESTAMPTZ(3),
  "durationMinutes" INTEGER,
  "endAt" TIMESTAMPTZ(3),
  "negativeMarkingEnabled" BOOLEAN NOT NULL DEFAULT false,
  "marksPerCorrect" INTEGER NOT NULL DEFAULT 4,
  "negativeMarksPerWrong" INTEGER NOT NULL DEFAULT 0,
  "publishedAt" TIMESTAMPTZ(3),
  "closedAt" TIMESTAMPTZ(3),
  "resultsPublished" BOOLEAN NOT NULL DEFAULT false,
  "resultsPublishedAt" TIMESTAMPTZ(3),
  "resultsPublishedById" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "Assessment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssessmentQuestion" (
  "id" UUID NOT NULL,
  "assessmentId" UUID NOT NULL,
  "orderIndex" INTEGER NOT NULL,
  "prompt" VARCHAR(2000) NOT NULL,
  "options" JSONB NOT NULL,
  "correctOptionIndex" INTEGER NOT NULL,
  "marks" INTEGER,
  "imageBucket" VARCHAR(120),
  "imagePath" VARCHAR(300),
  "imageOriginalName" VARCHAR(255),
  "imageMimeType" VARCHAR(64),
  "imageSizeBytes" INTEGER,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "AssessmentQuestion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssessmentReattemptGrant" (
  "id" UUID NOT NULL,
  "assessmentId" UUID NOT NULL,
  "studentUserId" UUID NOT NULL,
  "grantedById" UUID NOT NULL,
  "reason" VARCHAR(500) NOT NULL,
  "windowStartAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "windowEndAt" TIMESTAMPTZ(3) NOT NULL,
  "consumedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AssessmentReattemptGrant_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssessmentAttempt" (
  "id" UUID NOT NULL,
  "assessmentId" UUID NOT NULL,
  "studentUserId" UUID NOT NULL,
  "attemptNumber" INTEGER NOT NULL,
  "reattemptGrantId" UUID,
  "status" "AttemptStatus" NOT NULL DEFAULT 'IN_PROGRESS',
  "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deadlineAt" TIMESTAMPTZ(3),
  "submittedAt" TIMESTAMPTZ(3),
  "totalQuestions" INTEGER NOT NULL DEFAULT 0,
  "maxMarks" INTEGER NOT NULL DEFAULT 0,
  "correctCount" INTEGER NOT NULL DEFAULT 0,
  "wrongCount" INTEGER NOT NULL DEFAULT 0,
  "unattemptedCount" INTEGER NOT NULL DEFAULT 0,
  "positiveMarks" INTEGER NOT NULL DEFAULT 0,
  "negativeMarksDeducted" INTEGER NOT NULL DEFAULT 0,
  "totalMarks" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "AssessmentAttempt_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssessmentAnswer" (
  "id" UUID NOT NULL,
  "attemptId" UUID NOT NULL,
  "questionId" UUID NOT NULL,
  "selectedOptionIndex" INTEGER,
  "savedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AssessmentAnswer_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Assessment_batchId_status_type_idx" ON "Assessment"("batchId", "status", "type");
CREATE INDEX "Assessment_createdById_createdAt_idx" ON "Assessment"("createdById", "createdAt");
CREATE INDEX "AssessmentQuestion_assessmentId_orderIndex_idx" ON "AssessmentQuestion"("assessmentId", "orderIndex");
CREATE INDEX "AssessmentReattemptGrant_assessmentId_studentUserId_createdAt_idx" ON "AssessmentReattemptGrant"("assessmentId", "studentUserId", "createdAt");
CREATE UNIQUE INDEX "AssessmentAttempt_reattemptGrantId_key" ON "AssessmentAttempt"("reattemptGrantId");
CREATE UNIQUE INDEX "AssessmentAttempt_assessmentId_studentUserId_attemptNumber_key" ON "AssessmentAttempt"("assessmentId", "studentUserId", "attemptNumber");
CREATE INDEX "AssessmentAttempt_assessmentId_status_deadlineAt_idx" ON "AssessmentAttempt"("assessmentId", "status", "deadlineAt");
CREATE INDEX "AssessmentAttempt_studentUserId_assessmentId_idx" ON "AssessmentAttempt"("studentUserId", "assessmentId");
CREATE UNIQUE INDEX "AssessmentAnswer_attemptId_questionId_key" ON "AssessmentAnswer"("attemptId", "questionId");
CREATE INDEX "AssessmentAnswer_attemptId_idx" ON "AssessmentAnswer"("attemptId");

ALTER TABLE "Assessment"
  ADD CONSTRAINT "Assessment_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Assessment"
  ADD CONSTRAINT "Assessment_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Assessment"
  ADD CONSTRAINT "Assessment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AssessmentQuestion"
  ADD CONSTRAINT "AssessmentQuestion_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AssessmentReattemptGrant"
  ADD CONSTRAINT "AssessmentReattemptGrant_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentReattemptGrant"
  ADD CONSTRAINT "AssessmentReattemptGrant_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentReattemptGrant"
  ADD CONSTRAINT "AssessmentReattemptGrant_grantedById_fkey" FOREIGN KEY ("grantedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AssessmentAttempt"
  ADD CONSTRAINT "AssessmentAttempt_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentAttempt"
  ADD CONSTRAINT "AssessmentAttempt_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentAttempt"
  ADD CONSTRAINT "AssessmentAttempt_reattemptGrantId_fkey" FOREIGN KEY ("reattemptGrantId") REFERENCES "AssessmentReattemptGrant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AssessmentAnswer"
  ADD CONSTRAINT "AssessmentAnswer_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "AssessmentAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AssessmentAnswer"
  ADD CONSTRAINT "AssessmentAnswer_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "AssessmentQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
