-- Phase 3: Class Schedule, Study Materials (Supabase Storage) and Recorded Lecture Records (YouTube video ID)

-- CreateEnum
CREATE TYPE "ClassType" AS ENUM ('LIVE', 'OFFLINE');

-- CreateEnum
CREATE TYPE "ClassStatus" AS ENUM ('SCHEDULED', 'LIVE', 'COMPLETED', 'CANCELLED');

-- CreateTable
CREATE TABLE "ClassSession" (
    "id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(1000),
    "batchId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "teacherUserId" UUID NOT NULL,
    "classType" "ClassType" NOT NULL,
    "status" "ClassStatus" NOT NULL DEFAULT 'SCHEDULED',
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "scheduledStart" TIMESTAMPTZ(3) NOT NULL,
    "scheduledEnd" TIMESTAMPTZ(3) NOT NULL,
    "youtubeVideoId" VARCHAR(16),
    "conflictOverrideReason" VARCHAR(500),
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ClassSession_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ClassSession_end_after_start_chk" CHECK ("scheduledEnd" > "scheduledStart")
);

-- CreateTable
CREATE TABLE "StudyMaterial" (
    "id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(1000),
    "batchId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "classId" UUID,
    "uploadedById" UUID NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "bucket" VARCHAR(120) NOT NULL,
    "storagePath" VARCHAR(300) NOT NULL,
    "originalName" VARCHAR(255) NOT NULL,
    "mimeType" VARCHAR(120) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StudyMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecordedLecture" (
    "id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(1000),
    "batchId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "classId" UUID,
    "uploadedById" UUID NOT NULL,
    "youtubeVideoId" VARCHAR(16) NOT NULL,
    "durationMinutes" INTEGER,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "publishedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RecordedLecture_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClassSession_batchId_scheduledStart_idx" ON "ClassSession"("batchId", "scheduledStart");

-- CreateIndex
CREATE INDEX "ClassSession_teacherUserId_scheduledStart_idx" ON "ClassSession"("teacherUserId", "scheduledStart");

-- CreateIndex
CREATE INDEX "ClassSession_batchId_isPublished_scheduledStart_idx" ON "ClassSession"("batchId", "isPublished", "scheduledStart");

-- CreateIndex
CREATE UNIQUE INDEX "StudyMaterial_storagePath_key" ON "StudyMaterial"("storagePath");

-- CreateIndex
CREATE INDEX "StudyMaterial_batchId_isPublished_createdAt_idx" ON "StudyMaterial"("batchId", "isPublished", "createdAt");

-- CreateIndex
CREATE INDEX "StudyMaterial_courseId_idx" ON "StudyMaterial"("courseId");

-- CreateIndex
CREATE INDEX "StudyMaterial_classId_idx" ON "StudyMaterial"("classId");

-- CreateIndex
CREATE INDEX "RecordedLecture_batchId_isPublished_createdAt_idx" ON "RecordedLecture"("batchId", "isPublished", "createdAt");

-- CreateIndex
CREATE INDEX "RecordedLecture_courseId_idx" ON "RecordedLecture"("courseId");

-- CreateIndex
CREATE INDEX "RecordedLecture_classId_idx" ON "RecordedLecture"("classId");

-- AddForeignKey
ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_teacherUserId_fkey" FOREIGN KEY ("teacherUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyMaterial" ADD CONSTRAINT "StudyMaterial_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyMaterial" ADD CONSTRAINT "StudyMaterial_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyMaterial" ADD CONSTRAINT "StudyMaterial_classId_fkey" FOREIGN KEY ("classId") REFERENCES "ClassSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyMaterial" ADD CONSTRAINT "StudyMaterial_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordedLecture" ADD CONSTRAINT "RecordedLecture_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordedLecture" ADD CONSTRAINT "RecordedLecture_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordedLecture" ADD CONSTRAINT "RecordedLecture_classId_fkey" FOREIGN KEY ("classId") REFERENCES "ClassSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecordedLecture" ADD CONSTRAINT "RecordedLecture_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
