# Implemented API routes (current Node slice)

All routes are same-origin JSON under `/api/v1`. Errors use `{ "error": { "code", "message", "requestId" } }`; successful responses use `{ "data", "message?" }`. Session mutations require a valid `X-CSRF-Token` obtained from `/auth/csrf` (or returned after login). Every protected request re-reads account status and role from `users`.

| Method | Route | Access | Purpose |
|---|---|---|---|
| GET | `/health` | Public | Process liveness; no database check |
| GET | `/ready` | Public | Database and required-schema readiness |
| GET | `/api/v1/auth/csrf` | Public session | Issue the session CSRF token |
| POST | `/api/v1/auth/signup` | Public + CSRF | Create a pending client request only |
| POST | `/api/v1/auth/login` | Public + CSRF + rate limits | Authenticate active account and rotate session |
| POST | `/api/v1/auth/logout` | Signed in + CSRF | Revoke current session |
| GET | `/api/v1/auth/me` | Signed in | Return current active user |
| GET | `/api/v1/notifications/me` | Signed in | Read the current user’s latest 50 notifications and unread count |
| PATCH | `/api/v1/notifications/me/:id/read` | Signed in + CSRF | Mark one owned notification as read |
| PATCH | `/api/v1/notifications/me/read-all` | Signed in + CSRF | Mark the current user’s unread notifications as read |
| GET | `/api/v1/admin/overview` | Admin | Read live client totals, account-approval queue, Form 1 reviews, and recent registrations |
| GET | `/api/v1/admin/users` | Admin | Search/filter client accounts and status counts |
| GET | `/api/v1/admin/users/:id` | Admin | Read a client account detail |
| PATCH | `/api/v1/admin/users/:id/status` | Admin + CSRF | Approve, disable, or restore a client; append audit event |
| GET | `/api/v1/admin/drivers` | Admin | List driver accounts and access counts |
| POST | `/api/v1/admin/drivers` | Admin + CSRF | Create an active driver account using a bcrypt-hashed password and audit the action |
| PATCH | `/api/v1/admin/drivers/:id/status` | Admin + CSRF | Disable or restore driver access; append audit event |
| GET | `/api/v1/admin/documents` | Admin | List statutory documents with pending, approved, changes-requested, expired, expiring or all filters |
| PATCH | `/api/v1/admin/documents/:id/review` | Admin + CSRF | Approve a document or request changes with a required note; append audit event |
| GET | `/api/v1/admin/mrf` | Admin | Read facilities, enabled waste streams, balances, movement history, eligible pickups and operation register |
| POST | `/api/v1/admin/mrf/quality-assessments` | Admin + CSRF | Append a quality grade, sample/contamination weights and moisture result to an inbound stock lot |
| POST | `/api/v1/admin/mrf/recycler-receipts` | Admin + CSRF | Confirm recycler-received weight and reference against a dispatch; discrepancies require remarks |
| POST | `/api/v1/admin/mrf/evidence/:entityType/:entityId` | Admin + CSRF | Upload a private PDF/image to a quality assessment or recycler receipt |
| GET | `/api/v1/evidence-files/:id` | Admin for MRF attachments | Download a private MRF attachment after role and parent-record checks; access is audited |
| POST | `/api/v1/admin/mrf/facilities` | Admin + CSRF | Create an MRF facility |
| POST | `/api/v1/admin/mrf/receipts/:pickupId` | Admin + CSRF | Record accepted stock for a completed, reviewed, photo-backed and client-confirmed pickup |
| POST | `/api/v1/admin/mrf/rejections/pre-acceptance` | Admin + CSRF | Record rejected pickup weight before accepted material is receipted |
| POST | `/api/v1/admin/mrf/rejections/post-acceptance` | Admin + CSRF | Record audited stock outflow allocated against available source lots |
| POST | `/api/v1/admin/mrf/processing` | Admin + CSRF | Record FIFO input, recovered output and balanced processing loss |
| POST | `/api/v1/admin/mrf/dispatches` | Admin + CSRF | Dispatch stock to a counterparty with FIFO source-lot allocation |
| POST | `/api/v1/admin/mrf/operations/:operationId/corrections` | Admin + CSRF | Append compensating movements; never overwrite the original operation |
| GET | `/api/v1/admin/insights/filters` | Admin | Read authorized filter options for reports and evidence search |
| GET | `/api/v1/admin/insights/reports/overview` | Admin | Read organization-wide operational material-flow totals |
| GET | `/api/v1/admin/insights/reports/summary` | Admin | Read date/client/facility/category-filtered report totals and facility-wide ledger reconciliation |
| GET | `/api/v1/admin/compliance/rules` | Admin | List document-expiry and measured-weight alert rules |
| POST | `/api/v1/admin/compliance/rules` | Admin + CSRF | Save an alert rule and append an audit event |
| GET | `/api/v1/admin/compliance/findings` | Admin | Review current alerts derived from approved records |
| POST | `/api/v1/admin/compliance/run` | Admin + CSRF | Process the daily reminder run once; notifications and email outbox writes are idempotent |
| GET | `/api/v1/admin/insights/evidence` | Admin | Search paginated evidence records across implemented sections |
| POST | `/api/v1/admin/insights/evidence/export.csv` | Admin + CSRF | Export the filtered evidence register and append an audit event |
| GET | `/api/v1/admin/profile-requests` | Admin | List pending Form 1 profile requests |
| PATCH | `/api/v1/admin/profile-requests/:requestId` | Admin + CSRF | Approve or return a client profile request; audit the decision |
| GET | `/api/v1/admin/audit-log` | Admin | Read the latest account audit events |
| GET | `/api/v1/clients/me/profile` | Active client | Read own Form 1 profile and pending review status |
| PUT | `/api/v1/clients/me/profile` | Active client + CSRF | Save initial draft, submit initial profile, or request a reviewed change |
| GET | `/api/v1/clients/me/daily-waste-logs` | Active client | Read own immutable Form 3 daily measurements |
| POST | `/api/v1/clients/me/daily-waste-logs` | Active client + CSRF | Record a measured entry against an approved waste stream |
| GET | `/api/v1/clients/me/statutory-documents` | Active client | List own Form 4 document versions and review status |
| POST | `/api/v1/clients/me/statutory-documents` | Active client + CSRF | Upload a PDF/image with validity metadata for administrator review; development storage only |
| GET | `/api/v1/document-files/:id` | Owning client or admin | Download private evidence after an ownership check |
| GET | `/api/v1/admin/daily-waste-logs` | Admin | Read the latest measured client records |
| GET | `/api/v1/clients/me/pickups` | Active client | Read own approved-stream logs with unallocated measured weight and pickup history |
| POST | `/api/v1/clients/me/pickups` | Active client + CSRF | Request pickup for partial/full quantities from own measured logs; reject over-allocation |
| PATCH | `/api/v1/clients/me/pickups/:pickupId/cancel` | Owning client + CSRF | Cancel a request before driver assignment and release its allocation |
| PATCH | `/api/v1/clients/me/pickups/:pickupId/confirm` | Owning client + CSRF | Confirm receipt after accepted review or dispute with a required note; production requires a verified-recipient OTP |
| GET | `/api/v1/admin/pickups` | Admin | Read pickup queue and active driver choices |
| PATCH | `/api/v1/admin/pickups/:pickupId/assign` | Admin + CSRF | Assign one active driver, vehicle and future schedule to a new request |
| PATCH | `/api/v1/admin/pickups/:pickupId/review` | Admin + CSRF | Review exact-weight, in-geofence driver submissions or record a reasoned exception; acceptance sends it to the client for confirmation |
| GET | `/api/v1/driver/pickups` | Active driver | Read only pickups assigned to the signed-in driver |
| GET | `/api/v1/staff/me/access` | Supervisor or municipal staff | Read assigned client/facility IDs and tab permissions |
| GET | `/api/v1/staff/clients` | Scoped supervisor/municipal staff | Read assigned client directory entries only |
| GET | `/api/v1/staff/facilities` | Scoped supervisor/municipal staff | Read assigned MRF facility directory only |
| GET | `/api/v1/staff/facilities/:facilityId/movements` | Facility-scoped supervisor/municipal staff | Read assigned facility stock movements; out-of-scope facilities return not found |
| GET | `/api/v1/staff/pickup-assignments` | Supervisor + `pickup_assignments` tab + client scope | List new pickup requests from assigned clients and active driver names |
| PATCH | `/api/v1/staff/pickup-assignments/:pickupId` | Supervisor + `pickup_assignments` tab + client scope + CSRF | Assign an active driver, vehicle and future IST schedule to a new request; records an audit event |
| GET | `/api/v1/staff/pickup-reviews` | Supervisor + `pickup_review` tab + client scope | List only assigned pickups awaiting supervisor review |
| PATCH | `/api/v1/staff/pickup-reviews/:pickupId` | Supervisor + `pickup_review` tab + client scope + CSRF | Accept valid evidence or flag an exception with an audit event |
| GET | `/api/v1/staff/municipal-summary` | Municipal staff + `municipal_reports` tab | Read Form 3 totals for assigned clients and stock for assigned facilities |
| POST | `/api/v1/driver/pickups/:pickupId/submit` | Assigned driver + CSRF | Submit actual per-source weights and one-time foreground GPS; stale, inaccurate, out-of-geofence and weight-variance cases are marked for exception review |
| POST | `/api/v1/driver/pickups/:pickupId/photo` | Assigned driver + CSRF | Upload one JPEG, PNG or WebP pickup photo (5 MB max); development-only private local storage with signature validation and SHA-256 |
| POST | `/api/v1/clients/me/pickups/:pickupId/confirmation-code` | Owning client + CSRF + production email OTP | Send a short-lived one-time receipt code to verified primary contact |
| GET | `/api/v1/pickup-evidence/:pickupId/photo` | Pickup client, assigned driver, admin, or scoped supervisor with `pickup_review` | Stream a private photo after an ownership/scope check; access is audited |

