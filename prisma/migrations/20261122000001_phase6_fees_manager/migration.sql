-- Phase 6: Fees, Manual Payments, Sequential FY Receipts, In-App Reminders, Institute Settings & MANAGER Role

ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'MANAGER';

CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE');
CREATE TYPE "LedgerEntryKind" AS ENUM ('PAYMENT', 'REVERSAL');
CREATE TYPE "ReceiptStatus" AS ENUM ('ISSUED', 'REVERSED');

CREATE TABLE "InstituteSettings" (
    "id" VARCHAR(32) NOT NULL DEFAULT 'default',
    "instituteName" VARCHAR(160) NOT NULL DEFAULT 'Chemistry Point',
    "address" VARCHAR(500) NOT NULL DEFAULT 'Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi',
    "phone1" VARCHAR(20) NOT NULL DEFAULT '9336366995',
    "phone2" VARCHAR(20) DEFAULT '8924078524',
    "gstNumber" VARCHAR(32),
    "updatedById" UUID,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstituteSettings_pkey" PRIMARY KEY ("id")
);

INSERT INTO "InstituteSettings" ("id", "instituteName", "address", "phone1", "phone2", "updatedAt")
VALUES (
    'default',
    'Chemistry Point',
    'Ground floor, multilevel parking opposite Zudio, Elite Chauraha, Jhansi',
    '9336366995',
    '8924078524',
    CURRENT_TIMESTAMP
) ON CONFLICT ("id") DO NOTHING;

CREATE TABLE "CourseFeePlan" (
    "id" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "totalFeePaise" INTEGER NOT NULL,
    "instalmentCount" INTEGER NOT NULL,
    "dueDayOfMonth" INTEGER NOT NULL,
    "updatedById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "CourseFeePlan_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CourseFeePlan_totalFeePaise_check" CHECK ("totalFeePaise" > 0),
    CONSTRAINT "CourseFeePlan_instalmentCount_check" CHECK ("instalmentCount" >= 1 AND "instalmentCount" <= 60),
    CONSTRAINT "CourseFeePlan_dueDayOfMonth_check" CHECK ("dueDayOfMonth" >= 1 AND "dueDayOfMonth" <= 28)
);

CREATE UNIQUE INDEX "CourseFeePlan_courseId_key" ON "CourseFeePlan"("courseId");

CREATE TABLE "FeeAccount" (
    "id" UUID NOT NULL,
    "studentUserId" UUID NOT NULL,
    "courseId" UUID NOT NULL,
    "startMonth" VARCHAR(7) NOT NULL,
    "totalFeePaise" INTEGER NOT NULL,
    "instalmentCount" INTEGER NOT NULL,
    "dueDayOfMonth" INTEGER NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FeeAccount_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FeeAccount_totalFeePaise_check" CHECK ("totalFeePaise" > 0)
);

CREATE UNIQUE INDEX "FeeAccount_studentUserId_courseId_key" ON "FeeAccount"("studentUserId", "courseId");
CREATE INDEX "FeeAccount_studentUserId_idx" ON "FeeAccount"("studentUserId");
CREATE INDEX "FeeAccount_courseId_idx" ON "FeeAccount"("courseId");

CREATE TABLE "FeeInstalment" (
    "id" UUID NOT NULL,
    "feeAccountId" UUID NOT NULL,
    "instalmentNumber" INTEGER NOT NULL,
    "dueDate" VARCHAR(10) NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FeeInstalment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FeeInstalment_amountPaise_check" CHECK ("amountPaise" > 0)
);

CREATE UNIQUE INDEX "FeeInstalment_feeAccountId_instalmentNumber_key" ON "FeeInstalment"("feeAccountId", "instalmentNumber");
CREATE INDEX "FeeInstalment_dueDate_idx" ON "FeeInstalment"("dueDate");

CREATE TABLE "FeeLedgerEntry" (
    "id" UUID NOT NULL,
    "feeAccountId" UUID NOT NULL,
    "kind" "LedgerEntryKind" NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "paymentDate" VARCHAR(10) NOT NULL,
    "reference" VARCHAR(120),
    "note" VARCHAR(500),
    "idempotencyKey" VARCHAR(120),
    "reversedPaymentId" UUID,
    "reversalReason" VARCHAR(500),
    "balanceAfterPaise" INTEGER NOT NULL,
    "actorUserId" UUID NOT NULL,
    "actorRole" "Role" NOT NULL,
    "actorName" VARCHAR(120) NOT NULL,
    "actorLoginId" VARCHAR(32) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeeLedgerEntry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FeeLedgerEntry_amountPaise_check" CHECK ("amountPaise" > 0)
);

CREATE UNIQUE INDEX "FeeLedgerEntry_reversedPaymentId_key" ON "FeeLedgerEntry"("reversedPaymentId");
CREATE UNIQUE INDEX "FeeLedgerEntry_feeAccountId_idempotencyKey_key" ON "FeeLedgerEntry"("feeAccountId", "idempotencyKey");
CREATE INDEX "FeeLedgerEntry_feeAccountId_createdAt_idx" ON "FeeLedgerEntry"("feeAccountId", "createdAt");

-- Append-only ledger enforcement at database level (D-31b): block UPDATE and DELETE on posted FeeLedgerEntry rows.
CREATE OR REPLACE FUNCTION prevent_fee_ledger_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'FeeLedgerEntry is append-only: % is not permitted', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER fee_ledger_entry_immutable
BEFORE UPDATE OR DELETE ON "FeeLedgerEntry"
FOR EACH ROW EXECUTE FUNCTION prevent_fee_ledger_mutation();

