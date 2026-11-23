-- Phase 5C: Subjective Image-Answer Tests, Manual Grading & 60-day Cleanup (D-28d to D-28f)

ALTER TYPE "AssessmentType" ADD VALUE 'SUBJECTIVE';

ALTER TABLE "Assessment"
  ADD COLUMN "graceMinutes" INTEGER NOT NULL DEFAULT 15;

ALTER TABLE "AssessmentQuestion"
  ADD COLUMN "modelAnswer" VARCHAR(5000),
  ADD COLUMN "markingChecklist" VARCHAR(3000);

ALTER TABLE "AssessmentAttempt"
  ADD COLUMN "isGraded" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "SubjectiveAnswerPhoto" (
  "id" UUID NOT NULL,
  "attemptId" UUID NOT NULL,
  "questionId" UUID NOT NULL,
  "bucket" VARCHAR(120) NOT NULL,
  "storagePath" VARCHAR(350) NOT NULL,
  "originalName" VARCHAR(255) NOT NULL,
  "mimeType" VARCHAR(64) NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "isLateUpload" BOOLEAN NOT NULL DEFAULT false,
  "uploadedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" TIMESTAMPTZ(3),
  "deleteFailedCount" INTEGER NOT NULL DEFAULT 0,

  CONSTRAINT "SubjectiveAnswerPhoto_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SubjectiveGrade" (
  "id" UUID NOT NULL,
  "attemptId" UUID NOT NULL,
  "questionId" UUID NOT NULL,
  "marksAwarded" INTEGER NOT NULL,
  "comment" VARCHAR(1000),
  "gradedById" UUID NOT NULL,
  "gradedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "SubjectiveGrade_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SubjectiveAnswerPhoto_storagePath_key" ON "SubjectiveAnswerPhoto"("storagePath");
CREATE INDEX "SubjectiveAnswerPhoto_attemptId_questionId_deletedAt_idx" ON "SubjectiveAnswerPhoto"("attemptId", "questionId", "deletedAt");
CREATE INDEX "SubjectiveAnswerPhoto_deletedAt_uploadedAt_idx" ON "SubjectiveAnswerPhoto"("deletedAt", "uploadedAt");

CREATE UNIQUE INDEX "SubjectiveGrade_attemptId_questionId_key" ON "SubjectiveGrade"("attemptId", "questionId");
CREATE INDEX "SubjectiveGrade_attemptId_idx" ON "SubjectiveGrade"("attemptId");

ALTER TABLE "SubjectiveAnswerPhoto"
  ADD CONSTRAINT "SubjectiveAnswerPhoto_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "AssessmentAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SubjectiveAnswerPhoto"
  ADD CONSTRAINT "SubjectiveAnswerPhoto_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "AssessmentQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "SubjectiveGrade"
  ADD CONSTRAINT "SubjectiveGrade_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "AssessmentAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SubjectiveGrade"
  ADD CONSTRAINT "SubjectiveGrade_questionId_fkey" FOREIGN KEY ("questionId") REFERENCES "AssessmentQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SubjectiveGrade"
  ADD CONSTRAINT "SubjectiveGrade_gradedById_fkey" FOREIGN KEY ("gradedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
