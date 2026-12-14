# SWM Portal role and scope matrix

All API permissions are enforced server-side. UI navigation visibility is not an access check. Supervisor/municipal permissions require active account status, explicit tab permission, and administrator-assigned client/facility scopes.

| Capability | Admin | Client | Driver | Supervisor | Municipal staff |
|---|---|---|---|---|---|
| Configure bags or supply stock | All active clients | No | No | No | No |
| View labels, stamps and stock | All | Own only | No register access | No register access | No |
| Report damaged empty bags | All | Own issued stock | No | No | No |
| Verify bag labels | Facility receipt | Choose own labels | Assigned pickup | Scoped facility receipt | No |
| Request evidence corrections | Submitted pickups | No | No | Pickup review tab and client scope | No |
| View prior pickup evidence | All | Own only | Assigned only | Pickup review tab and client scope | No |
| Public signup | No | Pending account only | No | No | No |
| View/manage client accounts | All clients | Own account | No | Assigned clients, read only | Assigned clients, read only |
| Submit Form 1–5 | No | Own organization | No | No | No |
| Review Forms 1, 2, 4, 5 | All organizations | No | No | No | No |
| View measured Form 3 records | All organizations | Own organization | Assigned pickup sources | Assigned clients only through current review/summary scope | Assigned clients through read-only summary |
| Request/cancel pickup | All pickup operations | Own unassigned requests | No | No | No |
| Assign driver, vehicle and pickup time | All pickups | No | No | Assigned clients + explicit `pickup_assignments` permission | No |
| View pickup assignments | All pickups | Own pickups | Own assigned pickups | Assigned client requests, assignments and reviews per explicit permission | No |
| Upload pickup GPS and photo | No | No | Own assigned pickup | No | No |
| Review pickup evidence and flag exceptions | All pickups | No | No | Assigned clients only, `pickup_review` permission | No |
| Confirm or dispute pickup receipt | No | Own pickups | No | No | No |
| Read facility inventory ledger | All facilities | No | No | Assigned facility + `mrf_operations` permission | Assigned facility + `mrf_operations` permission |
| Submit and read recipient and dispatch files | All facilities | No | No | Assigned facility and MRF operations permission | No |
| Approve, reject or revoke a recipient | Yes. Download required before approval | No | No | No | No |
| Record MRF receipts, rejections, processing, corrections, dispatches, quality checks and recycler receipts | All facilities | No | No | Assigned facility + `mrf_operations` permission; pickup-linked actions also require assigned client scope | No |
| Read municipal summary | All operational data | Own dashboard | Own assigned jobs | No | Assigned clients/facilities + `municipal_reports` permission |
| Create/assign staff scopes | Yes | No | No | No | No |
| View private pickup photo | All pickups | Own pickups | Own assigned pickup | Assigned client + `pickup_review` permission | No |
| View/download private documents | Review scope per route | Own documents | No | No | No |

## Scoped staff sections

| Permission key | Allowed role | Required accompanying scope | Current behavior |
|---|---|---|---|
| `client_records` | Supervisor or municipal staff | One or more active client IDs | Read-only assigned client directory |
| `mrf_operations` | Supervisor or municipal staff | One or more active facility IDs; pickup-linked supervisor actions also require the client scope | Supervisor: facility-scoped MRF transactions and records. Municipal staff: read-only inventory/movements only. |
| `pickup_assignments` | Supervisor | One or more active client IDs | Assign active drivers, vehicle and future collection time to new requests in assigned client scope |
| `pickup_review` | Supervisor | One or more active client IDs | Review only pickups for assigned clients; accept only matching, in-geofence submissions with uploaded photo; otherwise require exception handling |
| `municipal_reports` | Municipal staff | Client and/or facility IDs | Read-only Form 3 and stock summary for assigned scopes |

Disabled accounts and invalid roles are denied before protected data is returned. Private file access is independently checked against ownership or explicit scope and audited. New capabilities must update this matrix and add positive and cross-role denial checks before release.

Database-backed role acceptance remains unverified until tested with isolated staging users and scopes. Do not test against the live organization database.
