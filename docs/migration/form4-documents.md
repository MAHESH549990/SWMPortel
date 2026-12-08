# Form 4 statutory document register

Migration `009_statutory_documents.sql` creates the versioned document metadata table. Apply it once, after migrations 001–008, to the same development database configured in `.env`. The application does not run migrations automatically.

At the MySQL/TiDB prompt, confirm the selected database and prerequisite tables first:

```sql
SELECT DATABASE();
SHOW TABLES LIKE 'pickup_driver_submissions';
```

If this is the intended development database and the prerequisite exists, apply migration 009:

```sql
SOURCE C:/Users/admin/OneDrive/AI_AND_ML/archive/Industry_Project/database/migrations/009_statutory_documents.sql;
```

Verify the new table:

```sql
SHOW TABLES LIKE 'client_statutory_documents';
SHOW COLUMNS FROM client_statutory_documents;
```

Restart the API if it is not running with watch mode, then open `http://localhost:8080/ready`. Readiness requires this table and returns `{"status":"ready"}` when the required schema is present. The client workspace includes **Statutory documents**; admins review submissions from **Administration → Statutory documents**.

Accepted files are PDF, JPEG, PNG or WebP up to 10 MB. The development `local` storage provider writes files outside the public web root with restrictive file permissions. The Node branch deliberately rejects document uploads in production until durable private object storage is implemented and configured; do not use local uploads for organizational production records. Existing versions are retained and a correction/renewal is submitted as a new version. Client downloads are limited to the owning organization; admins can access documents for review.

This slice records client-entered document names, dates and renewal status and supports human review. It does not extract or verify legal content, send renewal reminders, perform OCR, or certify regulatory compliance. Expiry filters use the Asia/Kolkata business date and an initial 90-day review window; those settings are operational and are not legal deadlines.
