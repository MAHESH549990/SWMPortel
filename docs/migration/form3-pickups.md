# Form 3 pickup request migration

Migration `005_pickup_requests.sql` adds pickup requests and allocation rows. Migration `006_driver_pickup_submissions.sql` adds driver-submitted weights and GPS evidence. Apply them once, in numeric order, to the intended development or staging database after taking the required backup. Do not run either against production without the owner's explicit approval.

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

Restart `npm run dev` if needed and check `http://localhost:8080/ready`. This release supports client pickup requests, cancellation before assignment, admin assignment, driver actual-weight capture and a consented foreground GPS sample checked against the approved profile geofence. Outside/stale/inaccurate location or a weight variance is flagged as an exception. Admin can review the measurement or flag an exception with a reason; this does not close the pickup. Private photos and verified-recipient OTP are not configured, and supervisor facility scopes are still pending.

For a second installation, apply the full migration sequence once, in numeric order, against that installation's own database. Migrations create schema only; they do not copy another organization's records.
