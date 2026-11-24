-- Phase 8B-2 (D-52): Composite indexes for hot queries identified via EXPLAIN:
-- 1. Fee Collection report range query: WHERE kind = 'PAYMENT' AND paymentDate >= $1 AND paymentDate <= $2 ORDER BY paymentDate DESC, createdAt DESC
-- 2. Student Notification poll query: WHERE studentUserId = $1 AND (batchId IS NULL OR batchId IN (...)) ORDER BY createdAt DESC

CREATE INDEX "FeeLedgerEntry_kind_paymentDate_createdAt_idx"
  ON "FeeLedgerEntry"("kind", "paymentDate" DESC, "createdAt" DESC);

CREATE INDEX "Notification_studentUserId_batchId_createdAt_idx"
  ON "Notification"("studentUserId", "batchId", "createdAt" DESC);
