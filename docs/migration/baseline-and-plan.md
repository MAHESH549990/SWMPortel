# Node migration baseline and plan

Updated: 09 December 2026. Work branch: `codex/node-migration`.

## Baseline inspected

- The initial local checkout was on `main` at `ae1cc53`, but its `origin/main` tracking ref was stale. After read-only remote inspection, `git fetch origin --prune` found GitHub `main` at `eb91617` and `origin/frontend-redesign` at `59a8123`. The Node migration commit is now based on the fetched `main` at `eb91617`.
- GitHub PR #1 (two commits: `52d69ad`, `caa4c0c`) and PR #2 (`59a8123`) were already merged into `main`. PR #1 adds forest/ivory responsive presentation, accessible Ctrl+K page search, and the sorting guide. PR #2 fixes PHP client-detail timestamps to display IST. Their remote diff is empty because the changes are already in `main`.
- At baseline, the working tree contained an untracked archive of the legacy PHP views/assets. The archive and active PHP files were removed when the user requested removal of unused PHP code; no Node source was stored in it.
- The project is PHP 8.2 + PDO/MySQL. `database/schema.sql` contains `users` and `login_attempts`. `users` has `id`, `name`, `email`, `password_hash`, `role`, `status`, `created_at`, and `updated_at`.
- Existing routes cover login, pending client signup, admin approval, client search/detail, active/disabled status, logout, and `/health`. Passwords are PHP `password_hash()` bcrypt records; there is no users_auth table to migrate to.
- No PHP migrations framework, Node package, test suite, React app, or Node deployment config was present at baseline.
- `.env.example` had environment-specific database host/account values. It has been replaced with placeholders; the untracked `.env` was not read or changed.
- The first sandboxed remote query failed; the later authorized fetch succeeded. The merged PR diffs were inspected. The React UI now carries the quick navigation and sorting guide with role-filtered links and an advisory disclaimer, and formats displayed timestamps in `Asia/Kolkata`.

## Preserve and cut over safely

1. Keep the current organization service and existing database/authentication live during development. This Node branch does not modify the production service or run a production migration. The retired PHP source was removed from this branch as requested; historical commits remain in Git history.
2. Confirm a staging TiDB database is a backup/restore-tested clone, then inspect the actual tables, indexes, enum values, collation, timestamp behavior, and PHP bcrypt hash fixtures using synthetic accounts.
3. Apply only additive, versioned migrations to staging. `001_node_sessions_and_audit.sql` adds the Node session and audit tables. Do not apply it to production until the owner authorizes cutover.
4. Configure the Node app to use the existing `users` and `login_attempts` tables. It must not create or use a duplicate `users_auth` table. The first successful login of a PHP `$2y$` bcrypt hash upgrades that same row's hash after a valid password check.
5. Exercise signup -> pending -> admin approval -> login, status revocation, old-hash verification, CSRF, role denials, and cross-client/facility access in staging before migrating additional workflows.
6. Deploy a separate Node staging service, reconcile reports, inspect logs and restore backups. Only after acceptance should the owner approve production environment changes, cutover, DNS/service URL switch, and rollback window.

## Implemented in the current slice

