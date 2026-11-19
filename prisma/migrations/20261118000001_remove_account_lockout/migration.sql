-- D-46 correction: remove account lockout columns from User.
-- Only the per-IP login rate limit and generic login error are kept.
ALTER TABLE "User"
  DROP COLUMN IF EXISTS "failedLoginCount",
  DROP COLUMN IF EXISTS "lockedUntil";
