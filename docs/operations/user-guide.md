# SWM Portal role guide

This guide describes the Node portal screens and workflows in this branch. It does not replace organization policy, statutory advice, or the permissions assigned by an administrator. The EBWGR and compliance material is operational decision support; the portal does not file returns or certify regulatory compliance.

See the [bag register and pickup correction guide](bag-custody.md) for packing rules, QR labels, client stock, facility checks, exception reports and collection reminders.

## Sign in and access

- A public sign-up requests a **client** account. It stays pending until an administrator approves it. Public sign-up cannot create an administrator, driver, supervisor, or municipal account.
- Administrators provision drivers and scoped staff accounts. A supervisor or municipal user sees only the pages and client/facility scopes granted to that account.
- Use the account recovery links only after the organization has configured and verified its email delivery provider. Contact the administrator if a request is pending or access is disabled.
- Sign out when finished, especially on a shared device. Account status is checked on protected requests; an administrator disabling an account revokes its active portal access.

## Client workspace

1. **Company profile (Form 1):** enter organization, location, contact, and product information. Submit the initial profile for review. Later edits are review requests; wait for an administrator decision before treating them as approved.
2. **Waste disclosures (Form 2):** describe each waste stream and estimated generation/disposal details. Estimated values are not daily measurements. A stream must be approved before it can be used for Form 3 measurements.
3. **Daily waste log and pickup (Form 3):** add a dated measured quantity for an approved stream. Request pickup using only the available measured amounts. You may cancel before assignment. After collection evidence is reviewed, confirm receipt or report an issue with a note; an issue returns the pickup for administrator follow-up.
4. **Statutory documents (Form 4):** upload a document version with its type and validity dates, then monitor review/renewal status. Uploads are private and downloads are permission-checked. Open **Expiry calendar and renewals** to select a date or see overdue, next 90 days, renewal reported and undated views. The list counts the most recent approved version per client and document type. A pending upload leaves the approved date in force. Reporting an application for renewal does not extend validity or pause reminders.
5. **Documentary evidence (Form 5):** prepare and submit evidence records with the applicable references, weights, dates, and private attachments. Follow the review status and respond to requested changes.

**Before pickup confirmation**, open the approved company profile and select **Send verification link**. The primary contact must open the latest email and select **Verify email** within 30 minutes. This verifies the recipient for pickup codes separately from the account used to sign in. Check the verification status again after a profile change. When email is disabled, ask the administrator to configure delivery.

The portal records measured dates and presents business dates in India Standard Time. Do not upload sensitive records to a demo deployment unless its database, storage, access policy, and retention are approved for that data.

## Driver workspace

- **My pickups** lists only collections assigned to the signed-in driver.
- Open the assigned request, verify the source, and enter actual per-source weights and the collection details requested by the form.
- Start location sharing only for an assigned pickup. Keep the pickup page open for web tracking. The companion app requests separate permission for background updates. An administrator or assigned supervisor can check the most recent location and the time it was captured. A stale point cannot establish where a vehicle is now.
- Select **Stop sharing** when finished. The mobile app keeps this control available after sign-in expires. If offline, retry when connected to confirm the server has stopped accepting updates. Physical phone testing is still required before relying on locked-screen tracking.
- Explicit driver sign-out pauses that driver's active pickup sharing sessions on all devices. Start again with consent on the relevant pickup.
- Attach the requested pickup photo and submit. Keep the device online until the submission is confirmed. Do not submit a second copy just because the page is still responding; refresh and check the request status first.

## Check a collection

- Use **Pickup status** to narrow the loaded requests or assignments. **View timeline** shows the recorded collection events in India time. The owning client and administrator can see the receipt weight after facility intake. A completed client confirmation can precede the MRF receipt.
- **Original photo** opens the private upload. **GPS copy** generates a separate JPEG after the driver submits the measured collection. Its time comes from the GPS reading, which can differ from the photograph time. The server checks the original byte count and checksum on each read.
- The pickup map displays the latest consented position, accuracy radius and the current approved site boundary. A supervisor must have assignment permission and client scope. Select a different driver or use **Fit pickup area** to restore the view. The geographic grid works without an external tile provider. An administrator who opens the separate street map link shares the selected coordinates with OpenStreetMap.
- Record at most three decimal places in kilograms. An excess against any one source is rejected. An underweight report or a location outside the approved area requires exception review. Do not invent a matching quantity to get past a review.

## Supervisor and municipal workspaces

- **Supervisors** see only the clients, facilities, and tabs an administrator assigns. Depending on granted tabs, they can schedule eligible pickups, review collection evidence, or perform facility-scoped MRF operations. A record outside the assigned scope is unavailable even if its numeric ID is known.
- **Municipal users** have read-only access to the assigned municipal summary and allowed records. They cannot assign a driver, change a client record, or post an MRF transaction.
- Ask an administrator to correct missing scope or tab access. Do not share another user's credentials to get around a scope restriction.

## Administrator workspace

- **Overview and client accounts:** review live account totals, pending access, profile requests, recent registrations, and client details. Approve or disable accounts only after the organization's access checks.
- **Driver accounts and supervisor access:** provision staff accounts, pause or restore access, and assign explicit client/facility scopes and tab permissions. Public client sign-up never grants staff roles.
- **Forms and compliance:** review waste disclosures, statutory documents, Form 5 evidence, and configured expiry/weight alerts. Configure thresholds with the organization/domain owner; the portal does not establish legal thresholds automatically.
- **Form 4 AI advisory:** if the organization has enabled it, an administrator may check the per-document confirmation and request an optional reading of a pending document. The file is sent to the configured OpenAI API and may incur charges. Verify every extracted detail against the private source file; AI cannot approve, reject, or establish legal compliance. Use this only under the organization's approved provider and data-handling policy.
- **Pickup operations:** assign an active driver, vehicle, and future schedule; review submitted evidence and decide whether it is acceptable or needs follow-up. A reviewed pickup waits for client confirmation before it can close.
- **MRF inventory:** record eligible receipts, rejections, processing, dispatches, quality assessments, and recycler receipts. Processing input must equal recovered output plus loss. Corrections append compensating ledger entries; they do not erase the original record. Follow the [dispatch and recipient guide](dispatch.md) for proof uploads, administrator decisions, stock allocation and recycler reconciliation.
- **Reports, evidence, and audit:** filter operational records, reconcile stock, export allowed CSV reports, and inspect privileged activity. A report's stages are separate quantities and should not be summed as if each were a distinct mass of waste.

## Notifications and errors

- The notification center shows in-portal notices. Email delivery is a separate provider integration and may be disabled; an in-portal notice alone is not proof that an email was delivered.
- If the page says the request could not be completed, note the displayed reference/request ID and send it to the portal administrator with the page and time. Do not send passwords, OTPs, database credentials, or private attachments in a support message.
- `/health` confirms that the service process responds. `/ready` also checks database connectivity and required schema. A migration-required or database-unavailable result is an operator issue; clients and staff should not run SQL migrations.

## Local development quick start

Use Node 24.23.0 and npm 10 or newer. Configure `.env` from `.env.example` with an isolated development database, then apply the numbered migrations to that database only.

```powershell
npm ci
npm run dev
```

In a second terminal, run `npm run dev:web` and open `http://localhost:5173`. For the same-origin production build, run `npm run build` then `npm start`. See the root [README](../../README.md) and [operations runbook](runbook.md) for deployment and recovery procedures.
