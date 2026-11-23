-- Phase 5A: Batch examTrack (safe default BOARDS for existing rows) + AttendanceRecord & AttendanceCorrection

CREATE TYPE "ExamTrack" AS ENUM ('BOARDS', 'JEE', 'NEET');
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LATE', 'EXCUSED');

ALTER TABLE "Batch"
  ADD COLUMN "examTrack" "ExamTrack" NOT NULL DEFAULT 'BOARDS';

CREATE TABLE "AttendanceRecord" (
  "id" UUID NOT NULL,
  "classId" UUID NOT NULL,
  "studentUserId" UUID NOT NULL,
  "status" "AttendanceStatus" NOT NULL,
  "note" VARCHAR(500),
  "markedById" UUID NOT NULL,
  "markedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedById" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "AttendanceRecord_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AttendanceCorrection" (
  "id" UUID NOT NULL,
  "attendanceRecordId" UUID NOT NULL,
  "previousStatus" "AttendanceStatus" NOT NULL,
  "newStatus" "AttendanceStatus" NOT NULL,
  "previousNote" VARCHAR(500),
  "newNote" VARCHAR(500),
  "reason" VARCHAR(500) NOT NULL,
  "correctedById" UUID NOT NULL,
  "correctedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AttendanceCorrection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AttendanceRecord_classId_studentUserId_key" ON "AttendanceRecord"("classId", "studentUserId");
CREATE INDEX "AttendanceRecord_classId_status_idx" ON "AttendanceRecord"("classId", "status");
CREATE INDEX "AttendanceRecord_studentUserId_createdAt_idx" ON "AttendanceRecord"("studentUserId", "createdAt");
CREATE INDEX "AttendanceCorrection_attendanceRecordId_correctedAt_idx" ON "AttendanceCorrection"("attendanceRecordId", "correctedAt");

ALTER TABLE "AttendanceRecord"
  ADD CONSTRAINT "AttendanceRecord_classId_fkey" FOREIGN KEY ("classId") REFERENCES "ClassSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AttendanceRecord"
  ADD CONSTRAINT "AttendanceRecord_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AttendanceRecord"
  ADD CONSTRAINT "AttendanceRecord_markedById_fkey" FOREIGN KEY ("markedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AttendanceRecord"
  ADD CONSTRAINT "AttendanceRecord_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AttendanceCorrection"
  ADD CONSTRAINT "AttendanceCorrection_attendanceRecordId_fkey" FOREIGN KEY ("attendanceRecordId") REFERENCES "AttendanceRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "AttendanceCorrection"
  ADD CONSTRAINT "AttendanceCorrection_correctedById_fkey" FOREIGN KEY ("correctedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
