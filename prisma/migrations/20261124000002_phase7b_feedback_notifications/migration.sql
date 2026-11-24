-- Phase 7B: Feedback Form Links & In-App Student Notifications

-- CreateEnum
CREATE TYPE "NotificationKind" AS ENUM ('UPCOMING_CLASS', 'LIVE_NOW_CLASS', 'UPCOMING_TEST', 'QUIZ_OPENED', 'FEE_REMINDER', 'RESULT_PUBLISHED');

-- CreateTable
CREATE TABLE "FeedbackFormLink" (
    "id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "url" VARCHAR(500) NOT NULL,
    "description" VARCHAR(500),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FeedbackFormLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "studentUserId" UUID NOT NULL,
    "batchId" UUID,
    "kind" "NotificationKind" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" VARCHAR(500) NOT NULL,
    "link" VARCHAR(200) NOT NULL,
    "reference" VARCHAR(120) NOT NULL,
    "dedupeKey" VARCHAR(160) NOT NULL,
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FeedbackFormLink_isActive_createdAt_idx" ON "FeedbackFormLink"("isActive", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_studentUserId_readAt_createdAt_idx" ON "Notification"("studentUserId", "readAt", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_createdAt_idx" ON "Notification"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_studentUserId_dedupeKey_key" ON "Notification"("studentUserId", "dedupeKey");

-- AddForeignKey
ALTER TABLE "FeedbackFormLink" ADD CONSTRAINT "FeedbackFormLink_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
