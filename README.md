# SWM Compliance & EBWGR Portal

This repository now runs on Node.js + Express with a React/Vite frontend. The retired PHP source has been removed from this branch. The Node service reuses the existing `users` and `login_attempts` tables; it does not create a parallel authentication table.

## Runtime

Use Node.js `24.23.0` (pinned in `.nvmrc`) and npm 10 or newer. The project uses the same-origin model in production: Express serves the built frontend and `/api/v1` API from one service.

## Run a temporary demo

From the project root, run `npm run demo` after installing dependencies. This builds the frontend and starts a separate, temporary MySQL instance. It uses the MySQL 9.3 server executable in the standard Windows installation directory and OpenSSL on your PATH. For a different installation, set `MYSQLD_TEST_BIN` to the full path of your local `mysqld` executable.

1. Choose a temporary password of at least 12 characters. Use one you do not use elsewhere.
2. Wait for the sign-in link and open [the demo](http://127.0.0.1:8080/login).
3. Sign in as `admin@example.invalid`, `client@example.invalid`, `driver@example.invalid`, `supervisor@example.invalid` or `nagar_nigam@example.invalid`. All five demo accounts use your temporary password. Sign out before switching roles.
4. Press **Enter** in the terminal when finished. Leave the window open until the temporary instance is removed.

Use sample data only. This session runs on your computer with a sample company, approved waste stream and facility. It ignores the project database settings and keeps mail, pickup email codes, external AI and scheduled jobs off. Changes disappear on shutdown. Stop any other local server using port 8080 first.

## Local setup

The [bag register and correction guide](docs/operations/bag-custody.md) covers migrations 016 and 017, QR printing, bag checks and pickup revisions. Migration 018 adds [recipient review and dispatch evidence](docs/operations/dispatch.md). Migration 019 adds [private renewal evidence and review](docs/operations/renewals.md). Apply the migrations in sequence before release.

See [document review](docs/operations/document-review.md) for private previews, local English scan recognition and manual approval. The reader uses the existing storage tables.

For a full rehearsal, follow the [isolated TiDB acceptance guide](docs/operations/staging-acceptance.md). It includes synthetic five-role tests with automatic rollback and an optional browser check.

1. Install Node.js 24.23.0.
2. Install dependencies from the lockfile:

   ```sh
   npm ci
   ```

3. Configure the database and a long random `SESSION_SECRET` in `.env`. A new checkout can copy `.env.example`; in an existing checkout, merge the Node settings into the current `.env` instead of overwriting database credentials. `.env` is ignored by Git.
4. Apply SQL migrations `001` through `019` in numeric order to an isolated development/staging database. Migrations are not run automatically. The current `/ready` check verifies the schema introduced by migrations `011`–`019`. Migration 014 creates consented, pickup-scoped GPS tracking sessions and route points; migration 015 stores opt-in AI analysis attempts separately from human Form 4 decisions. For any organization database, create a restorable backup and verify migrations on staging before scheduling a controlled production change. See the [migration baseline and plan](docs/migration/baseline-and-plan.md). Never apply local-development instructions directly to production.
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

The Node application includes login, pending client signup, admin access decisions, client onboarding and review workflows, Forms 1–5, pickup assignment/evidence/client confirmation, staff scopes, reports, audit history, compliance alerts, MRF inventory operations, and a consent-based live pickup location API with an admin location register. Opt-in scheduled alerts cover document expiry, weight thresholds, overdue assigned pickups and stale active GPS sessions. Migration `014` adds GPS sessions and route points. Migration `015` adds administrator-initiated, OpenAI-backed Form 4 advice; it is disabled by default, requires per-document external-processing confirmation, and never changes a human review decision. The web driver page can send updates while open; it cannot guarantee background tracking after the phone locks or the page closes. Native Android/iPhone builds and device acceptance remain required for that behavior. Migrations `016` and `017` support the bag register, custody stamps, label checks and correction history. Isolated MySQL and TiDB rehearsals cover all five roles. Outstanding release gates include real email and OTP delivery, private cloud storage, live AI approval, backup restoration, mobile device checks and production release. See the [migration baseline and plan](docs/migration/baseline-and-plan.md) and [project completion audit](docs/project-completion-status.md).

## Checks

```sh
npm test
npm run build
```

The automated suite covers liveness, readiness migration gates, CSRF and role middleware, production TLS/proxy configuration, workflow validators, ledger calculations and synthetic PHP-style bcrypt compatibility. Database-backed journeys were run on a disposable MySQL 9.3 server and removed after each run. The isolated TiDB suite covers five roles and responsive Chrome layouts. A separate disposable MySQL rehearsal checks concurrent claims on the last bag. See the [project completion audit](docs/project-completion-status.md) for the latest command results and gates.

## Operator documentation

- [Project status by phase and release checklist](docs/operations/remaining-work.md)
- [Client notices and delivery history](docs/operations/client-notices.md)
- [Role-based user guide](docs/operations/user-guide.md)
- [Hosting and service cost planning](docs/operations/cost-planning.md)
- [Operations runbook](docs/operations/runbook.md)
- [Implemented API routes](docs/api/implemented-routes.md)
- [OpenAPI contract](docs/api/openapi.json)

## Production cautions

- Keep the current organization service running until a separate Node staging service passes acceptance.
- Back up and restore-test the database before an approved migration or cutover.
- Run versioned migrations once as a controlled release step, never per request.
- Use a least-privilege app database account, a separate migration account, verified TLS, a durable private session store, and private object storage for uploads.
- No production migrations, deployments, DNS changes, paid subscriptions, or external notifications are performed by this branch.

## Author

- Mahesh Bhatt
