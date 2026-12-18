# SWM Portal completion audit

This document tracks implementation of the owner-supplied master requirements. A feature is not called accepted until its runtime and database-dependent paths have been exercised against an isolated staging database.

The [remaining work checklist](operations/remaining-work.md) separates code gaps, release checks and recommended additions. A green readiness response does not establish full acceptance.

## Calendar integration and staging on 2026-12-18

- Integrated the date-range register from GitHub main revision `99497c2` into the existing admin calendar on the development branch. It uses a grouped version lookup for TiDB and keeps approved dates separate from pending submissions. The [API contract](api/openapi.json) covers 121 paths and 132 operations.
- The updated Node 24 build passed. The 99 automated tests, 381 disposable MySQL HTTP checks and 141 Chrome layout checks passed, including the date-range view at 360, 768 and 1366 pixels. After rollback the test checked all 45 tables, verified concurrent bag, notice and dispatch requests, then removed the disposable instance.
- TiDB staging passed 335 HTTP checks including the [client notice](operations/client-notices.md) workflow with a simulated email provider. A separate TiDB transaction then exercised the revised date-range query with three versions and verified rollback. An independent check found no users or business records in the 45 staging tables. Eight standard categories and one session remained. Sign-in attempts rose from five to eight during testing. The count of attempts using example.invalid remained two. No unrelated session or sign-in records were removed.

## Client notices on 2026-12-18

- [Client notices](operations/client-notices.md) cover individual or all active clients, exact-recipient previews, expiring confirmations, approved portal links, optional email consent, delivery history and address checks on retry. Portal delivery remains available with email off. The API contract covers 120 paths and 131 operations.
- Node 24 passed 99 tests and a Vite build. Disposable MySQL ran 374 HTTP checks with 138 browser viewport checks. Two authenticated confirmations of one notice posted once. The disabled provider test returned 503 and the simulated provider tests covered read status and consent withdrawal. All 45 tables were checked after rollback. The disposable instance was removed.
- Render health and readiness returned HTTP 200. The GitHub main revision at the time of this check was `99497c2`, with readiness checks through migration 017. The live database metadata check found the two tables from 018 and no `statutory_renewals` table. Review and apply 019 under the release plan before deploying this branch. No production data or deployment was changed.

## Private document preview on 2026-12-18

- [Document review](operations/document-review.md) now includes page navigation, PDF extraction, English OCR on the user's device, private text revisions and a manual-review hold. Approvals require a human check of the original validity dates. The contract includes 114 paths and 125 operations.
- Node 24 passed 95 tests. Isolated MySQL passed 340 HTTP checks and 129 browser viewport checks with external browser traffic blocked. The two-page PDF, clean English scan and blank-page return all ran in Chrome. These fixtures do not measure recognition accuracy on field documents. Additional languages need manual review.
- Isolated TiDB passed 303 HTTP checks. After rollback a separate connection found eight standard categories and no other rows in the 45 staging tables. Live storage, provider delivery, mobile hardware and production rollout remain separate acceptance steps.

## Renewal evidence and inbox testing on 2026-12-18

