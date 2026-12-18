# Implemented API routes (current Node slice)

Routes are same-origin under `/api/v1`. Uploads and downloads can be binary. For MRF recipient and dispatch submissions, send a private file with base64 UTF-8 JSON in `X-Document-Metadata`. Errors use `{ "error": { "code", "message", "requestId" } }`; successful responses use `{ "data", "message?" }`. Session mutations require a valid `X-CSRF-Token` obtained from `/auth/csrf` (or returned after login). Every protected request re-reads account status and role from `users`.

| Method | Route | Access | Purpose |
|---|---|---|---|
| GET | `/api/v1/bags?date=YYYY-MM-DD` | Admin or owner | Daily register, totals, current stock and paginated labels. Optional clientId and page |
| GET | `/api/v1/bags/{bagId}/stamps` | Admin or owner | Chronological custody stages |
| POST | `/api/v1/bags/types` | Admin + CSRF | Activate client, colour, maximum weight and supply settings |
| POST | `/api/v1/bags/stock` | Admin or owning client + CSRF | Issue bags, report damage, enable or disable rules. Clients may only report damage |
| POST | `/api/v1/driver/pickups/{pickupId}/bag-issue` | Assigned driver | Report expected versus observed counts before collection |
| GET | `/api/v1/admin/audit-log` | Admin | Read the latest account audit events |
| GET | `/api/v1/admin/compliance/findings` | Admin | List current compliance findings |
| GET | `/api/v1/admin/compliance/rules` | Admin | List alert rules, email configuration status and aggregate queue counts |
| POST | `/api/v1/admin/compliance/rules` | Admin + CSRF | Save a compliance alert rule |
| POST | `/api/v1/admin/compliance/run` | Admin + CSRF | Run the idempotent compliance, overdue-pickup and stale-GPS alert check |
| GET | `/api/v1/admin/daily-waste-logs` | Admin | Read the latest measured client records |
| GET | `/api/v1/admin/documentary-evidence` | Admin | Search Form 5 evidence records |
| PATCH | `/api/v1/admin/documentary-evidence/{id}/review` | Admin + CSRF | Approve or return Form 5 evidence |
| POST | `/api/v1/admin/documentary-evidence/export.csv` | Admin + CSRF | Export filtered Form 5 evidence |
| GET | `/api/v1/admin/documents/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD&page=1` | Admin | Compare submitted and approved expiry dates, including pending submissions and reported renewals |
| GET | `/api/v1/admin/documents` | Admin | List statutory documents with pending, approved, changes-requested, expired, expiring or all filters |
| POST | `/api/v1/admin/documents/{id}/ai-analysis` | Admin + CSRF + explicit external-processing confirmation | Send a pending Form 4 file to configured OpenAI for advisory extraction; stores the result separately and never changes review status |
| PATCH | `/api/v1/admin/documents/{id}/review` | Admin + CSRF | Approval requires `datesChecked`, an intact original and no unresolved unreadable pages. Requesting changes requires a note. |
| GET | `/api/v1/admin/drivers` | Admin | List driver accounts and access counts |
| POST | `/api/v1/admin/drivers` | Admin + CSRF | Create an active driver account, hash its password, and queue work-email verification when email is enabled |
| PATCH | `/api/v1/admin/drivers/{id}/status` | Admin + CSRF | Disable or restore driver access; append audit event |
| GET | `/api/v1/admin/insights/evidence` | Admin | Search the evidence register |
| POST | `/api/v1/admin/insights/evidence/export.csv` | Admin + CSRF | Export filtered evidence records as CSV |
| GET | `/api/v1/admin/insights/filters` | Admin | Read report and evidence filter options |
| GET | `/api/v1/admin/insights/reports/overview` | Admin | Read operational overview totals |
| GET | `/api/v1/admin/insights/reports/summary` | Admin | Read filtered operational totals and reconciliation |
| GET | `/api/v1/admin/mrf` | Admin | Read MRF facilities, balances, movements and operations |
| GET | `/api/v1/admin/mrf/vendors/{facilityId}` | Admin or scoped MRF supervisor | Recipient reviews and dispatch history with source lots |
| POST | `/api/v1/admin/mrf/vendors` | Admin or scoped MRF supervisor + CSRF | Submit a recipient and authorization document |
| PATCH | `/api/v1/admin/mrf/vendors/{id}/review` | Admin + CSRF | Approve after download, reject or revoke with reason |
| GET | `/api/v1/admin/mrf/proofs/{id}` | Admin or scoped MRF supervisor | Download private evidence with an audit entry |
| POST | `/api/v1/admin/mrf/dispatches` | Admin or scoped MRF supervisor + CSRF | Record a reviewed recipient, transport proof and FIFO allocations |
| POST | `/api/v1/admin/mrf/evidence/{entityType}/{entityId}` | Admin or scoped MRF supervisor + CSRF | Upload private MRF quality or recycler evidence |
| POST | `/api/v1/admin/mrf/facilities` | Admin + CSRF | Create an MRF facility |
| POST | `/api/v1/admin/mrf/operations/{operationId}/corrections` | Admin + CSRF | Append a compensating MRF correction |
| POST | `/api/v1/admin/mrf/processing` | Admin + CSRF | Record processing input, recovered output and loss |
| POST | `/api/v1/admin/mrf/quality-assessments` | Admin or scoped MRF supervisor + CSRF | Record a quality assessment for an inbound movement |
| POST | `/api/v1/admin/mrf/receipts/{pickupId}` | Admin + CSRF | Receive an eligible pickup into MRF stock |
| POST | `/api/v1/admin/mrf/recycler-receipts` | Admin or scoped MRF supervisor + CSRF | Reconcile a recycler receipt to a dispatch |
| POST | `/api/v1/admin/mrf/rejections/post-acceptance` | Admin + CSRF | Record post-acceptance stock rejection |
| POST | `/api/v1/admin/mrf/rejections/pre-acceptance` | Admin + CSRF | Record rejection before receipt |
| GET | `/api/v1/admin/overview` | Admin | Read live client totals, account-approval queue, Form 1 reviews, and recent registrations |
| GET | `/api/v1/admin/pickups` | Admin | Read pickup queue and active driver choices |
| GET | `/api/v1/admin/pickups/tracking` | Admin | Read the latest consented driver locations and pickup geofence status |
| PATCH | `/api/v1/admin/pickups/{pickupId}/assign` | Admin + CSRF | Assign one active driver, vehicle and future schedule to a new request |
| PATCH | `/api/v1/admin/pickups/{pickupId}/review` | Admin + CSRF | Accept matched evidence, flag a discrepancy or request correction with a reason and current revision |
| GET | `/api/v1/admin/profile-requests` | Admin | List pending Form 1 profile requests |
| PATCH | `/api/v1/admin/profile-requests/{requestId}` | Admin + CSRF | Approve or return a client profile request; audit the decision |
| GET | `/api/v1/admin/staff-access` | Admin | List scoped supervisor and municipal accounts |
| POST | `/api/v1/admin/staff-access` | Admin + CSRF | Create a scoped staff account |
| PUT | `/api/v1/admin/staff-access/{userId}` | Admin + CSRF | Replace a staff account scope and tab grants |
| GET | `/api/v1/admin/users` | Admin | Search/filter client accounts and status counts |
| GET | `/api/v1/admin/users/{id}` | Admin | Read a client account detail |
| PATCH | `/api/v1/admin/users/{id}/status` | Admin + CSRF | Approve, disable, or restore a client; append audit event |
| POST | `/api/v1/admin/waste/categories` | Admin + CSRF | Create a waste category |
| PATCH | `/api/v1/admin/waste/categories/{id}` | Admin + CSRF | Enable or archive a waste category |
| GET | `/api/v1/admin/waste/disclosure-requests` | Admin | List Form 2 review requests |
| PATCH | `/api/v1/admin/waste/disclosure-requests/{requestId}/review` | Admin + CSRF | Approve or reject a Form 2 request |
| POST | `/api/v1/admin/waste/fields` | Admin + CSRF | Create a versioned dynamic field |
| PATCH | `/api/v1/admin/waste/fields/{id}` | Admin + CSRF | Archive a dynamic field without deleting history |
| GET | `/api/v1/admin/waste/settings` | Admin | Read waste categories and dynamic fields |
| GET | `/api/v1/auth/csrf` | Public session | Issue the session CSRF token |
| POST | `/api/v1/auth/mobile/login` | Public + rate limits | Create a short-lived bearer session for an active driver; the returned token is stored only as a keyed hash on the server |
| POST | `/api/v1/auth/mobile/logout` | Active driver + bearer token | Revoke the current driver mobile session |
| POST | `/api/v1/auth/contact-verification/request` | Client + CSRF | Queue a verification link for the approved Form 1 primary contact when delivery is enabled |
| POST | `/api/v1/auth/email-verification/complete` | Public + CSRF | Verify the account or primary contact named by the single-use link |
| POST | `/api/v1/auth/email-verification/request` | Public + CSRF | Request an email verification link |
| POST | `/api/v1/auth/login` | Public + CSRF + rate limits | Authenticate active account and rotate session |
| POST | `/api/v1/auth/logout` | Signed in + CSRF | Revoke current session |
| GET | `/api/v1/auth/me` | Signed in with web cookie or driver bearer | Return current active user |
| POST | `/api/v1/auth/password-reset/complete` | Public + CSRF | Complete a password reset |
| POST | `/api/v1/auth/password-reset/request` | Public + CSRF | Request a password reset email |
| POST | `/api/v1/auth/password/change` | Signed in + CSRF | Change the signed-in account password |
| POST | `/api/v1/auth/signup` | Public + CSRF | Create a pending client request only |
| GET | `/api/v1/clients/me/daily-waste-logs` | Active client | Read own immutable Form 3 daily measurements |
| POST | `/api/v1/clients/me/daily-waste-logs` | Active client + CSRF | Record a measured entry against an approved waste stream |
| GET | `/api/v1/clients/me/documentary-evidence` | Active client | List own Form 5 evidence |
| POST | `/api/v1/clients/me/documentary-evidence` | Active client + CSRF | Create a Form 5 evidence draft |
| PUT | `/api/v1/clients/me/documentary-evidence/{id}` | Active client + CSRF | Update a Form 5 evidence draft |
| POST | `/api/v1/clients/me/documentary-evidence/{id}/attachments` | Active client + CSRF | Attach a private file to a Form 5 draft |
| POST | `/api/v1/clients/me/documentary-evidence/{id}/submit` | Active client + CSRF | Submit Form 5 evidence for review |
| GET | `/api/v1/clients/me/pickups` | Active client | Read own approved-stream logs with unallocated measured weight and pickup history |
| POST | `/api/v1/clients/me/pickups` | Active client + CSRF | Request pickup for partial/full quantities from own measured logs; reject over-allocation |
| PATCH | `/api/v1/clients/me/pickups/{pickupId}/cancel` | Owning client + CSRF | Cancel a request before driver assignment and release its allocation |
| PATCH | `/api/v1/clients/me/pickups/{pickupId}/confirm` | Owning client + CSRF | Confirm receipt after accepted review or dispute with a required note; production requires a verified-recipient OTP |
| POST | `/api/v1/clients/me/pickups/{pickupId}/confirmation-code` | Owning client + CSRF + production email OTP | Send a short-lived one-time receipt code to verified primary contact |
| GET | `/api/v1/clients/me/profile` | Active client | Read own Form 1, pending review and pickup email availability |
| PUT | `/api/v1/clients/me/profile` | Active client + CSRF | Save initial draft, submit initial profile, or request a reviewed change |
| GET | `/api/v1/clients/me/statutory-documents` | Active client | List own Form 4 document versions and review status |
| POST | `/api/v1/clients/me/statutory-documents` | Active client + CSRF | Upload a PDF/image with validity metadata for administrator review; development storage only |
| GET | `/api/v1/clients/me/waste-disclosures` | Active client | List own Form 2 disclosures |
| POST | `/api/v1/clients/me/waste-disclosures` | Active client + CSRF | Submit a Form 2 disclosure or edit request |
| PUT | `/api/v1/clients/me/waste-disclosures/{id}` | Active client + CSRF | Request a change to a Form 2 disclosure |
| GET | `/api/v1/document-calendar` | Client or admin | Current approved expiries by month, day and view in IST. Clients can see only their own records. |
| GET | `/api/v1/document-renewals/{documentId}` | Owning client or admin | Read application history for one approved version |
| POST | `/api/v1/document-renewals/{documentId}` | Owning client + CSRF | Submit a private PDF or image. An accepted or pending application cannot be replaced. |
| GET | `/api/v1/document-renewals/{documentId}/{attemptId}/file` | Owning client or admin | Download an integrity-checked proof for this version |
| PATCH | `/api/v1/document-renewals/{documentId}/{attemptId}/review` | Admin + CSRF | Confirm a check, record remarks and optionally pause reminders for a verified application |
| GET | `/api/v1/document-files/{id}` | Owning client or admin | Download private evidence after an ownership check |
| GET | `/api/v1/document-files/{id}/reading?page=1` | Owning client or admin | Read a verified private copy of the latest saved text or flag for one page |
| PUT | `/api/v1/document-files/{id}/reading` | Admin + CSRF | Append a checked reading or an unreadable-page flag to a pending document, subject to a version check |
| GET | `/api/v1/driver/pickups` | Active driver + web cookie or mobile bearer | Read only pickups assigned to the signed-in driver |
| POST | `/api/v1/driver/pickups/{pickupId}/tracking/start` | Assigned driver + consent + web CSRF or mobile bearer | Start/resume pickup-scoped location sharing and return its capability once |
| POST | `/api/v1/driver/pickups/{pickupId}/tracking/stop` | Assigned driver + web CSRF or mobile bearer | Pause location sharing and revoke the current upload token |
| POST | `/api/v1/location-ingest/{sessionId}` | Native location capability | Receive validated, rate-limited coordinates without a user session; capability is pickup-specific and stored as a hash |
| POST | `/api/v1/location-ingest/{sessionId}/stop` | Pickup location capability | Stop sharing and revoke that upload capability even if the short-lived mobile login has expired |
| POST | `/api/v1/driver/pickups/{pickupId}/photo` | Assigned driver + CSRF | Upload one JPEG, PNG or WebP pickup photo (5 MB max); development-only private local storage with signature validation and SHA-256 |
| POST | `/api/v1/driver/pickups/{pickupId}/submit` | Assigned driver + CSRF | Submit actual per-source weights and one-time foreground GPS; stale, inaccurate, out-of-geofence and weight-variance cases are marked for exception review |
| GET | `/api/v1/evidence-files/{id}` | Admin or scoped MRF supervisor | Download authorized private MRF evidence |
| GET | `/api/v1/admin/broadcast` | Admin | Search active client accounts for a notice |
| POST | `/api/v1/admin/broadcast/preview` | Admin + CSRF | Check notice eligibility and obtain a five-minute signed preview |
| POST | `/api/v1/admin/broadcast/send` | Admin + CSRF | Confirm a reviewed notice once and record the portal posts and queued emails |
| GET | `/api/v1/admin/broadcast/history` | Admin | List confirmed notices and channel counts |
| GET | `/api/v1/admin/broadcast/history/{id}` | Admin | Check individual posting, read, queue, provider acceptance and failure states |
| PATCH | `/api/v1/notifications/me/notice-email` | Client + CSRF | Set optional email consent for the signed-in client |
| GET | `/api/v1/notifications/me` | Signed in | Read the current user’s latest 50 notifications and unread count |
| PATCH | `/api/v1/notifications/me/{id}/read` | Signed in + CSRF | Mark one owned notification as read |
| PATCH | `/api/v1/notifications/me/read-all` | Signed in + CSRF | Mark the current user’s unread notifications as read |
| GET | `/api/v1/pickup-evidence/{pickupId}/photo` | Pickup client, assigned driver, admin, or scoped supervisor with `pickup_review` | Verify the original checksum and audit access. Use `?copy=stamped` for the GPS copy or `?revision=<id>` for an authorized archived version |
| GET | `/api/v1/pickup-evidence/{pickupId}/timeline` | Pickup client, assigned driver, admin, or scoped supervisor with `pickup_review` | Read workflow event times. Client and admin also see the MRF receipt weight when available |
| GET | `/api/v1/staff/clients` | Scoped supervisor/municipal staff | Read assigned client directory entries only |
| GET | `/api/v1/staff/facilities` | Scoped supervisor/municipal staff | Read assigned MRF facility directory only |
| GET | `/api/v1/staff/facilities/{facilityId}/movements` | Facility-scoped supervisor/municipal staff | Read assigned facility stock movements; out-of-scope facilities return not found |
| GET | `/api/v1/staff/me/access` | Supervisor or municipal staff | Read assigned client/facility IDs and tab permissions |
| GET | `/api/v1/staff/municipal-summary` | Municipal staff + `municipal_reports` tab | Read Form 3 totals for assigned clients and stock for assigned facilities |
| GET | `/api/v1/staff/pickup-assignments` | Supervisor + `pickup_assignments` tab + client scope | List new pickup requests from assigned clients and active drivers |
| GET | `/api/v1/staff/pickup-tracking` | Supervisor + `pickup_assignments` tab + client scope | Read consented location sessions for assigned clients |
| PATCH | `/api/v1/staff/pickup-assignments/{pickupId}` | Supervisor + `pickup_assignments` tab + client scope + CSRF | Assign an active driver and future collection time to a scoped pickup |
| GET | `/api/v1/staff/pickup-reviews` | Supervisor + `pickup_review` tab + client scope | List only assigned pickups awaiting supervisor review |
| PATCH | `/api/v1/staff/pickup-reviews/{pickupId}` | Supervisor + `pickup_review` tab + client scope + CSRF | Accept valid evidence or flag an exception with an audit event |
| GET | `/health` | Public | Process liveness; no database check |
| GET | `/ready` | Public | Database and required-schema readiness |
Form 1 currently supports the company/facility fields, three contacts with verification kept explicitly separate, optional complete geofence bounds, initial submissions, versioned edit requests, admin approval/return remarks and audit events. Dynamic administrator-defined fields are included in the current implementation and require migration `011_remaining_workflows.sql`.

