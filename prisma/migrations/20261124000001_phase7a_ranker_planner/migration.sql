-- Phase 7A: Ranker Batch Weekly Planner, Progress Tracking, Weekly Report, Ranker Candidates & Teacher Recommendations

-- CreateEnum
CREATE TYPE "PlannerTopicLevel" AS ENUM ('WEAK', 'OK', 'STRONG');

-- CreateEnum
CREATE TYPE "PlannerTaskStatus" AS ENUM ('PENDING', 'COMPLETED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "RecommendationStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED');

-- CreateTable
CREATE TABLE "RankerWeeklyCheckIn" (
    "id" UUID NOT NULL,
    "studentUserId" UUID NOT NULL,
    "weekStartDate" VARCHAR(10) NOT NULL,
    "weekEndDate" VARCHAR(10) NOT NULL,
    "monHours" INTEGER NOT NULL,
    "tueHours" INTEGER NOT NULL,
    "wedHours" INTEGER NOT NULL,
    "thuHours" INTEGER NOT NULL,
    "friHours" INTEGER NOT NULL,
    "satHours" INTEGER NOT NULL,
    "sunHours" INTEGER NOT NULL,
    "goalText" VARCHAR(500),
    "nextTestDate" VARCHAR(10),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RankerWeeklyCheckIn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RankerCheckInTopic" (
    "id" UUID NOT NULL,
    "checkInId" UUID NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "topicName" VARCHAR(100) NOT NULL,
    "level" "PlannerTopicLevel" NOT NULL,
    "note" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RankerCheckInTopic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RankerPlanTask" (
    "id" UUID NOT NULL,
    "checkInId" UUID NOT NULL,
    "topicId" UUID,
    "studentUserId" UUID NOT NULL,
    "dayIndex" INTEGER NOT NULL,
    "dateIst" VARCHAR(10) NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "topicName" VARCHAR(100) NOT NULL,
    "level" "PlannerTopicLevel" NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "plannedMinutes" INTEGER NOT NULL,
    "isRevision" BOOLEAN NOT NULL DEFAULT false,
    "reasonText" VARCHAR(200) NOT NULL,
    "status" "PlannerTaskStatus" NOT NULL DEFAULT 'PENDING',
    "completedAt" TIMESTAMPTZ(3),
    "skippedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RankerPlanTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RankerTaskHistory" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "action" VARCHAR(48) NOT NULL,
    "fromStatus" "PlannerTaskStatus",
    "toStatus" "PlannerTaskStatus" NOT NULL,
    "fromDayIndex" INTEGER,
    "toDayIndex" INTEGER NOT NULL,
    "fromDurationMinutes" INTEGER,
    "toDurationMinutes" INTEGER NOT NULL,
    "fromTopicName" VARCHAR(100),
    "toTopicName" VARCHAR(100) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RankerTaskHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RankerRecommendation" (
    "id" UUID NOT NULL,
    "studentUserId" UUID NOT NULL,
    "teacherUserId" UUID NOT NULL,
    "batchId" UUID,
    "note" VARCHAR(1000) NOT NULL,
    "averagePercentage" DOUBLE PRECISION NOT NULL,
    "publishedResultCount" INTEGER NOT NULL,
    "status" "RecommendationStatus" NOT NULL DEFAULT 'PENDING',
    "decidedByUserId" UUID,
    "decidedAt" TIMESTAMPTZ(3),
    "decisionNote" VARCHAR(500),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RankerRecommendation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RankerWeeklyCheckIn_studentUserId_weekStartDate_idx" ON "RankerWeeklyCheckIn"("studentUserId", "weekStartDate");

-- CreateIndex
CREATE UNIQUE INDEX "RankerWeeklyCheckIn_studentUserId_weekStartDate_key" ON "RankerWeeklyCheckIn"("studentUserId", "weekStartDate");

-- CreateIndex
CREATE INDEX "RankerCheckInTopic_checkInId_sortOrder_idx" ON "RankerCheckInTopic"("checkInId", "sortOrder");

-- CreateIndex
CREATE INDEX "RankerPlanTask_checkInId_dayIndex_sortOrder_idx" ON "RankerPlanTask"("checkInId", "dayIndex", "sortOrder");

-- CreateIndex
CREATE INDEX "RankerPlanTask_studentUserId_dateIst_idx" ON "RankerPlanTask"("studentUserId", "dateIst");

-- CreateIndex
CREATE INDEX "RankerTaskHistory_taskId_createdAt_idx" ON "RankerTaskHistory"("taskId", "createdAt");

-- CreateIndex
CREATE INDEX "RankerRecommendation_studentUserId_status_idx" ON "RankerRecommendation"("studentUserId", "status");

-- CreateIndex
CREATE INDEX "RankerRecommendation_teacherUserId_createdAt_idx" ON "RankerRecommendation"("teacherUserId", "createdAt");

-- CreateIndex
CREATE INDEX "RankerRecommendation_status_createdAt_idx" ON "RankerRecommendation"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "RankerWeeklyCheckIn" ADD CONSTRAINT "RankerWeeklyCheckIn_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankerCheckInTopic" ADD CONSTRAINT "RankerCheckInTopic_checkInId_fkey" FOREIGN KEY ("checkInId") REFERENCES "RankerWeeklyCheckIn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankerPlanTask" ADD CONSTRAINT "RankerPlanTask_checkInId_fkey" FOREIGN KEY ("checkInId") REFERENCES "RankerWeeklyCheckIn"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankerPlanTask" ADD CONSTRAINT "RankerPlanTask_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "RankerCheckInTopic"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankerPlanTask" ADD CONSTRAINT "RankerPlanTask_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankerTaskHistory" ADD CONSTRAINT "RankerTaskHistory_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "RankerPlanTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankerRecommendation" ADD CONSTRAINT "RankerRecommendation_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankerRecommendation" ADD CONSTRAINT "RankerRecommendation_teacherUserId_fkey" FOREIGN KEY ("teacherUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankerRecommendation" ADD CONSTRAINT "RankerRecommendation_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RankerRecommendation" ADD CONSTRAINT "RankerRecommendation_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
