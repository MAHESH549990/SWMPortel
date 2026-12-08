# SWM Compliance & EBWGR Portal

This repository now runs on Node.js + Express with a React/Vite frontend. The retired PHP source has been removed from this branch. The Node service reuses the existing `users` and `login_attempts` tables; it does not create a parallel authentication table.

## Runtime

Use Node.js `24.23.0` (pinned in `.nvmrc`) and npm 10 or newer. The project uses the same-origin model in production: Express serves the built frontend and `/api/v1` API from one service.

## Local setup

1. Install Node.js 24.23.0.
2. Install dependencies from the lockfile:

   ```sh
   npm ci
   ```

3. Configure the database and a long random `SESSION_SECRET` in `.env`. A new checkout can copy `.env.example`; in an existing checkout, merge the Node settings into the current `.env` instead of overwriting database credentials. `.env` is ignored by Git.
4. Apply the additive SQL migrations `database/migrations/001_node_sessions_and_audit.sql`, `database/migrations/002_client_onboarding.sql`, `database/migrations/003_waste_disclosures.sql`, and `database/migrations/004_daily_waste_logs.sql` to a disposable development database after confirming that it is the intended database. These migrations are not run automatically. Do not apply them to production as part of local setup.
5. Start the API in one terminal:

   ```sh
   npm run dev
   ```

6. Start the React frontend in a second terminal:

   ```sh
   npm run dev:web
   ```

7. Open `http://localhost:5173`. Vite forwards `/api` requests to the Express server on port 8080. Express exposes liveness at `/health` and database/schema readiness at `/ready`.

The Node service expects `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS` and `SESSION_SECRET`. For TiDB Cloud, provide `DB_SSL_CA` or `DB_SSL_CA_BASE64`; certificate verification is always enabled. Never place production credentials in `.env.example`, Git, screenshots, or logs.

## Build and run the same-origin service

```sh
npm ci
npm run build
npm start
```

Set `PORT` to the port provided by the host. Set `NODE_ENV=production`, `APP_URL` to the HTTPS service URL, `TRUST_PROXY=1` behind a single trusted reverse proxy, and provide a new strong `SESSION_SECRET` plus production database credentials as host environment variables. Do not use the local test database or local file storage for organization records.

## Create the first administrator

```sh
npm run create-admin -- "Organization Admin" admin@example.org
```

This command refuses to create another bootstrap admin if an active admin already exists. It prompts for the password without echoing it. Keep any existing production deployment unchanged until the Node service passes staging acceptance and the owner approves a cutover.

## Current scope

The Node application includes login, pending client signup, admin access decisions, a live admin overview (total/active/pending/disabled clients, Form 1 and Form 2 review queues, and recent registrations), searchable client details, Form 1 onboarding with reviewed edits, and a client dashboard with its own profile completion and review state. Form 2 includes per-category estimated waste generation, disposal and agency fields, configurable categories and text/number/date/select/textarea organization fields, versioned edit requests, and admin review. Phase 3's first slice adds immutable Form 3 daily measured waste logs and an admin read-only activity page. Migration 004 is required to enable the feature. Authorization document references are currently text only; secure uploads, pickup assignments, driver evidence, and automatic threshold reminders remain tracked in [the migration baseline and plan](docs/migration/baseline-and-plan.md).

## Checks

```sh
npm test
npm run build
```

The current tests cover liveness, CSRF and role middleware, production TLS/proxy configuration, plus synthetic PHP-style bcrypt compatibility. Full end-to-end workflow, database, TiDB, authorization-scope, upload, concurrency, backup/restore, and deployment acceptance remains pending.

## Production cautions

- Keep the current organization service running until a separate Node staging service passes acceptance.
- Back up and restore-test the database before an approved migration or cutover.
- Run versioned migrations once as a controlled release step, never per request.
- Use a least-privilege app database account, a separate migration account, verified TLS, a durable private session store, and private object storage for uploads.
- No production migrations, deployments, DNS changes, paid subscriptions, or external notifications are performed by this branch.

## Author

*Mahesh Bhatt*
