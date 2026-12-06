# SWM Compliance & EBWGR Portal

This branch starts the staged migration from the existing PHP portal to Node.js + Express with a React/Vite frontend. The existing PHP application is retained during development. The Node service reuses the existing `users` and `login_attempts` tables; it does not create a parallel authentication table.

## Runtime

Use Node.js `24.23.0` (pinned in `.nvmrc`) and npm 10 or newer. The project uses the same-origin model in production: Express serves the built frontend and `/api/v1` API from one service.

## Local setup

1. Install Node.js 24.23.0.
2. Install dependencies from the lockfile:

   ```sh
   npm ci
   ```

3. Configure the database and a long random `SESSION_SECRET` in `.env`. A new checkout can copy `.env.example`; in an existing checkout, merge the Node settings into the current `.env` instead of overwriting database credentials. `.env` is ignored by Git.
4. For the Node API to use database-backed sessions and audit logging, apply the additive SQL in `database/migrations/001_node_sessions_and_audit.sql` to a disposable development database after confirming that it is the intended database. This migration is not run automatically by the app. Do not apply it to production as part of local setup.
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

## Existing PHP application

The PHP files and local PHP instructions remain available while the Node migration is developed. PHP still requires PHP 8.2+, PDO MySQL, a configured `.env`, the existing schema, and its own one-time admin bootstrap command:

```sh
php bin/create-admin.php "Organization Admin" admin@example.org
```

The PHP app remains the existing/live baseline until the Node migration is accepted. Do not change the current Render deployment or switch the organization URL during development.

## Current scope

The first Node slice includes login, pending client signup, admin approval/status actions, client directory/detail, CSRF, database-backed sessions, session status rechecks, audit records, readiness checks, and an initial React workspace. Later compliance, pickup, driver, document, evidence, MRF, reporting, and integration workflows are tracked in [the migration baseline and plan](docs/migration/baseline-and-plan.md). Those modules are not represented as complete until implemented and tested.

## Checks

```sh
npm test
npm run build
```

The current tests cover liveness, CSRF and role middleware, production TLS/proxy configuration, plus synthetic PHP-style bcrypt compatibility. Full end-to-end workflow, database, TiDB, authorization-scope, upload, concurrency, backup/restore, and deployment acceptance remains pending.

## Production cautions

- Keep the current PHP service running until a separate staging service passes acceptance.
- Back up and restore-test the database before an approved migration or cutover.
- Run versioned migrations once as a controlled release step, never per request.
- Use a least-privilege app database account, a separate migration account, verified TLS, a durable private session store, and private object storage for uploads.
- No production migrations, deployments, DNS changes, paid subscriptions, or external notifications are performed by this branch.

## Author

*Mahesh Bhatt*