CREATE TABLE "FeePaymentAllocation" (
    "id" UUID NOT NULL,
    "ledgerEntryId" UUID NOT NULL,
    "instalmentId" UUID NOT NULL,
    "allocatedPaise" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeePaymentAllocation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FeePaymentAllocation_instalmentId_idx" ON "FeePaymentAllocation"("instalmentId");
CREATE INDEX "FeePaymentAllocation_ledgerEntryId_idx" ON "FeePaymentAllocation"("ledgerEntryId");

CREATE TABLE "FeeReceiptCounter" (
    "financialYear" VARCHAR(16) NOT NULL,
    "lastSeq" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeeReceiptCounter_pkey" PRIMARY KEY ("financialYear")
);

CREATE TABLE "FeeReceipt" (
    "id" UUID NOT NULL,
    "receiptNumber" VARCHAR(32) NOT NULL,
    "financialYear" VARCHAR(16) NOT NULL,
    "sequenceNumber" INTEGER NOT NULL,
    "feeAccountId" UUID NOT NULL,
    "paymentEntryId" UUID NOT NULL,
    "reversalEntryId" UUID,
    "status" "ReceiptStatus" NOT NULL DEFAULT 'ISSUED',
    "reversedAt" TIMESTAMPTZ(3),
    "reversalReason" VARCHAR(500),
    "studentName" VARCHAR(120) NOT NULL,
    "studentLoginId" VARCHAR(32) NOT NULL,
    "courseTitle" VARCHAR(200) NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "paymentDate" VARCHAR(10) NOT NULL,
    "reference" VARCHAR(120),
    "balanceAfterPaise" INTEGER NOT NULL,
    "receivedByName" VARCHAR(120) NOT NULL,
    "receivedByLoginId" VARCHAR(32) NOT NULL,
    "receivedByRole" "Role" NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeeReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FeeReceipt_receiptNumber_key" ON "FeeReceipt"("receiptNumber");
CREATE UNIQUE INDEX "FeeReceipt_paymentEntryId_key" ON "FeeReceipt"("paymentEntryId");
CREATE UNIQUE INDEX "FeeReceipt_reversalEntryId_key" ON "FeeReceipt"("reversalEntryId");
CREATE UNIQUE INDEX "FeeReceipt_financialYear_sequenceNumber_key" ON "FeeReceipt"("financialYear", "sequenceNumber");
CREATE INDEX "FeeReceipt_feeAccountId_createdAt_idx" ON "FeeReceipt"("feeAccountId", "createdAt");

CREATE TABLE "FeeReminder" (
    "id" UUID NOT NULL,
    "studentUserId" UUID NOT NULL,
    "feeAccountId" UUID NOT NULL,
    "instalmentId" UUID NOT NULL,
    "triggerKind" VARCHAR(32) NOT NULL,
    "triggerDateIst" VARCHAR(10) NOT NULL,
    "dueDate" VARCHAR(10) NOT NULL,
    "unpaidPaise" INTEGER NOT NULL,
    "message" VARCHAR(500) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeeReminder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FeeReminder_instalmentId_triggerDateIst_key" ON "FeeReminder"("instalmentId", "triggerDateIst");
CREATE INDEX "FeeReminder_studentUserId_createdAt_idx" ON "FeeReminder"("studentUserId", "createdAt");

ALTER TABLE "CourseFeePlan" ADD CONSTRAINT "CourseFeePlan_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeeAccount" ADD CONSTRAINT "FeeAccount_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeeAccount" ADD CONSTRAINT "FeeAccount_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeeAccount" ADD CONSTRAINT "FeeAccount_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeeInstalment" ADD CONSTRAINT "FeeInstalment_feeAccountId_fkey" FOREIGN KEY ("feeAccountId") REFERENCES "FeeAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FeeLedgerEntry" ADD CONSTRAINT "FeeLedgerEntry_feeAccountId_fkey" FOREIGN KEY ("feeAccountId") REFERENCES "FeeAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeeLedgerEntry" ADD CONSTRAINT "FeeLedgerEntry_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeeLedgerEntry" ADD CONSTRAINT "FeeLedgerEntry_reversedPaymentId_fkey" FOREIGN KEY ("reversedPaymentId") REFERENCES "FeeLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeePaymentAllocation" ADD CONSTRAINT "FeePaymentAllocation_ledgerEntryId_fkey" FOREIGN KEY ("ledgerEntryId") REFERENCES "FeeLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeePaymentAllocation" ADD CONSTRAINT "FeePaymentAllocation_instalmentId_fkey" FOREIGN KEY ("instalmentId") REFERENCES "FeeInstalment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeeReceipt" ADD CONSTRAINT "FeeReceipt_feeAccountId_fkey" FOREIGN KEY ("feeAccountId") REFERENCES "FeeAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeeReceipt" ADD CONSTRAINT "FeeReceipt_paymentEntryId_fkey" FOREIGN KEY ("paymentEntryId") REFERENCES "FeeLedgerEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "FeeReminder" ADD CONSTRAINT "FeeReminder_studentUserId_fkey" FOREIGN KEY ("studentUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FeeReminder" ADD CONSTRAINT "FeeReminder_feeAccountId_fkey" FOREIGN KEY ("feeAccountId") REFERENCES "FeeAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FeeReminder" ADD CONSTRAINT "FeeReminder_instalmentId_fkey" FOREIGN KEY ("instalmentId") REFERENCES "FeeInstalment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
