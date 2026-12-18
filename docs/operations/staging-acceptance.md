# Rehearse a collection in TiDB staging

Use Node 24 and a separate, disposable TiDB database named `swm_portal_stage_` followed by eight lowercase hexadecimal characters. Apply the schema and migrations through 019, including the standard waste categories. The suite refuses a schema with non-test user addresses. Keep real records, external workers and real recipient lists out of staging.

The database host, port, credentials and verified TLS settings come from the normal server configuration. The command replaces the database name in its own process only. It checks the selected schema before any fixture writes. Never rename a production database to satisfy these checks.

From the repository root, substitute your staging schema for the example.

```powershell
npm ci
npm run build
node bin/staging-acceptance.mjs swm_portal_stage_6fb16081 --browser
```

For a fresh local MySQL rehearsal, install OpenSSL and MySQL and run `node bin/disposable-mysql.mjs --browser`. The default Windows test executable is MySQL 9.3. Override `MYSQLD_TEST_BIN` with the path to a compatible test binary. This creates a transient loopback server with generated credentials and TLS in a new temporary directory. It replays the entire schema and migrations, reruns 016 through 019 to test recovery, runs the suite, checks rollback across all tables, then races two transactions for one last bag and two authenticated dispatches for one kg. Its shutdown account exists only in the transient instance. The whole directory is removed after shutdown.

The optional `--browser` flag requires an installed Google Chrome. It opens a disposable headless browser profile, allows requests only to the test server on loopback, and checks login, sign-up and role pages for runtime errors, failed responses and horizontal overflow at 360, 768 and 1366 pixels. Omit the flag for HTTP-only testing.

The test generates five roles, approves a profile and a stream, verifies the primary contact, logs 10 kg, assigns a pickup, simulates driver GPS, uploads a sample photo and tests supervisor review. It tests recipient code delivery failure, expiry, incorrect entry and replay. Processing 5 kg into 4 kg recovered material followed by 3 kg dispatched must leave 6 kg. It checks the municipal summary, reports, statutory documents, private renewal proof, returned and verified applications, reminder pauses by version, evidence, exports, reminder deduplication and account revocation.

After the 10 kg workflow, the runner requests a second pickup from 3 kg and 2 kg source records. A 4 kg and 1 kg submission must fail despite its matching total. A correct weight outside the approved area must go to exception review. The browser checks the map for admin and supervisor, filters the history, opens a completed pickup timeline and closes it with Escape. After driver sign-out the previous upload token must fail.

The first pickup uses two labelled bags totalling 10 kg. The suite checks stock, incorrect weights, partial reservation and cancellation, scan mismatches, distinct custody stamps and the facility recheck. The second pickup goes back to the driver for correction. The old photo, changed GPS, replacement photo, and stale review protection are checked. Additional logs verify cumulative uncollected weight across days. The browser suite also checks QR display, print mode, history, packing fields and manual label entry.

Recipient tests cover proof downloads, rejection, expiry, missing approvals, revocation, mismatched recycler identity, duplicate requests and evidence access. The disposable MySQL run also allocates a 7 kg load across two directly attributable clients and a processed lot. The browser run records a 0.5 kg dispatch after an administrator submits, downloads and approves a synthetic file. All files use test contents.

The [client notice](client-notices.md) checks use only synthetic recipients. They cover role and CSRF checks, altered and replayed confirmations, email eligibility, account preferences, a read receipt and withdrawn permission while a message is queued. The local MySQL test also checks two concurrent confirmations of one preview and a disabled mail service. Browser checks cover editing a preview, confirming a portal post, reading delivery history and toggling client email consent.

The main journey uses a single database connection with an outer transaction and per-request savepoints. It rolls back on success or failure and checks for leftover fixture accounts. Auto-increment sequences may advance. Private files go to a temporary directory and email delivery is simulated in memory. No messages are sent. The run does not exercise concurrent database transactions, cloud storage durability, real provider delivery, AI requests or native phone permissions.

Before release, verify real delivery to an approved test mailbox, private object retrieval after a redeploy, a backup restore, and a signed app on both phone platforms. A successful `/ready` is only a schema and connectivity check.
