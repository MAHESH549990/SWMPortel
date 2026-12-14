# Dispatch stock and verify recipients

## At the facility

1. Open **MRF inventory** and choose the facility that holds the stock. A supervisor needs access to that facility and the MRF operations tab.
2. Under **Dispatch stock → Add recipient**, select the stream, enter recipient details, the PCB authorization number and both dates, then attach the authorization. PDF, JPEG, PNG and WebP are accepted up to 10 MB. Submit one authorization per facility and stream. Overlapping pending or approved records with the same number are refused.
3. An administrator opens **Authorizations**, downloads the file and checks the recipient, address, category and dates against the source. Record a reason when approving, rejecting or revoking. The portal records the download and decision. A human must verify the content and any external registration. The website cannot establish that someone actually read the file.
4. In **New dispatch**, select an approved recipient and stream. Enter net kg with up to three decimal places, vehicle, invoice number and date, weighbridge slip and e-way bill. Purchase order, sales order and remarks are optional. Attach one packet with the transport evidence. Confirm the recipient and weight before posting.
5. In **Dispatch history**, expand a load to see source lots, proof and status. Each invoice and slip can be used once per facility. If a request times out, check the register before retrying. A retry with the same key or references cannot create a second shipment.
6. Record the recycler receipt against the matching dispatch. Check the date and explain differences in weight. The authorization on historical receipts stays tied to the dispatch. A reversed dispatch is ineligible for receipt. A dispatch with a receipt cannot be reversed as undelivered stock.

## What the ledger records

- A dispatch checks the current approval, file digest and available kg on the server, then saves a recipient snapshot, evidence references, allocations and a stock debit in one database transaction. The oldest available lots are used first. An invalid, expired or revoked authorization blocks new dispatches.
- Allocations from directly identifiable pickup lots carry the matching client. Processed material with unknown origin stays unattributed. A supervisor cannot read out-of-scope client IDs in this register. The facility total can exceed the sum of quantities with a known client.
- Older records with no linked authorization remain identifiable as legacy loads. Never assume that a typed vendor name on a driver submission establishes PCB approval. A facility authorization applies to the outgoing load only.
- Authorization and dispatch files are private. Do not share download links with clients or municipal users. Storage and database backups must be recoverable together.

## Rollout after 017

Review [018_dispatch_evidence.sql](../../database/migrations/018_dispatch_evidence.sql) and verify the exact database, restore procedure and durable storage first. Apply once to a reviewed staging schema. The two new tables are additive and the migration leaves historical stock and recipients untouched. An existing table with different columns needs a separate inspection. Confirm both tables, indexes and foreign keys and run the [acceptance checks](staging-acceptance.md).

Deploy the matching API and web assets together after release approval. The dispatch endpoint now accepts binary proof and base64 UTF-8 JSON metadata. Previous JSON clients need updating. MySQL sessions use UTC and the portal uses the configured reporting calendar, normally Asia/Kolkata. Review older timestamps if the server previously ran with a different session offset. This change does not rewrite past timestamps.

Check readiness, scoped downloads and initial recipient approvals before enabling dispatch. If rollout fails, suspend new stock writes, preserve files and audit history and reconcile any ambiguous commits. Rolling the API back alone can re-enable dispatches without proof. Preserve the new tables while recovering the matching release. Never delete evidence as a rollback shortcut.