- The isolated TiDB run passed 285 HTTP checks across five roles. After rollback a separate connection counted 45 tables, eight category seeds and zero other rows. Staging received migration 019. The live database still needs 019 before deploying this branch.
- The [local demo](../README.md#run-a-temporary-demo) passed all five sign-ins. Running `npm run demo` with the installed Node 22.23.2 returned HTTP 200 for the login page, liveness and readiness. The interactive test closed on Enter. The project release runtime remains Node 24.
- Migration 019 adds [private application review](operations/renewals.md). The calendar distinguishes client declarations, pending proof and verified applications. The administrator can opt to pause new notices for the current version. The certificate stays visible with its original expiry.
- Node 24 passed 93 tests. A disposable MySQL run passed 317 HTTP checks and 114 browser viewport checks, including proof history, administrative review and client resubmission. The suite checked all 45 tables after rollback and removed the instance. The API reference now covers 113 paths and 123 operations.
- The local [Resend inbox test](operations/runbook.md#test-just-the-resend-account-inbox) requires an exact account and primary contact match for Form 1. Automated delivery tests use a simulated provider. Real mail, an organization-controlled sending domain, deployed private storage and device acceptance remain outstanding.

## Statutory expiry dates on 2026-12-14

- Form 4 now includes a calendar for the owner and administrators. Newer unapproved uploads do not displace approved dates. A reported application does not change validity. The API contract covers 110 paths and 119 operations.
- Disposable MySQL exercised authenticated owner and administrator views, denial for another client and staff roles, due today, the 90-day window, version replacement, historical evidence and single-record reminder selection. Chrome passed 102 viewport checks including admin and client date selection. Node 24 passed 90 tests, including database date conversion.

## Form 1 email and sign-out on 2026-12-14

- The server supplies email availability and pickup code requirements to the client. Disabled delivery leaves contact verification pending, keeps mandatory OTP enforced and creates no email or challenge. Administrators can inspect queue counts. The login page links existing unverified accounts to a new verification request when required.
- A shared sign-in budget previously blocked driver sign-out after heavy verification activity. Sign-out now has a separate limit for failures. Tests exercised the exhausted sign-in budget and the normal logout sequence that revokes tracking.
- Node 24 passed 89 tests and the build. Disposable MySQL and Chrome passed 256 HTTP checks, 96 viewport checks and an additional narrow-screen disabled-email case. The enabled test used the real queue with simulated provider acceptance. Live provider delivery still requires sender configuration and recipient confirmation.

## Recipient approvals and dispatch evidence on 2026-12-14

- Added [dispatch evidence and receipt checks](operations/dispatch.md) with migration 018, 109 documented paths and 118 operations. MySQL sessions now use UTC so evening collections appear on the correct IST day.
- Isolated TiDB passed **230 HTTP checks** on the five-role journey. A separate query after rollback counted 44 tables, eight default categories and zero other records. The disposable MySQL 9.3 run passed **252 HTTP checks and 96 browser viewport checks** at 360, 768 and 1366 pixels. An administrator submitted, downloaded and approved a synthetic authorization in Chrome. A supervisor dispatched 0.5 kg against it.
- The disposable server replayed migrations 001 through 018 and repeated 016 through 018. Testing included scoped downloads, expired and revoked approvals, an incorrect recycler, duplicate submission, 7 kg pooled across identifiable clients and unattributed processed lots, and rollback. Two independent authenticated requests for the same last kilogram resulted in one dispatch and zero remaining stock. Concurrent writes were tested on disposable MySQL only.
- Node 24 passed 89 tests and the production build. These checks used local private files and simulated email. No production migration or deployment was performed.

## Bag register, collection reminders and corrections on 2026-12-13

- Added [configurable packing, stock, QR and correction workflows](operations/bag-custody.md), migrations 016 and 017, and a contract covering 105 paths and 114 operations. No colours, weights, suppliers or legal seal rules are preselected.
- The five-role TiDB rehearsal passed **191 HTTP checks and 84 browser viewport checks**. It included cancellation and rebooking, matching bag codes at collection and intake, a nine-stamp trail, an exact 10 kg threshold, subtraction after confirmation and 11 kg outstanding across two dates. The second pickup was returned to the driver. The suite checked old and replacement photos and rejection of an outdated review. After rollback, a separate count across 42 tables found eight default categories and zero other rows.
- The expanded disposable MySQL 9.3 run passed **210 HTTP checks and 84 browser viewport checks**. This includes the later bag alerts, denial of another client's attempts to access labels, stamps, private files and archived photos, and interactive packing and printed-code controls. Browser checks used isolated Chrome at 360, 768 and 1366 pixels. Counts overlap with the TiDB run. The suite checked rollback across 42 tables and then tested the last remaining empty bag using two simultaneous transactions. Exactly one record was committed in the disposable database. The runner shut down the private test server and removed the directory.
- All **86 Node 24 tests** passed, including an encoded QR image decoded locally, precision checks and calendar intervals. The production frontend build passed. The npm application dependency audit found zero vulnerabilities. Migrations 016 and 017 were replayed on the temporary MySQL instance.
- No production changes were made. Physical QR labels and mobile camera scanning still need field checks. Email was simulated, photos were temporary, GPS was synthetic and no real third-party AI document processing occurred. The customer handover still depends on the [remaining checklist](operations/remaining-work.md).

## Pickup evidence and tracking follow-up on 2026-12-13

- All 80 Node 24 tests and the Vite production build passed. The application dependency audit reported zero vulnerabilities. The Docker image build still needs verification.
- The expanded [staging suite](operations/staging-acceptance.md) passed 145 HTTP checks and 78 Chrome viewport checks across the five roles. These totals include the earlier workflow. The run covered per-source quantity limits, out-of-area review, access to original and GPS-stamped evidence, the pickup timeline, admin and supervisor maps, and revocation of tracking on driver sign-out.
- The suite rolled back its transaction. An independent count across all 37 staging tables found eight default categories and zero other rows. No temporary upload directories remained. GPS and mail were simulated and files used temporary storage.
- This branch needs no new database migration. After rollout, recipients with an outstanding pickup code will need a fresh code because verification now includes the intended contact. No production rollout was performed in this check.

## Earlier isolated acceptance on 2026-12-13

- The [staging suite](operations/staging-acceptance.md) connected over verified TLS to `swm_portal_stage_6fb16081`. It passed 121 HTTP checks with the real session store and five synthetic roles. A single outer transaction rolled back, the suite checked for leftover fixture accounts, and temporary uploads were removed. The public Render pages `/ready` and `/login` returned HTTP 200 in a separate read-only check. Render reported ready.
- The first headless Chrome pass found five horizontal overflow cases across reports, audit, evidence and client profile. After the layout changes all 78 checks passed at 360, 768 and 1366 pixels. The test covered login, sign-up, 15 admin pages, six client pages and the driver, supervisor and municipal workspaces. It checked uncaught page errors, HTTP responses and page width. It did not measure visual quality or replace device testing.
- Forms 1–5 passed through approval, disclosure, daily measurement, scheduling, driver proof, supervisor review, recipient confirmation, MRF receipt, processing, dispatch, recycler confirmation and private evidence. The municipal summary and reports showed 6 kg remaining from 10 kg received, 1 kg processing loss and 3 kg dispatched.
- Fixed the supervisor MRF route guard, added primary pickup contact verification, corrected the code attempt counter, and separated session status reads from the sign-in rate limit. The suite checked invalid CSRF, unauthorized roles, an unassigned facility, duplicate allocation, failed delivery, expired and reused codes, duplicate receipt, stock limits, session revocation and reminder deduplication.
- Node 24.24.0 passed 76 tests and the Vite production build. Both npm audits reported zero vulnerabilities. Expo dependency validation, TypeScript checking, project fingerprint generation and the Android and iOS JavaScript bundle exports passed. The app skips unusable GPS samples and keeps a stop action available after login expiry.
- Removed the four older synthetic accounts and their related test records in an identity-checked transaction. A separate read across all 37 staging tables found eight seeded waste categories and zero other rows. No test uploads remained. Production data and deployment settings were unchanged.
- Added `npm run jobs:run` for an independent scheduler. A disabled run exited without work and a mocked scheduler test confirmed that duplicate reminder runs still allow pending email checks. No external scheduler was enabled.
- Independent test signatures exposed a missing final HMAC in the object-storage signer. Fixed and verified four SigV4 vectors covering two upload payloads, download and deletion. Added simulated storage round trips and mail queue tests for timeout, retry, idempotency and failure after five attempts.
- GPS samples were synthetic. The mail adapter simulated delivery, and private storage used a temporary directory. Signed native builds, real device behavior, cloud storage persistence, actual mail delivery, live AI, scheduled retries and recovery from a backup remain separate acceptance items.

## Earlier isolated staging checks on 2026-12-11

- A separate TiDB schema, `swm_portal_stage_6fb16081`, was initialized with the base schema and migrations 001–015. Chrome confirmed `/ready` returns `{"status":"ready"}` for the local Node service on port 8081. The live organization schema and records were not used for this run.
- The existing synthetic staging client `Staging Client Cleanup` completed signup/sign-in, Form 1 submission and approval, and Form 2 submission and approval. Its sample electrical/electronic stream is 12.5 kg/day, Recycle route, weekly frequency, and a staging-only recycler name. This is isolated staging data, not a customer account.
- Three synthetic client profiles were subsequently approved, including the follow-through account. The staging admin overview displayed account counts and the operational summary.
- Follow-up verification found no listener on staging port 8081 and the temporary staging config is absent. The project `.env` does not identify the authorized staging schema, so it was not used to restart the service. A locally launched Vite process reported ready but could not be reached from either the shell probe or desktop Chrome; that process was stopped. Browser-level responsive acceptance remains unverified.
- `frontend/src/App.jsx` no longer sends the server-owned Form 1 `customFieldsVersion` value in strict API payloads. The 72-test suite and Vite production build passed after this fix. Commit `235fc83` was pushed to `codex/node-migration`; it has not been merged into `main`.
- The workstation has no Android SDK/ADB available, so background GPS on a physical Android device remains unverified. Production email/object storage, OTP delivery, and iPhone native acceptance remain unverified as recorded below.

## Latest live-service and TiDB checks — 2026-12-11

- Render reports the service live. A read-only request to `/ready` returned HTTP 200 with `{"status":"ready"}`, and the public `/login` route rendered. The production startup fix is deployed on `main` in commit `d9b8972` and is included in the later live deployment.
- A read-only connection through the configured database pool confirmed the target is `swm_portal` on TiDB Serverless v8.5.3. Required tables for account scopes, Form 3, pickups, GPS tracking, MRF operations, quality/recycler receipts, statutory documents and Form 4 analysis were present. No customer rows were read; no production rows or schema were changed.
- An earlier read-only check found that the production DB account could not create a database and that the default name `swm_portal_staging` was absent. This is superseded by the separately provisioned `swm_portal_stage_6fb16081` schema and partial authenticated acceptance recorded above; that isolated run does not change production.
- Render is running in explicit reduced mode. Its environment variable names do not include an S3 bucket/endpoint/credentials or Resend API key, and the local `.env` has no S3, SMTP, Resend or OpenAI credentials. Private document storage, outbound email, and recipient-code delivery have not been accepted with real providers. Pickup OTP remains required; do not claim pickup completion is operational until email delivery is configured.
- This Windows workstation has Java but no Android SDK/ADB in `PATH` or the standard Android Studio/SDK locations; iPhone builds still require macOS/Xcode. Expo dependency installation stalled and was stopped. Native locked-screen GPS has not been tested on either platform.

## Implemented in the current Node application

- Node/Express API, React/Vite client, session authentication, CSRF checks, role middleware, rate limits, secure headers and health/readiness endpoints.
- Client signup, admin approval, profile/edit approval, Form 2 disclosure review, Form 3 measured daily logs, pickup allocation/cancellation, driver submissions with GPS/photo, pickup review and client confirmation.
- Form 4 statutory documents and administrator review; Form 5 transfer evidence, private attachments, review, search and CSV export.
- Administrator client/driver/staff directory, operational overview, pickup scheduling, document and evidence review, MRF inventory, reports and audit history.
- Supervisor/municipal staff account provisioning with client/facility scopes and tab-level permissions. Supervisors granted `pickup_assignments` can schedule new requests only for assigned clients. Supervisors granted `mrf_operations` can perform MRF transactions only within assigned facilities; pickup receipt and pre-acceptance rejection also require the linked client scope. Municipal MRF views remain read-only. Server checks cover each mutation and private evidence download.
- Role-aware notification inbox, database outbox and email adapter; private local/S3-compatible file adapters; versioned dynamic-field services; MRF ledger and lot allocation foundations.
- Administrator-configurable versioned dynamic field definitions and server-side validation are implemented for Forms 1–5; Form 5 private file fields use the private attachment flow.
- MRF operations now include pre-acceptance rejection, post-acceptance stock outflow, balanced processing input/output/loss, FIFO outflow allocation, and append-only compensating corrections. The admin page has these forms and an operation register; migration 012 extends operation/allocation enums. Reconciliation and reports include signed ledger movements and processing/rejection totals.
- Production startup requires secure URL, DB TLS CA, trusted proxy and pickup OTP. Private S3-compatible storage and transactional email are mandatory by default; `ALLOW_DEGRADED_PRODUCTION=true` allows the service to start without them while private-file and email operations remain unavailable. Use strict mode with real provider credentials before claiming full production acceptance.
- Admin compliance rules and findings cover statutory document expiry, Form 3 threshold breaches, overdue assigned pickups and stale active GPS sessions. The 15-minute reminder worker is idempotent, auditable and opt-in (`ENABLE_COMPLIANCE_REMINDERS=true`); notification and email-outbox work uses the existing durable services.
- MRF quality assessments record a grade, sample size, contaminated weight, optional moisture and private supporting evidence against an inbound ledger lot. Recycler receipt records reconcile received weight to an existing dispatch and require a reason for any variance; neither record silently changes inventory.
- Recent request error handling now logs safe development route/stack details for database errors. Pool reads without bound values use plain queries rather than TiDB prepared execution with an empty argument list; statements with values remain parameter-bound. Auth challenge expiry uses a bounded interval literal.
- `/ready` now distinguishes missing schema objects (`MIGRATION_REQUIRED`) from database authorization failures (`DATABASE_ACCESS_DENIED`), connectivity failures (`DATABASE_UNAVAILABLE`) and other readiness-query failures (`DATABASE_CHECK_FAILED`). This prevents a permission or connection issue from instructing an operator to rerun a migration.

## Still required before project handover

- [x] Run the authenticated five-role HTTP workflow in TiDB staging with isolated local files.
- [ ] Repeat private file operations against a staging object-storage bucket across a redeploy.
- [ ] Build and test the Expo driver app on Android and iPhone for background GPS. A native scaffold now exists in `mobile-driver/` with secure token storage, consent, platform permission strings, iOS background mode and Android foreground service settings. Locked-screen behavior still requires signed native builds and real device acceptance; operating systems may pause updates and force-quit tracking cannot be guaranteed.
- [x] Implement optional, administrator-initiated OpenAI analysis for pending Form 4 documents. Each request requires a per-document external-processing confirmation, validates structured output, records an audit event, and stores the advisory separately from review status. Mocked provider and route tests passed; live provider setup, spend approval and processing with approved staging documents remain unverified.
- [x] Document the GPS operations and mobile driver session APIs in `docs/api/openapi.json`. Contract tests verify operation IDs, consent/CSRF/capability-token controls and schema references.
- [x] Test expired and replayed OTPs, failed delivery, cross-role denials, unassigned facility access and disabled sessions in TiDB staging. Concurrent dispatch and cross-client download denial were tested separately on local MySQL.
- [x] Verify staging readiness through migration 015 and run the schema-dependent routes. The existing staging database was reused. No production migrations were run.
- [ ] Confirm verified email delivery, private object upload/download across redeploy, opt-in reminder scheduling/retries, backup and restore, and service readiness on staging.
- [x] Verify supervisor pickup scheduling, facility-scoped MRF operations and ledger report reconciliation in TiDB staging.
- [x] Document 100 paths and 109 operations with distinct operation IDs in OpenAPI, including the pickup timeline and the optional GPS-stamped photo copy. The role guide and cost worksheet are in `docs/operations/`.
- [x] Verify the browser workflow across five roles on staging, including keyboard login and mobile, tablet and laptop layout checks.
- [x] Repeat the build and focused unit verification using required Node 24 runtime.
- [x] Split frontend vendor chunks to remove the large main-chunk warning.
- [ ] Production DB migration/cutover and secret changes still need a controlled owner-approved process. The code was deployed to Render in reduced mode; no production database schema or row changes were made.

## Work recorded on 2026-12-09

- Added supervisor-only, client-scope-limited pickup review endpoints and UI. Acceptance now requires an inside-geofence result, matching requested/collected quantity, and uploaded photo evidence. Exceptions require a reason and are audited.
- Added municipal-only, read-only summary of assigned clients' Form 3 quantities and assigned facility stock. Summary does not accept client or facility IDs from the request.
- Added role-specific permission choices and server-side denial between municipal reports and supervisor review. Supervisor photo downloads require both pickup client scope and the `pickup_review` permission; access is audited.
- Pickup OTP behavior is controlled by `REQUIRE_PICKUP_OTP`; production configuration rejects disabling it, while local development can test the confirmation journey without a configured email provider.
- Pool calls without bound values now use normal text queries to avoid TiDB `ER_WRONG_ARGUMENTS`; values remain bound for filtered statements. Authentication challenge expiry is a bounded numeric SQL interval. Development error logs include route/stack frames without SQL, request data or secrets.
- No live database writes, schema changes, synthetic users, temporary records or uploaded test files were created. Database-backed acceptance remains unverified because the configured target has previously been identified as live organization data.
- Added MRF rejection/processing/correction forms and an operation register; exact milli-kg and FIFO allocation unit tests; compensation allocations that consume reversed inbound lots; and report metrics for accepted receipts, recovered output, post-acceptance rejection and process loss.

## Verification evidence

- `node --check` passed for the changed backend routes, validators and app bootstrap.
- Previous `npm test`: 33 passed, 0 failed. This older suite included role-specific supervisor/municipal denial, MySQL parameter execution, MRF decimal/FIFO allocation, validators and private-file checks. It is unit/integration-without-database coverage, not end-to-end workflow acceptance.
- Previous `npm run build`: passed with a 586.28 kB chunk warning. The 2026-12-10 build uses vendor splitting and no longer reports that warning.
- No authenticated browser or database-backed workflow was run in this verification pass. No test data exists to clean up.

## Work recorded on 2026-12-10

- Added the admin compliance rules/findings page and API for document expiry and Form 3 threshold alerts, with CSRF protection and audit events for rule changes and reminder runs.
- Reminder execution is opt-in and idempotent by organization-local day; it writes client notifications and optional email-outbox entries. No reminder job was run against the live database.
- Added precision-safe threshold/date/idempotency tests. Node 24 full suite passed (36 tests); the production frontend build passed without a bundle-size warning. Full end-to-end and database-backed acceptance remains pending isolated staging.

## Work recorded on 2026-12-10 (continued)

- Added migration 013, admin MRF quality assessment and recycler receipt workflows, private PDF/image evidence with admin-only downloads, audit events, and readiness reporting for the new schema.
- No schema migration or data writes were run. Migration 013 and database-backed routes must be exercised on isolated TiDB staging before the feature is released.

## Work recorded on 2026-12-10 (GPS and reporting follow-up)

- Added admin overview measures for daily generation, confirmed collection, pending collection weight, expiring documents and seven-day collection totals. Visible dashboard data refreshes periodically.
- Added a zero-dependency OOXML `.xlsx` export for operational reports and tests for workbook structure and XML escaping. The existing print control remains the browser's Save as PDF path.
- Added migration 014 for pickup location sessions and route points, consent/start/pause endpoints, a token-only location ingest endpoint, geofence classification, rate limiting, duplicate-point handling, driver-disable/completion revocation, admin tracking UI and a client-scoped supervisor read endpoint.
- The browser driver screen sends GPS updates only while open. It does not satisfy the owner's request for guaranteed tracking when a phone is locked or the app is closed; native Android/iPhone implementations and device testing remain required.
- Verification after these changes: Node 24 automated suite passed 50/50; Vite production build passed; changed backend modules passed `node --check`; `git diff --check` found no whitespace errors. Migration 014 was not applied to any database, and the live TiDB database was not used for testing.

## Work recorded on 2026-12-10 (scheduled operational alerts)

- Extended the existing opt-in 15-minute alert worker to include pickups still assigned 15 minutes past schedule and active GPS sessions with no location for at least two minutes. It sends deduplicated notifications to the client, assigned driver and active administrators; configured email delivery uses the existing outbox.
- The admin findings view now includes these operational alerts. The alert run key is scoped to a 15-minute interval, while each operational notification remains once-per-pickup/session per recipient.
- Node 24 test suite passed 51/51 and the Vite production build passed after the alert change. Database-backed notification delivery and TiDB scheduling were not exercised; the existing `ENABLE_COMPLIANCE_REMINDERS=true` setting is required for automatic runs.

## Verification recorded on 2026-12-10 (current checkout)

- The local Node service's configured database returned HTTP 200 from `/ready` with `{"status":"ready"}`; this is a read-only schema probe and includes the migration 013 tables. The admin MRF, compliance, reports, and overview pages rendered in the authenticated admin browser. The overview showed 3 clients (3 active), 1 active driver, and empty review queues; MRF operational sections were empty. No form was submitted and no database rows or files were created.
- This earlier readiness result was superseded at the time by the owner's later `/ready` response: HTTP 503 `MIGRATION_REQUIRED` with `requiredMigration: 013_mrf_quality_and_recycler_receipts.sql`. That response indicated the backend did not see both migration 013 tables in its selected database. The newest local probe is recorded below; do not treat either older result as current acceptance evidence.
- A later local, read-only probe on 2026-12-10 returned HTTP 200 from `/health`, then HTTP 503 `DATABASE_UNAVAILABLE` from `/ready`. A direct `SELECT 1` through the configured pool failed with `ENOTFOUND`. This indicates the configured database hostname could not be resolved at probe time; migration state cannot be determined until DNS/connectivity is restored. No SQL migration or test record was issued.
- A subsequent read-only probe against the configured database returned HTTP 200 from `/ready` with `{"status":"ready"}`. Read-only `INFORMATION_SCHEMA` queries confirmed the migration 012 `transaction_type` and `allocation_type` enums and both migration 013 tables (`mrf_quality_assessments`, `mrf_recycler_receipts`). This verifies current schema readiness on the configured live database; no production migration or data write was issued.
- `npm test` passed 45/45 tests, including readiness responses for missing migrations 011, 012 and 013; supervisor MRF facility/client-scope allow/deny checks; role denial; and the production build under the pinned Node 24.23.0 runtime. The temporary Node binary was downloaded from the official Node archive and verified against its published SHA-256 checksum; the system-wide Node 22 installation was not changed.
- `npm audit --audit-level=moderate` reported zero vulnerabilities.
- A fresh temporary MySQL 9.3 database replayed `database/schema.sql` and migrations 001–013. Real HTTP API journeys passed for signup → pending denial → admin approval → client access; Form 1 review; Form 2 approval; Form 3 measurement and pickup; supervisor-scoped assignment/review; driver-only worklist, private photo and GPS submission; client pickup confirmation; MRF receipt, quality assessment, dispatch and recycler receipt; and municipal read-only scope. Role denials, invalid CSRF, cross-client and facility file/scope checks, and session revocation after disable also passed.
- A second isolated run passed Form 4 private upload, administrator review, owner/admin downloads and cross-client denial; Form 5 draft, weighbridge attachment, submission, approval, owner/admin downloads and cross-client denial; notification inbox; report overview/summary; evidence search; both CSV exports; and audit log.
- A third isolated run replayed the schema and migrations 001–013, then passed real HTTP MRF processing mass-balance validation, post-acceptance rejection, dispatch, oversell denial, append-only dispatch correction, duplicate-correction denial, and denial of correction to an already allocated operation. The output-category ledger returned to 18 kg after the compensating dispatch entry.
- A fourth isolated run tested two concurrent 7 kg dispatch requests against 10 kg of stock. The API returned one success and one conflict and the final stock remained 3 kg; the temporary server, database, and records were removed.
- These runs used generated accounts and files in temporary local MySQL and private storage only. Each isolated database was shut down and its temporary directory removal verified. These are MySQL 9.3 results, not TiDB staging acceptance. Production email, S3 storage, OTP delivery, backup/restore, reminder scheduling and responsive acceptance for the remaining routes are still unverified.

## Work recorded on 2026-12-11

- Refined shared portal styling for small screens and touch input: navigable mobile drawer, vertically scrollable role navigation, compact checkboxes, clearer controls, readable tables with horizontal scroll, and reduced hover motion. The client, driver, staff and admin layouts share these rules.
- Added an Expo native driver-app scaffold for Android and iPhone. It uses an admin-provisioned driver login, short-lived bearer session in platform secure storage, explicit background-location permission and consent, a pickup-specific upload capability, a visible Android foreground service, and a user-visible stop action. Location points are not saved for offline replay.
- Added a capability-token stop route so a driver can revoke location sharing after the short-lived bearer login expires. It records an audit event and shares the same rate limit as GPS point ingest.
- Closed the production driver sign-in gap: admin-provisioned drivers now receive the existing one-time email-verification link when production email is enabled. The trusted CLI bootstrap administrator can sign in without email verification so the first admin can operate the verification system.
- Added mocked unit coverage for mobile bearer authentication and token-based stop behavior, plus OpenAPI contract checks. Production database and private location records were not used.
- Native Android/iPhone builds, device permissions, locked-screen acceptance, and the configured staging database are still unverified. Force-closing the app can stop background delivery depending on the OS and device vendor.

## Work recorded on 2026-12-11 (isolated schema and audit-layout follow-up)

- Replayed `database/schema.sql` and migrations `001`–`014` in order against a fresh disposable MySQL 9.3 database. Every migration exited successfully, including the revised 012 enum syntax and migration 014. `INFORMATION_SCHEMA` confirmed the 013 quality/recycler tables and 014 GPS session/point tables.
- Started the Node API with environment variables pointed only at that temporary database and its generated local CA. `/ready` returned HTTP 200 with `{"status":"ready"}` and `/health` returned HTTP 200. The temporary API and database were stopped and all isolated MySQL data directories created for this check were removed. No user accounts, operational records, uploads, or live TiDB writes were created.
- The admin audit route exists at `/admin/audit`. Its event table now uses labeled cards below 640px; desktop retains the tabular view. Chrome confirmed the page renders eight events, and the 400px mobile check showed labeled event cards without visible horizontal overflow. This check was read-only and created no audit rows.
- This is fresh MySQL 9.3 evidence only. It does not replace TiDB staging acceptance, real provider/storage tests, or native-device GPS acceptance.

## Work recorded on 2026-12-11 (Form 4 AI advisory and final local verification)

- Added optional administrator-initiated AI advice for pending Form 4 documents. It is disabled by default, requires a per-document confirmation before external processing, validates structured results, stores advice separately from the human review decision, and logs the attempt. Provider errors are sanitized; the advisory cannot approve or reject a document.
- Added migration 015 for separately stored AI analysis results and readiness checks for its table. The OpenAPI contract now contains 98 paths and 107 operations, including the AI request and response schemas.
- `npm test -- --test-concurrency=1` passed 72/72 tests. `npm run build` passed.
- A fresh disposable MySQL 9.3 instance replayed `database/schema.sql` and all migrations 001–015 in order. All 16 SQL files exited successfully; the resulting schema had 37 tables and migration 015 had all 9 expected columns. The server and temporary data directory were removed afterward.
- These checks used mocked AI calls and isolated local MySQL only. No real provider key, live TiDB migration, customer records, or production data were used. TiDB staging acceptance, real provider approval and spend controls, signed Android/iPhone builds, device GPS checks, and third-party production services remain open.
- On 2026-12-11, the owner reported applying migration 015 manually. The database target and resulting `/ready` response are not yet verified: no API process was listening on `localhost:8080` during the follow-up check. This report does not establish TiDB staging acceptance or authorize additional production schema changes.
- Later on 2026-12-11, the owner reported opening `http://localhost:8080/ready` and seeing `{"status":"ready"}`. This supersedes the earlier no-listener observation as an owner report; the execution-shell probe timed out and could not independently reproduce it. Treat the database target and readiness result as owner-reported, not as isolated TiDB staging or workflow acceptance.

## Environment handling

- Never print `.env`, provider credentials, database passwords, OTPs, session IDs or private evidence into chat or logs.
- Keep staging DB and private storage separate from the organization's live data. Do not run migrations on the live target without the owner's explicit cutover and verified backup/rollback plan.
- New migrations must be reviewed and tested on TiDB staging, including interrupted/partial execution recovery, before live application.
