# Reviewing Form 4 renewal applications

## Rollout

Use the [operations runbook](runbook.md) to back up the database and matching private files. Rehearse [019_statutory_renewals.sql](../../database/migrations/019_statutory_renewals.sql) after 018 in isolation. Confirm the connection with `SELECT DATABASE();` before running the approved migration in each environment. Check `SHOW CREATE TABLE statutory_renewals;` against the SQL and verify `/ready` with the new API. Repeating the script leaves an existing table in place and cannot repair a different table structure.

The migration adds an empty table. No historical declaration becomes verified. Deploy the API, browser build and scheduled worker together. An old worker ignores reminder pauses. During a rollback, suspend outdated workers until they can respect verified decisions, retain the table and private files and reconcile any uncertain uploads against storage keys.

## Review a date range

Administrators can open **Statutory documents → Expiry calendar and renewals → Compare date range**. Choose both dates and select **Apply dates**. The register compares the last approved expiry with the most recently submitted version. It also includes pending submissions and client-reported renewals outside that range. A new version does not replace an approved expiry until an administrator approves it. Use **Approved dates** for the monthly view and evidence review.

## Client

1. Open **Documents** and expand **Expiry calendar and renewals**.
2. Find the current approved certificate. Choose **No expiry date** for an undated record.
3. Choose **Add renewal proof** and upload the application acknowledgement. The limit is 10 MB for a PDF, JPG, PNG or WebP.
4. Use **View renewal proof** to see review notes. If the reviewer requests a correction, upload another copy. Earlier copies remain available to the owner and administrators. For a replacement certificate, submit a new Form 4 version.

## Administrator

1. Open **Documents**, expand the calendar and select **Proof awaiting review**.
2. Select **Review renewal proof**. Check the latest file against the certificate, client and application reference. Return incomplete evidence with a reason.
3. To accept an application, confirm that you checked it, choose **Verify the renewal application** and record the reason. The optional reminder pause starts unchecked. Choose it only if your organization allows pausing new notices for this version.
4. Save the decision and confirm it under **Verified applications**. The certificate remains visible in applicable expiry views and findings. Its validity dates do not change. Existing notifications and mail already queued are retained. The pause ends when a newer approved version takes over.

Each attempt records the original file size, hash, submitter and time. Review and download events are audited. A damaged or unavailable file prevents review. Only the owning client and administrators can retrieve files. The API also retains history for superseded approved versions.
