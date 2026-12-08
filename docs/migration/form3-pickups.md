# Form 3 pickup request migration

Migration `005_pickup_requests.sql` adds pickup requests and allocation rows. It depends on migration 004's `client_daily_waste_logs` table. Apply it once to the intended development or staging database after taking the required backup. Do not run it against production without the owner's explicit approval.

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

Restart `npm run dev` if needed and check `http://localhost:8080/ready`. This release supports client pickup requests, cancellation before assignment, admin assignment and a read-only driver worklist. It does not yet record vehicle pickup evidence, GPS, photos, client OTP confirmation or supervisor exceptions.

For a second installation, apply the full migration sequence once, in numeric order, against that installation's own database. Migrations create schema only; they do not copy another organization's records.
