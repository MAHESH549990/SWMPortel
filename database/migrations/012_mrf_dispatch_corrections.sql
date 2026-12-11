-- Add an explicit MRF operation type for dispatches so the append-only
-- correction workflow can reference the original operation by ID. Keep new
-- ENUM values at the end to preserve the ordinal mapping of existing values.
-- Apply after 011_remaining_workflows.sql; validate on staging or a backup before production.
ALTER TABLE mrf_operations
  MODIFY COLUMN transaction_type ENUM(
    'receipt','rejection_pre_acceptance','rejection_post_acceptance',
    'processing','correction','recycler_receipt','dispatch'
  ) NOT NULL;

ALTER TABLE mrf_dispatch_allocations
  MODIFY COLUMN allocation_type ENUM('dispatch','processing','rejection','correction')
  NOT NULL DEFAULT 'dispatch';