- Node 24.23.0 pinned in `.nvmrc` and the `package.json` engine range.
- Express foundation with liveness/readiness, request IDs, security headers, bounded JSON bodies, centralized non-sensitive error responses, and graceful shutdown.
- MySQL/TiDB TLS verification (CA path or base64 CA); TLS verification is never disabled.
- Database-backed session store, secure cookies, CSRF token validation, role/status checks against the database for every protected request, and bounded session lifetime.
- API login/signup/logout/me; public registration always creates a pending client. Existing users and login-attempts tables are reused. PHP bcrypt hashes are checked and rehashed after successful login.
- Admin client list/detail/status endpoints and a transactional audit entry for approval/status changes.
- Database-backed admin overview for total/active/pending/disabled clients, pending access requests, Form 1 review requests, and recent registrations. Client overview shows the signed-in client’s own profile completion and review status.
- PHP application files, Composer configuration, and PHP Apache container were removed from the active project. A Node-based administrator bootstrap CLI replaces the PHP CLI.
- React/Vite auth and role-aware workspaces, searchable admin directory, access decision detail view, accessible Ctrl+K navigation, and a source-sorting reference guide.
- Nine passing checks: loopback liveness, role middleware, CSRF validation, three Form 1 validation cases, production TLS/proxy configuration, and two synthetic bcrypt compatibility cases. `npm run build` succeeds; the prior dependency audit found no known vulnerabilities (no dependency changes in the current slice).
- Additive SQL migrations for sessions/audit and Form 1 company profiles, contact records, and profile review requests; no runtime auto-migrations.
- Form 1 client editor, three contacts with separate verification timestamps, validated optional geofence, draft/initial submission, versioned client change requests, admin approval/return remarks, and audit history.
- Unit validation checks for Form 1 phone, coordinates, profile quantities, contact count, and strict field allowlisting.
- Form 2 waste register with per-client/category generation estimates, disposal route, agency and authorization references, collection frequency and category-level thresholds; client drafts, initial submissions, reviewed edits, stale-version checks, admin decisions, and audit events.
- Admin-managed waste categories and versioned custom text, number, date, select, and textarea fields. The client and admin Form 2 screens are now wired into role-protected routes, and the portal uses a restrained operational visual style without the decorative hero illustration.
- Form 2 migration `003_waste_disclosures.sql` is additive and must be applied after 001 and 002 on a disposable development or staging database. It has not been run against a live/production database.
- Phase 3 Form 3 daily-generation logs are implemented. The owner reports running `004_daily_waste_logs.sql` against the current `swm_portal` database; whether that database is staging or production has not been confirmed here.
- The Form 3 pickup slice supports client requests tied to measured-log allocations, partial quantities, over-allocation protection, cancellation before assignment, admin assignment, and assignment-only driver worklists. Migration `005_pickup_requests.sql` is required after 004.
- Drivers can submit actual weights, a one-time foreground GPS reading after explicit consent, and a private pickup photo. The server evaluates freshness, accuracy and the approved client geofence, and marks exceptions for anomalous GPS or any weight variance. Admins can review a matching in-geofence record or flag an exception with a reason. Migrations `006_driver_pickup_submissions.sql` and `007_pickup_photo_evidence.sql` are required after 005. Photo files use local private storage in development only; production storage is not configured. Neither 005, 006 nor 007 has been applied by this agent.
- Phase 3 pickup completion now requires accepted admin/supervisor evidence review followed by the owning client confirming receipt. Client disputes include a required note and return the request to the admin exception queue for follow-up and re-review. Migration `008_pickup_client_confirmation.sql` adds confirmation notes and timestamps after migrations 001–007. Admins can provision and disable/restore driver accounts. Supervisors can be explicitly granted scoped pickup assignment and review permissions. Still incomplete: production object storage, verified-recipient OTP delivery, staging verification of supervisor scopes, and end-to-end database workflow tests.
- Phase 4 initial Form 4 slice: migration `009_statutory_documents.sql` adds versioned statutory document metadata. Clients can upload PDF/image evidence with valid-from/until and renewal-applied information; administrators can approve or request changes; private downloads enforce owner/admin access. Expired and 90-day expiry queues use the Asia/Kolkata calendar date. Local private storage works only for development; production object storage and OCR/text extraction remain incomplete. Admin-configurable alerts and an opt-in daily reminder runner now cover document expiry and Form 3 threshold breaches.
- Phase 5 initial ledger (010) has since been extended by migrations 011–013. Admin MRF operations cover eligible receipt, pre/post-acceptance rejection, FIFO dispatch, processing with exact mass balance, correction by compensating movement, quality assessment with private evidence, recycler receipt reconciliation, balances and operation history. Supervisors with the explicit `mrf_operations` permission can perform those transactions only within assigned facilities; pickup-linked receipt/rejection additionally requires the related client scope. Migration 012 extends operation/allocation enums; migration 013 adds quality and recycler receipt tables. All schema work remains staging-only until the owner authorizes production release.
- Phase 6 reporting and evidence has since been extended: reports expose separate measured, collected, accepted receipt, dispatch, recovered, rejected, loss, opening and closing quantities. Category flows use signed ledger effects and reconciliation includes all inbound lot types. Client-specific transformed or pooled quantities are marked unattributed where a safe source assignment is unavailable. Form 5 records and private files are searchable in the evidence register. Staging fixtures are still required to verify totals and report filters.

## Remaining phases

Remaining project work includes complete OpenAPI payload coverage; full workflow/authorization tests; staging deployment, migration/cutover/rollback verification and handover. Supervisor MRF operations, quality grading/evidence and recycler receipts are implemented in the current branch with migration 013, but still need staging acceptance. Regulatory settings and retention rules require domain-owner verification. Staging credentials remain unavailable.

## Current migration readiness — 2026-12-10

Earlier on 2026-12-10, the local app's read-only `/ready` endpoint returned HTTP 200 with `{"status":"ready"}` after migration 013 was reported applied. The owner's later `/ready` response reported HTTP 503 `MIGRATION_REQUIRED` with `requiredMigration: 013_mrf_quality_and_recycler_receipts.sql`; this newer result supersedes the earlier readiness observation. The running backend does not currently see both migration 013 tables in its selected database. No schema change was made here. Verify the backend's actual database target and inspect both tables before deciding whether migration 013 is missing or the backend is pointed at another database. Do not create test records or apply schema changes to the live organization database without the separately approved backup and release process. End-to-end acceptance still requires isolated staging.

## Login readiness error — 2026-12-09

The current local portal `/ready` endpoint previously returned `503` with `code: MIGRATION_REQUIRED` and `requiredMigration: 011_remaining_workflows.sql`. The login message is generated when database requests report a missing table or column; this is a database-schema issue, not a password/account issue. Migration 012 is now required for MRF dispatch and correction enums, and readiness checks both values.

Migration `011_remaining_workflows.sql` adds account verification, dynamic-field metadata, scoped staff access, Form 5, MRF operations, private evidence metadata, authentication challenges, notification/outbox and reminder tables. It also backfills `mrf_inventory_movements.stock_effect`. The migration is not idempotent and contains DDL that cannot be rolled back as a single MySQL/TiDB transaction. If it was partially attempted, inspect which objects exist and repair only missing statements; do not blindly rerun the whole file.

The owner confirmed that the database configured by the local app is live organization/production data. No migration was run. Before a production change, create a separate staging copy, verify a restorable backup, apply and test migration 011 on staging, check `/ready` returns `{"status":"ready"}`, and schedule the production migration as a separate controlled release with rollback/recovery steps. Current browser evidence is from `/ready`; the TiDB SQL editor was not used to change data or schema.
