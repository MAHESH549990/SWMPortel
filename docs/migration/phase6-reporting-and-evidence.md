# Phase 6: Evidence, reporting and audit trail

## Admin workspace

- **Operational reports** at `/admin/reports`: IST date filters plus optional client, facility and waste-stream filters; shows measured, client-confirmed collected, MRF received and dispatched weights; includes opening/closing MRF balance, category movement and a current ledger-versus-source-lot reconciliation exception list.
- **Evidence register** at `/admin/evidence`: searches Form 3 daily measurements, pickup workflow/evidence, Form 4 documents and MRF ledger movements. Supports section, client, category, facility, text/record ID and date filters. Statutory documents can be filtered by validity overlap or upload date. Results page 50 at a time and provide protected download links where files exist, empty states where data is absent, CSV export (capped at 5,000 rows with a truncation notice) and browser print/Save as PDF.
- **Audit activity** at `/admin/audit`: date and event filters, actor and target labels, cursor-based older-event loading, and redaction of sensitive-key values in stored JSON details. Evidence CSV exports also create an audit event.
- The admin landing page now shows the latest aggregate material-flow figures and links to the detailed reports.

## Implemented API

- `GET /api/v1/admin/insights/filters`
- `GET /api/v1/admin/insights/reports/overview` (compact admin-home totals)
- `GET /api/v1/admin/insights/evidence`
- `POST /api/v1/admin/insights/evidence/export.csv` (session, admin role and CSRF required)
- `GET /api/v1/admin/insights/reports/summary`
- `GET /api/v1/admin/audit-log` (supports `limit`, `before`, `type`, `dateFrom`, `dateTo`)

All report and evidence reads require an authenticated administrator. Timestamp filters use half-open ranges converted from Asia/Kolkata dates to UTC. CSV values are quoted and formula-prefixed cells are neutralized. The existing private download endpoints continue to enforce authorization.

## Metric definitions and limits

- **Measured** uses Form 3 measured dates. **Collected** uses source-log weights from pickups in completed and client-confirmed state. **Received** and **dispatched** use MRF ledger movements. These are separate stages and must not be summed together.
- Opening and closing balances are calculated from signed MRF movements; the client filter uses FIFO source-lot allocations so pooled dispatches are attributed by their recorded lot allocations. A client-filtered reconciliation is intentionally omitted because the current reconciliation is facility-wide.
- The reconciliation compares the current signed ledger with remaining receipt-lot quantity and flags negative values or differences. It does not assert legal compliance or independently verify source evidence.
- Recovery, post-acceptance rejection and processing loss are not yet recorded as workflows, so the report returns them as unavailable rather than zero. Form 5 documentary evidence and MRF weighbridge/recycler attachments are not yet captured; the evidence register therefore searches only the currently implemented records and displays references where there is no attached file.
- Printable output uses the browser print dialog; select **Save as PDF** there. This is not a digitally signed or tamper-proof report.

No additional migration is required for Phase 6. The application still requires the earlier schema, including migration 010 for MRF reports. Run the database migrations deliberately against the intended development/staging DB; this phase has not changed or migrated a live database.
