# SWM Portal operations runbook

## Local development

1. Install the Node version from `.nvmrc` (currently Node 24.23.0) and npm 10+.
2. Run `npm ci` from the repository root.
3. Copy `.env.example` to `.env` for a new environment. In an existing environment, merge keys instead of overwriting working credentials. Keep `.env` out of Git and chat.
4. Use an isolated development database and private test storage. Do not point test forms at the organization's live TiDB database.
5. For a fresh database, apply the base schema and reviewed SQL migrations `001`–`019` in numeric order. Stop on the first error and inspect table and column state before retrying. The MySQL client may continue after an error and leave a partially migrated schema. For an existing 015 installation, review 016 and 017 and follow the [bag and evidence rollout](bag-custody.md). Then follow [018 for dispatch](dispatch.md) and [019 for renewal evidence](renewals.md).
6. Start the API with `npm run dev`. For Vite hot reload in a second terminal, run `npm run dev:web` and open the local address printed by Vite. For one-origin testing, build with `npm run build` and run `npm start`.

## Readiness and diagnostics

- `GET /health` confirms that the Node process responds; it does not check the database.
- `GET /ready` performs read-only database/schema checks. A `MIGRATION_REQUIRED` response names the required migration; it does not apply it.
- Database error logs include a request ID, route and safe development stack frame. They never need raw SQL parameters or `.env` values. Match the browser's request ID to the corresponding server line.
- Database reads with no bound values use the plain query path for TiDB compatibility; user-provided filters continue to use bound parameters. `ER_WRONG_ARGUMENTS` after updating code should be checked against the currently running Node process before investigating data/schema state.
- After code changes, restart the Node process and hard-refresh the browser. Vite and the API are separate processes during hot-reload development.
- Production requires verified TLS, HTTPS, a trusted proxy and pickup codes. With `ALLOW_DEGRADED_PRODUCTION=true`, the server can report ready while file uploads or mail delivery remain unavailable. Use `false` for the client release and test both services.

## Environment keys

Required connections are `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`, one of `DB_SSL_CA` or `DB_SSL_CA_BASE64`, `APP_URL`, `SESSION_SECRET`, `TRUST_PROXY`, and `APP_TIMEZONE=Asia/Kolkata`. Production also requires `NODE_ENV=production`, an HTTPS app URL, private S3-compatible storage (`STORAGE_PROVIDER=s3` plus bucket, HTTPS endpoint and credentials), Resend email (`ENABLE_EMAIL=true`, `EMAIL_PROVIDER=resend`, `EMAIL_API_KEY`, `MAIL_FROM`), and `REQUIRE_PICKUP_OTP=true`.

Optional Form 4 AI advice stays off unless `ENABLE_AI=true`, `AI_PROVIDER=openai`, `AI_API_KEY`, and `AI_MODEL` are set. The file is sent only after an administrator confirms that specific analysis. OpenAI API usage may incur charges; approve provider processing and data handling before enabling it. Never add the key to Git, frontend variables, or chat.

Set secrets in the deployment platform's secret/environment panel. Generate `SESSION_SECRET` locally. Never reuse production keys in staging or commit them. Restart/redeploy after changing variables.

## When a client cannot request an email

