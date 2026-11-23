-- Phase 6 Check 1: Protect FeePaymentAllocation from UPDATE and DELETE at the database level (append-only, like FeeLedgerEntry and AuditLog).

CREATE OR REPLACE FUNCTION prevent_fee_allocation_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'FeePaymentAllocation is append-only: % is not permitted', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER fee_payment_allocation_immutable
BEFORE UPDATE OR DELETE ON "FeePaymentAllocation"
FOR EACH ROW EXECUTE FUNCTION prevent_fee_allocation_mutation();