Form 1 currently supports the company/facility fields, three contacts with verification kept explicitly separate, optional complete geofence bounds, initial submissions, versioned edit requests, admin approval/return remarks and audit events. Dynamic administrator-defined fields are included in the current implementation and require migration `011_remaining_workflows.sql`.

Form 4 has a document-register slice. Clients can submit versioned statutory documents with validity dates and renewal-applied status. Admins can approve or request changes, and authorized users can download evidence. Migration `009_statutory_documents.sql` is required. Local files are supported only in development; production object storage and OCR/extraction remain pending. Document expiry rules and measured-weight alerts are configurable by admins; automatic reminder processing is opt-in with `ENABLE_COMPLIANCE_REMINDERS=true`.

Form 3 generation, pickup requests, driver submission, photo evidence and client confirmation are implemented: clients can append measurements and request pickup from their own approved streams; drivers can submit actual weights, consented one-time GPS and private photo evidence; admins review records; clients confirm receipt or dispute with a note. Accepted evidence only completes after client confirmation. Migrations `004_daily_waste_logs.sql` through `008_pickup_client_confirmation.sql` are required in order.

Driver submissions record actual weights, a consented one-time GPS reading and one private pickup photo. The server checks freshness, accuracy and the approved client geofence; anomalous readings or weight variance move the pickup to `exception`. An admin can review exact-weight, in-geofence reports or flag an exception with a reason. After accepted review, the owning client can confirm receipt to complete the pickup or dispute it with a note; a disputed pickup returns to the admin queue and must be re-reviewed. Local private-file storage works for development only; production uploads are disabled until durable object storage is selected and configured.

