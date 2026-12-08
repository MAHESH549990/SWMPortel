# Form 3 pickup request migration

Migration `005_pickup_requests.sql` adds pickup requests and allocation rows. Migration `006_driver_pickup_submissions.sql` adds driver-submitted weights and GPS evidence. Migration `007_pickup_photo_evidence.sql` records private photo metadata. Apply them once, in numeric order, to the intended development or staging database after taking the required backup. Do not run them against production without the owner's explicit approval.

From the project root, connect to the same database configured for the application. At the `mysql>` prompt, verify the selected database and prerequisite table:

```sql
SELECT DATABASE();
SHOW TABLES LIKE 'client_daily_waste_logs';
```

If both identify the intended database and the prerequisite table is present, apply the migration from the MySQL prompt:

```sql
SOURCE C:/Users/admin/OneDrive/AI_AND_ML/archive/Industry_Project/database/migrations/005_pickup_requests.sql;
```

Then verify both new tables exist:

```sql
SHOW TABLES LIKE 'pickups';
SHOW TABLES LIKE 'pickup_log_allocations';
```

Then apply and verify the driver-submission table:

```sql
SOURCE C:/Users/admin/OneDrive/AI_AND_ML/archive/Industry_Project/database/migrations/006_driver_pickup_submissions.sql;
SHOW TABLES LIKE 'pickup_driver_submissions';
```

Finally, create the photo metadata table:

```sql
SOURCE C:/Users/admin/OneDrive/AI_AND_ML/archive/Industry_Project/database/migrations/007_pickup_photo_evidence.sql;
SHOW TABLES LIKE 'pickup_photos';
```

After migration 007, add client receipt confirmation:

Migration 008 uses separate `ALTER TABLE` statements without column-position clauses so TiDB can apply each new column independently.

```sql
SOURCE C:/Users/admin/OneDrive/AI_AND_ML/archive/Industry_Project/database/migrations/008_pickup_client_confirmation.sql;
SHOW COLUMNS FROM pickup_driver_submissions LIKE 'client_confirmation_remarks';
SHOW COLUMNS FROM pickup_driver_submissions LIKE 'client_confirmed_at';
```

For local development, set `STORAGE_PROVIDER=local` and keep `STORAGE_LOCAL_PATH` outside the public web root. This mode is deliberately disabled when `NODE_ENV=production`; Render's local filesystem is not durable storage. Production photo uploads require a selected and implemented private object-storage provider.

Restart `npm run dev` if needed and check `http://localhost:8080/ready`. This release supports client pickup requests, cancellation before assignment, admin assignment, driver actual-weight capture, consented foreground GPS checked against the approved profile geofence, private local-development photo uploads, admin evidence review, and client receipt confirmation or dispute. A pickup completes only after the admin accepts the evidence and the client confirms receipt. Outside/stale/inaccurate location or a weight variance is flagged for exception follow-up. Verified-recipient OTP and supervisor facility scopes remain pending.

For a second installation, apply the full migration sequence once, in numeric order, against that installation's own database. Migrations create schema only; they do not copy another organization's records.