Form 4 has a document-register slice. Clients can submit versioned statutory documents with validity dates and renewal-applied status. Admins can approve or request changes, and authorized users can download evidence. Migration `009_statutory_documents.sql` is required for the document register. Optional AI document analysis is disabled by default; when configured and explicitly authorized for a pending file, the backend sends it to OpenAI and stores an advisory separately. It never approves a document. Migration `015_statutory_document_ai_analysis.sql` stores attempts and results. Provider charges and data handling must be approved by the organization. Local files are supported only in development; production object storage is required. Document expiry rules and measured-weight alerts are configurable by admins. Opt-in checks also create idempotent alerts for overdue assigned pickups and active GPS sessions without recent updates (`ENABLE_COMPLIANCE_REMINDERS=true`).

Form 3 generation, pickup requests, driver submission, photo evidence and client confirmation are implemented: clients can append measurements and request pickup from their own approved streams; drivers can submit actual weights, consented one-time GPS and private photo evidence; admins review records; clients confirm receipt or dispute with a note. Accepted evidence only completes after client confirmation. Migrations `004_daily_waste_logs.sql` through `008_pickup_client_confirmation.sql` are required in order.

Driver submissions record actual weights, a consented one-time GPS reading and one private pickup photo. The server checks freshness, accuracy and the approved client geofence; anomalous readings or weight variance move the pickup to `exception`. An admin can review exact-weight, in-geofence reports or flag an exception with a reason. After accepted review, the owning client can confirm receipt to complete the pickup or dispute it with a note; a disputed pickup returns to the admin queue and must be re-reviewed. Local private-file storage works for development only; production uploads are disabled until durable object storage is selected and configured.

