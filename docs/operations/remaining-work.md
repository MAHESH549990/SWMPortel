# SWM Portal handover checklist

Reviewed on 13 December 2026 against the owner's master requirements. The [acceptance report](../project-completion-status.md) records completed checks. The priorities below describe remaining work and the evidence needed to close it.

## Before an organization relies on the service

| Priority | Current behavior | Remaining work and acceptance check |
| --- | --- | --- |
| 1. Collection exceptions | Reviewers can flag a discrepancy. An out-of-area or short collection cannot be accepted as a matching collection. | Allow a reviewer to request a corrected submission, retain the original and compare both versions. Test GPS denial, disputed weight, partial collections, a replacement photo and rejected resubmission. Never treat a manual decision as GPS proof. |
| 2. Pending waste | Threshold rules compare a single daily measurement to its stream's threshold. | Total uncollected waste per client and stream, subtract confirmed quantities once, include the first pickup and time-based intervals, and deduplicate notices. With a 10 kg limit, 4 + 4 + 3 kg should trigger an alert even though each log is below the limit. |
| 3. Vendor and dispatch evidence | Inventory movements, allocations, recycler receipts and Form 5 references are recorded. | Require reviewer evidence of vendor authorization. Link recipient, PCB authorization, invoice, vehicle, transport and weighbridge details to each dispatch. Test expired and missing authorizations and a mixed-client dispatch. |
| 4. Data protection | Local fixtures and simulated providers exercise the workflow. | Verify private cloud upload and download after a redeploy and an actual denied download across clients. Restore a database and its matching files into a separate environment. Confirm staff access, private file and GPS retention, and the rollback owner. |
| 5. Transactional email | Contact verification and pickup codes work with simulated delivery. | Verify the sender, account recovery, contact confirmation, real OTP delivery, retries and delivery status in staging. Check the independent scheduler when the web service sleeps. Use only approved staging recipients. |
| 6. Driver devices | The web form submits collection proof. The companion app handles sign-in, assignment viewing and consented GPS. | Build and sign Android and iPhone apps. Test a walk or drive using an authorized test pickup with the screen locked, permission refused or revoked, network loss, stop and logout. Verify the map marks old readings stale. Document OS interruptions and force-close behavior. |
| 7. Release | The deployed version and the development branch can differ. | Review the exact branch revision, stage it with production-like settings, verify cookies, recovery and scoped access, and obtain owner approval for cutover. Test the actual deployed revision after release. |

## Remaining requirements from the report

- **Documents and renewals.** Add a calendar with expiry and pending-renewal views, private renewal proof, human review and a clear rule for pausing reminders. Add PDF text extraction and a scanned-document fallback with manual confirmation.
- **Communications.** Add an administrator recipient preview, selected or all eligible clients, explicit confirmation, private links and per-recipient delivery history. Keep optional channels disabled until approved.
- **Reports and compliance.** Extend client and municipal reporting within their assigned scopes. Show missing evidence, unverified vendor records, discrepancies, dispatch references and delivery failures. Check printed PDFs and spreadsheets against the same filtered totals. Validate any EBWGR rules and their sources with the organization before using them for advice.
- **AI assistance.** Form 4 analysis has a provider adapter and mock tests. Real analysis, approved document handling, quotas and spending limits remain unverified. Keep human review mandatory. Optional assisted audit drafts and proposed custom fields need a preview and explicit confirmation.
- **Permissions and usability.** Expand the authorization tests across every protected endpoint and private download. Complete permission changes, contact verification coverage, attachment rules for custom fields, browser error states, keyboard and touch interactions, upload progress and unsaved-change protection.

## Recommended improvements after the core workflow

1. Give reviewers a single queue for unresolved exceptions, sorted by age and client. Link each item to the exact source records and owner.
2. Create a pickup evidence pack containing the event timeline, verified copies, measured quantities, MRF receipt and dispatch references. Recheck access at download time.
3. Show administrators when a provider is unavailable, when a scheduled job last ran and how many deliveries need attention. Exclude credentials and private message content.

The [operations runbook](runbook.md) covers configuration and rollout. The [staging test instructions](staging-acceptance.md) describe the automated test boundaries.