1. Open **Admin → Compliance alerts**. The mail panel shows whether email is configured and how many outbox items are waiting, sending or failed. A successful readiness probe alone does not verify delivery.
2. On the affected server, check `EMAIL_PROVIDER=resend`, `MAIL_FROM` on a [verified Resend domain](https://resend.com/docs/dashboard/domains/introduction), and a separate [sending key](https://resend.com/docs/dashboard/api-keys/introduction) in `EMAIL_API_KEY`. Set `APP_URL` to the matching web origin. The recipient's personal address belongs in Form 1. Keep API keys in the server's secret settings.
3. Before enabling mail, check for old queued messages and existing unverified users. `ENABLE_EMAIL=true` starts outbox delivery and requires non-admin accounts to verify their login email. Give affected users the **Request a new verification link** route at `/verify-email`. Restart the correct server after updating configuration. Keep production pickup OTP enabled.
4. An approved profile still requires separate proof of control over its primary address. Refresh **Company profile**, request a link and follow the newest one within 30 minutes. A queue confirmation means the message was accepted for processing. Confirm delivery at the recipient mailbox before concluding the provider works.
5. If email is disabled, Form 1 remains approved. The client sees the current status. Where OTP is required, confirmation remains blocked until delivery is working. Do not set verification timestamps or mark a pickup completed by hand.

### Test just the Resend account inbox

The [Resend test sender](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain) works only for the account mailbox. Adding a name in the [domains dashboard](https://resend.com/domains) does not register a domain. For organization mail, use a domain you control, publish the exact DKIM TXT, sending MX and SPF TXT shown in the dashboard at its authoritative DNS provider, then restart verification.

1. In the ignored local `.env`, keep `NODE_ENV=development` and `ENABLE_EMAIL=false`. Set `RESEND_TEST_INBOX` to the account email and `RESEND_TEST_API_KEY` to a separate sending-only key. Keep both settings out of Render and version control.
2. Run `npm run email:test` to check configuration without sending. Run `npm run email:test -- --send` to send one generic test. Neither command opens a database connection. Provider acceptance still requires an inbox check.
3. For Form 1, use an isolated development database. Build and restart the app, open it directly at `http://localhost:8080` and sign in as the client whose account and approved primary email both match the inbox. Choose **Send test link** and open the link on the same computer. This uses the existing one-time verification workflow and updates the contact when confirmed. Every attempt counts toward the limit of three in 15 minutes.
4. Clear both test settings and restart after the demo. The test never redirects another user's mail, drains the outbox, sends pickup codes or turns on general login verification.

## Verify delivery and storage

- Use a staging mailbox and a verified sender. Request a verification email, check delivery, verify the primary pickup address, then complete a pickup with a fresh code. Confirm the email queue leaves no stuck messages. Enable `ENABLE_COMPLIANCE_REMINDERS=true` in staging when testing the 15-minute scheduler.
- Configure `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_REGION`, `STORAGE_ACCESS_KEY` and `STORAGE_SECRET_KEY` for a private test bucket. Use the provider's HTTPS endpoint without the bucket name. Upload a synthetic PDF, download it as its owner, and verify an unassigned client is denied. After a staging redeploy, compare the download to the original and remove the synthetic object.
- The storage client signs each request following [AWS Signature Version 4](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_sigv-create-signed-request.html#calculate-signature). If a prior build used real storage credentials, review provider access logs and rotate the storage key before acceptance. The earlier signer sent a derived signing key in place of a per-request signature.

## Staging release checklist

1. Use a separate staging database, storage bucket, email sender and domain.
2. Take a provider backup/snapshot and confirm a restore into a separate database before migrations.
3. Review each migration against the live schema and test both clean application and recovery from an interrupted migration in staging. Do not rerun a partially applied migration blindly.
4. Apply migrations once as a controlled release operation, never from normal web requests.
5. Confirm `/health`, `/ready`, account flows, uploads/downloads, email delivery, role-scope denials, reports, logs and alert/outbox health.
6. Run [isolated workflow acceptance](staging-acceptance.md) with unique synthetic accounts and files. Verify that fixture rows and objects were removed. This local test substitutes email and storage so provider checks remain separate.
7. Keep the old service and database unchanged until explicit cutover approval. Record rollback steps and retain a verified pre-change backup.

## Backup and restore

Back up database and object storage together because database rows refer to private files. Use the managed database's consistent backup/export procedure, retain encrypted copies with restricted access, and test restoring to a separate instance. Do not use a local laptop copy as the only backup. Record backup time, schema version, object-store version and restore result. Define retention and recovery objectives with the organization owner before production launch.

## Deployment notes

The Node service serves `frontend/dist` when present. Build command: `npm ci && npm run build`; start command: `npm start`. Configure the platform to bind `PORT` and allow outbound TLS to the database, object store and email provider. Set one trusted proxy hop only when the hosting topology has one. The outbox worker currently polls in the application process; dependable reminders and retries on sleep-prone free tiers need a durable scheduled worker or an explicitly accepted manual process.

## Scheduled jobs

Run `npm run jobs:run` from an independent deployment scheduler when a sleeping web service cannot meet delivery requirements. Set the same server environment and credentials as the target workspace. Only enable email after validating the sender and recipients. This command can send real mail. It runs one reminder pass when `ENABLE_COMPLIANCE_REMINDERS=true` and attempts up to 50 queued messages when `ENABLE_EMAIL=true`. It exits without work when both are off.

For timely verification mail, use a one-minute interval or an always-on web worker. The database deduplicates reminders within a 15-minute window. Monitor exit failures and queue depth. Configure the scheduler on staging first and check the hosting cost before enabling it for production.

## Known gates

- See the [acceptance report](../project-completion-status.md) for current results. TiDB staging passed the authenticated workflow with temporary local files. The private bucket and real mail delivery still require staging credentials.
- Render returned ready on 2026-12-13. Keep production inspection read-only. Do not apply migrations or create test data on that target as part of the rehearsal.
- No production deployment, migration, secret rotation, domain switch or test data creation is authorized by this runbook.
