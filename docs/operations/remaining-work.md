# SWM Portal handover checklist

Reviewed on 18 December 2026 against the owner's master requirements. The [acceptance report](../project-completion-status.md) records completed checks. The priorities below describe remaining work and the evidence needed to close it.

## How much is left

**The core workflow is ready for a demonstration. Organization handover is still pending.** The original report has nine phases, numbered 0 through 8. They vary in size. Counting every page or passing test as an equal share would overstate progress.

| Report phase | Demonstrated or implemented | What remains |
| --- | --- | --- |
| 0–1 · Foundation | Node backend, application shell, signup, approval, login, sessions, migration scripts and readiness | Test the deployed configuration, session behavior and recovery plan on the release candidate |
| 2 · Onboarding | Company review, stream approval, thresholds and configurable fields | Complete private attachment handling outside Form 5 and check field permissions |
| 3 · Collection | Measurements, pickup assignment, photos, simulated GPS and pickup codes, bag custody and dispute review | Confirm physical bag and seal rules, real code delivery, signed phone apps and field tests |
| 4 · Documents | Statutory documents, renewals, private proof, English OCR, calendar, evidence review and notices | Use real layouts, exercise cloud storage after deployment and prove scheduled delivery and retry |
| 5 · Materials recovery | Receipt, processing, loss, rejection, correction, allocation, dispatch and recycler receipts | Agree transporter, recipient and invoice policy and review a real handover |
| 6 · Reporting | Admin evidence, reports, audit history and scoped municipal totals | Extend scoped exports and exception reporting and reconcile printed and spreadsheet totals |
| 7 · Integrations | Service adapters, alerts, browser updates and opt-in document advice | Verify live providers, background processing, permission coverage and approved AI scope |
| 8 · Handover | Isolated five-role tests, cleanup checks and operating instructions | Rehearse backup restore, confirm release migration and permissions, approve cutover and verify the deployed revision |

The seven checks below overlap the phases. Only the organization can confirm field policy, approve real recipients and sign off on launch. A verified sender, durable private storage and signed phone builds are the biggest external dependencies.

## Before an organization relies on the service

| Priority | Current behavior | Remaining work and acceptance check |
| --- | --- | --- |
| 1. Collection exceptions and bag checks | Reviewers can return evidence to the driver. Old photos and source weights are archived. The [bag register](bag-custody.md) records labels, quantities and handovers. | Confirm the organization's colours, weight limits, stock policy and physical seals. Test device camera scans, print durability, GPS refusal and disputed handovers with field staff. |
| 2. Pending waste | Threshold rules sum each client's outstanding stream, deduct confirmed collections and check the oldest outstanding date. Both first-pickup and multi-day totals have been exercised. | Confirm the chosen reminder frequency with the owner. Verify actual delivery across scheduler restarts and a time-zone boundary. |
| 3. Vendor and dispatch evidence | [Dispatch review](dispatch.md) ties a facility and stream to an administrator-reviewed recipient, private proof, transport references and source allocations. Mixed-client lots, expiry, access and duplicates have been exercised. | Confirm recipient evidence and invoice policy with the owner. Verify any separate driver-side transporter authorization and external checks. Rehearse the storage and cutover steps. |
| 4. Data protection | Local fixtures and simulated providers exercise the workflow. | Verify private cloud upload and download after a redeploy and an actual denied download across clients. Restore a database and its matching files into a separate environment. Confirm staff access, private file and GPS retention, and the rollback owner. |
| 5. Transactional email | Contact verification and pickup codes work with simulated delivery. | Verify the sender, account recovery, contact confirmation, real OTP delivery, retries and delivery status in staging. Check the independent scheduler when the web service sleeps. Use only approved staging recipients. |
| 6. Driver devices | The web form submits collection proof. The companion app handles sign-in, assignment viewing and consented GPS. | Build and sign Android and iPhone apps. Test a walk or drive using an authorized test pickup with the screen locked, permission refused or revoked, network loss, stop and logout. Verify the map marks old readings stale. Document OS interruptions and force-close behavior. |
| 7. Release | The deployed version and the development branch can differ. | Review the exact branch revision, stage it with production-like settings, verify cookies, recovery and scoped access, and obtain owner approval for cutover. Test the actual deployed revision after release. |

## Remaining requirements from the report

- **Documents and renewals.** [Renewal review](renewals.md) covers private applications and optional reminder pauses. [Document review](document-review.md) covers PDF text, English scan recognition and manual confirmation. Confirm the organization's policy and verify real document layouts, storage and performance on the intended devices.
- **Communications.** [Client notices](client-notices.md) include preview, confirmation, client email preferences, signed-in links and per-recipient history. Verify delivery with an approved staging sender and consenting recipient. Keep optional external channels off until approved.
- **Reports and compliance.** Extend client and municipal reporting within their assigned scopes. Show missing evidence, unverified vendor records, discrepancies, dispatch references and delivery failures. Check printed PDFs and spreadsheets against the same filtered totals. Validate any EBWGR rules and their sources with the organization before using them for advice.
- **AI assistance.** Form 4 analysis has a provider adapter and mock tests. Real analysis, approved document handling, quotas and spending limits remain unverified. Keep human review mandatory. Optional assisted audit drafts and proposed custom fields need a preview and explicit confirmation.
- **Permissions and usability.** Expand the authorization tests across every protected endpoint and private download. Complete permission changes, contact verification coverage, attachment rules for custom fields, browser error states, keyboard and touch interactions, upload progress and unsaved-change protection.

## Recommended improvements after the core workflow

1. Give reviewers a single queue for unresolved exceptions, sorted by age and client. Link each item to the exact source records and owner.
2. Create a pickup evidence pack containing the event timeline, verified copies, measured quantities, MRF receipt and dispatch references. Recheck access at download time.
3. Show administrators when a provider is unavailable, when a scheduled job last ran and how many deliveries need attention. Exclude credentials and private message content.

The [operations runbook](runbook.md) covers configuration and rollout. The [staging test instructions](staging-acceptance.md) describe the automated test boundaries.
