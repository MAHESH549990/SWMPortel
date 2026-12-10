-- Add an explicit MRF operation type for dispatches so the append-only
-- correction workflow can reference the original operation by ID.
-- Apply only after 011_remaining_workflows.sql on an isolated staging DB.
ALTER TABLE mrf_operations
  MODIFY COLUMN transaction_type ENUM(
    'receipt','rejection_pre_acceptance','rejection_post_acceptance',
    'processing','dispatch','correction','recycler_receipt'
  ) NOT NULL;

ALTER TABLE mrf_dispatch_allocations
  MODIFY COLUMN allocation_type ENUM('dispatch','processing','rejection','correction')
  NOT NULL DEFAULT 'dispatch';
