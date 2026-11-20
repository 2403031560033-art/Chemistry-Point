-- Phase 4: YouTube Live status lifecycle timestamps/reason & ClassJoin records (D-14, D-15, D-16)

ALTER TABLE "ClassSession"
  ADD COLUMN "liveStartedAt" TIMESTAMPTZ(3),
  ADD COLUMN "liveEndedAt" TIMESTAMPTZ(3),
  ADD COLUMN "statusChangeReason" VARCHAR(500);

CREATE TABLE "ClassJoin" (
  "id" UUID NOT NULL,
  "classId" UUID NOT NULL,
  "studentUserId" UUID NOT NULL,
  "joinedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ip" VARCHAR(64),
  "userAgent" VARCHAR(400),

  CONSTRAINT "ClassJoin_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ClassJoin_classId_studentUserId_key" ON "ClassJoin"("classId", "studentUserId");
CREATE INDEX "ClassJoin_classId_joinedAt_idx" ON "ClassJoin"("classId", "joinedAt");
CREATE INDEX "ClassJoin_studentUserId_joinedAt_idx" ON "ClassJoin"("studentUserId", "joinedAt");

ALTER TABLE "ClassJoin"
  ADD CONSTRAINT "ClassJoin_classId_fkey" FOREIGN KEY ("classId") REFERENCES "ClassSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ClassJoin"
  ADD CONSTRAINT "ClassJoin_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