## Phase 7 additions and limits

- Forms 1–5 support administrator-defined, versioned fields with server-side validation. Dynamic definitions and additional values are part of migration `011_remaining_workflows.sql`.
- Form 5 endpoints are `GET/POST /api/v1/clients/me/documentary-evidence`, `PUT /api/v1/clients/me/documentary-evidence/:id`, `POST /api/v1/clients/me/documentary-evidence/:id/attachments`, `POST /api/v1/clients/me/documentary-evidence/:id/submit`, `GET /api/v1/admin/documentary-evidence`, `PATCH /api/v1/admin/documentary-evidence/:id/review`, and `POST /api/v1/admin/documentary-evidence/export.csv`. Attachments use private storage and ownership checks.
- Scoped supervisors can review assigned pickups and inspect their private photos. Municipal staff have a read-only Form 3 and facility stock summary. Both features require explicit tab permission plus server-checked client/facility scopes.
- The notification inbox and durable email outbox have an API and client header UI. The email worker requires configured Resend credentials and migration `011`; reminder processing checks every 15 minutes while the service is awake when `ENABLE_COMPLIANCE_REMINDERS=true`.
- MRF quality assessment, private evidence, and recycler receipt reconciliation use migration `013_mrf_quality_and_recycler_receipts.sql`. Database-backed end-to-end workflows have passed on disposable MySQL 9.3; production object storage and TiDB acceptance remain. The user guide and cost-planning worksheet are in `docs/operations/`. OpenAPI inventories 98 paths / 107 operations, with validator-aligned request schemas and typed success responses.
- GPS tracking tables use migration `014_driver_live_location.sql`. The admin page reads the latest consented position every 15 seconds. Browser GPS is foreground-only; native background tracking and locked-phone testing remain unimplemented.
- Optional Form 4 AI advice uses migration `015_statutory_document_ai_analysis.sql` and an administrator's per-document confirmation. `ENABLE_AI=false` is the default. Configure `AI_PROVIDER=openai`, `AI_API_KEY`, and `AI_MODEL` only after approving provider data handling and spend. The external provider has not been live-tested with organization documents.
- API presence and local tests do not establish that a migration is applied or that a cloud database is safe for test writes. Apply migration `011` only to confirmed staging with a verified backup and restore plan.
