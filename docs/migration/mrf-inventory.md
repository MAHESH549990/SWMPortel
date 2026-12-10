# MRF inventory and material operations

The MRF module depends on migrations `010_mrf_inventory_ledger.sql` through `013_mrf_quality_and_recycler_receipts.sql`, applied in numeric order to an isolated development or staging database. The Node `/ready` endpoint reports the first required migration it detects. It is a read-only check and never applies schema changes.

Migration 012 extends the operation enum with `dispatch` and the lot-allocation enum with `correction`. Migration 013 creates the inbound quality-assessment and recycler-receipt records. Earlier partial migration attempts must be inspected and repaired statement by statement; do not blindly rerun 011–013.

## Workflow

1. An administrator creates an MRF facility and selects it for stock operations.
2. A completed pickup becomes eligible after driver evidence review, photo upload and client confirmation.
3. Before accepting a pickup, an administrator may record pre-acceptance rejected weights by category and destination. Receipt stores the accepted remainder; rejected weight is not added to stock.
4. Receipt movements create accepted stock lots linked to the pickup and operation.
5. Post-acceptance rejections, processing input and dispatch are outflows allocated FIFO against available lots. Insufficient weight is rejected in the transaction.
6. Processing requires `input = recovered + loss` to 0.001 kg. It writes a source-category debit and, for nonzero recovery, a new output-category credit lot.
7. Corrections append inverse movements. An inbound lot cannot be reversed while it has downstream allocations. The correction allocation consumes the original lot, preventing its old weight from remaining available.
8. Operation and movement history remain append-only. Audit events retain actor, reason, request ID and linked operation IDs.
9. An administrator can attach a quality grade and private evidence to an inbound lot. A recycler receipt records the received weight against a dispatch; variance requires an explanation and does not rewrite inventory movements.

## Quantities and reports

Weights use `DECIMAL(16,3)` and the ledger service converts values to integer milli-kilograms for allocation and balancing. Ledger `stock_effect` determines signed inventory; legacy movement types provide the migration backfill fallback. The report shows measured, collected, accepted receipt, dispatch, recovered output, post-acceptance rejection, processing loss, opening and closing values separately; those lifecycle stages must not be summed into one total.

Reconciliation compares signed ledger balance with available inbound lots after FIFO allocations. Processing and correction entries are included. Client-specific MRF values may be unavailable when pooled or transformed stock cannot be attributed safely; the report labels that as unavailable rather than reporting zero. Admin facility reconciliation remains facility-wide.

## Required verification before deployment

- Apply migrations 010–013 to staging only after migrations 001–009 and a verified restore drill.
- Verify `/ready` reports `{"status":"ready"}` against that staging database.
- Exercise duplicate receipt, pre/post rejection boundaries, processing mass balance, FIFO dispatch, correction of used/unused lots, concurrent outflows, quality assessments, recycler weight variances, and reconciliation with synthetic data.
- Check audit attribution and reports after each operation; remove all synthetic rows/files from staging after acceptance.
- Do not apply these migrations or run write workflows against the live organization database without a separately approved release, backup and recovery plan.