## Phase 7 additions and limits

- Forms 1–5 support administrator-defined, versioned fields with server-side validation. Dynamic definitions and additional values are part of migration `011_remaining_workflows.sql`.
- Form 5 endpoints are `GET/POST /api/v1/clients/me/documentary-evidence`, `PUT /api/v1/clients/me/documentary-evidence/:id`, `POST /api/v1/clients/me/documentary-evidence/:id/attachments`, `POST /api/v1/clients/me/documentary-evidence/:id/submit`, `GET /api/v1/admin/documentary-evidence`, `PATCH /api/v1/admin/documentary-evidence/:id/review`, and `POST /api/v1/admin/documentary-evidence/export.csv`. Attachments use private storage and ownership checks.
- Scoped supervisors can review assigned pickups and inspect their private photos. Municipal staff have a read-only Form 3 and facility stock summary. Both features require explicit tab permission plus server-checked client/facility scopes.
- The notification inbox and durable email outbox have an API and client header UI. The email worker requires configured Resend credentials and migration `011`; reminder processing can be scheduled by setting `ENABLE_COMPLIANCE_REMINDERS=true`.
- MRF quality assessment, private evidence, and recycler receipt reconciliation use migration `013_mrf_quality_and_recycler_receipts.sql`. Production object storage setup, full OpenAPI payload coverage, operator guides, and database-backed end-to-end acceptance also remain.
- API presence and local tests do not establish that a migration is applied or that a cloud database is safe for test writes. Apply migration `011` only to confirmed staging with a verified backup and restore plan.
