-- Phase 8A: Reserved Login IDs for Safe Permanent Delete (D-37b, D-49, D-50b)

-- CreateTable
CREATE TABLE "DeletedLoginId" (
    "loginIdNormalized" VARCHAR(32) NOT NULL,
    "loginId" VARCHAR(32) NOT NULL,
    "deletedUserId" UUID NOT NULL,
    "deletedRole" "Role" NOT NULL,
    "deletedName" VARCHAR(120) NOT NULL,
    "deletedByUserId" UUID,
    "reason" VARCHAR(500) NOT NULL,
    "deletedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeletedLoginId_pkey" PRIMARY KEY ("loginIdNormalized")
);
