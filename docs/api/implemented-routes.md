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
| GET | `/api/v1/admin/overview` | Admin | Read live client totals, account-approval queue, Form 1 reviews, and recent registrations |
| GET | `/api/v1/admin/users` | Admin | Search/filter client accounts and status counts |
| GET | `/api/v1/admin/users/:id` | Admin | Read a client account detail |
| PATCH | `/api/v1/admin/users/:id/status` | Admin + CSRF | Approve, disable, or restore a client; append audit event |
| GET | `/api/v1/admin/drivers` | Admin | List driver accounts and access counts |
| POST | `/api/v1/admin/drivers` | Admin + CSRF | Create an active driver account using a bcrypt-hashed password and audit the action |
| PATCH | `/api/v1/admin/drivers/:id/status` | Admin + CSRF | Disable or restore driver access; append audit event |
| GET | `/api/v1/admin/documents` | Admin | List statutory documents with pending, approved, changes-requested, expired, expiring or all filters |
| PATCH | `/api/v1/admin/documents/:id/review` | Admin + CSRF | Approve a document or request changes with a required note; append audit event |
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
| PATCH | `/api/v1/clients/me/pickups/:pickupId/confirm` | Owning client + CSRF | Confirm receipt after accepted admin evidence review, or dispute with a required note; confirmation completes the pickup |
| GET | `/api/v1/admin/pickups` | Admin | Read pickup queue and active driver choices |
| PATCH | `/api/v1/admin/pickups/:pickupId/assign` | Admin + CSRF | Assign one active driver, vehicle and future schedule to a new request |
| PATCH | `/api/v1/admin/pickups/:pickupId/review` | Admin + CSRF | Review exact-weight, in-geofence driver submissions or record a reasoned exception; acceptance sends it to the client for confirmation |
| GET | `/api/v1/driver/pickups` | Active driver | Read only pickups assigned to the signed-in driver |
| POST | `/api/v1/driver/pickups/:pickupId/submit` | Assigned driver + CSRF | Submit actual per-source weights and one-time foreground GPS; stale, inaccurate, out-of-geofence and weight-variance cases are marked for exception review |
| POST | `/api/v1/driver/pickups/:pickupId/photo` | Assigned driver + CSRF | Upload one JPEG, PNG or WebP pickup photo (5 MB max); development-only private local storage with signature validation and SHA-256 |
| GET | `/api/v1/pickup-evidence/:pickupId/photo` | Pickup client, assigned driver or admin | Stream a photo after authorization; private/no-store response and audited access |
| GET | `/api/v1/pickup-evidence/:pickupId/photo` | Pickup client, assigned driver or admin | Stream photo after authorization; response is private/no-store and access is audited |

Form 1 currently supports the company/facility fields, three contacts with verification kept explicitly separate, optional complete geofence bounds, initial submissions, versioned edit requests, admin approval/return remarks and audit events. Dynamic administrator-defined fields and evidence-based contact verification are not implemented yet.

Form 4 has a first document-register slice. Clients can submit versioned statutory documents with validity dates and renewal-applied status. Admins can approve or request changes, and authorized users can download evidence. Migration `009_statutory_documents.sql` is required. Local files are supported only in development; durable production private storage, OCR/extraction, configurable alert schedules, renewal reminders, and extended custom fields remain pending.

Form 3 generation, pickup requests, driver submission, photo evidence and client confirmation are implemented: clients can append measurements and request pickup from their own approved streams; drivers can submit actual weights, consented one-time GPS and private photo evidence; admins review records; clients confirm receipt or dispute with a note. Accepted evidence only completes after client confirmation. Migrations `004_daily_waste_logs.sql` through `008_pickup_client_confirmation.sql` are required in order.

Driver submissions record actual weights, a consented one-time GPS reading and one private pickup photo. The server checks freshness, accuracy and the approved client geofence; anomalous readings or weight variance move the pickup to `exception`. An admin can review exact-weight, in-geofence reports or flag an exception with a reason. After accepted review, the owning client can confirm receipt to complete the pickup or dispute it with a note; a disputed pickup returns to the admin queue and must be re-reviewed. Local private-file storage works for development only; production uploads are disabled until durable object storage is selected and configured. Still pending: production object storage, verified-recipient OTP delivery, supervisor facility scopes, documents, MRF ledger, notifications, exports, AI/provider adapters, WebSockets, and OpenAPI generation. Route presence is not inferred from the proposed requirements contract.
