# Initial role matrix

| Capability | Admin | Client | Nagar Nigam | Driver | Supervisor |
|---|---:|---:|---:|---:|---:|
| Public signup | No | Pending request only | No | No | No |
| Sign in | Active account | Active account | Active account | Active account | Active account |
| Client account directory/detail | Yes | No | No | No | No |
| Approve/disable/restore client account | Yes | No | No | No | No |
| Current client workspace | No | Own account shell | Not implemented | Not implemented | Not implemented |
| Form 1 and Form 2 records | Review/manage | Own records | Not implemented | Not implemented | Not implemented |
| Form 3 daily measured waste log | Read-only global list | Create/read own entries for approved streams | Not implemented | Not implemented | Not implemented |
| Request/cancel an unassigned pickup for own measured logs | No | Yes | No | No | No |
| Assign pickup to an active driver, vehicle and time | Yes | No | No | No | Not implemented |
| Read own assigned pickup worklist | No | No | No | Yes | No |
| Submit actual pickup weights and consented one-time GPS for own assignment | No | No | No | Yes | No |
| Upload a private pickup photo for own assignment | No | No | No | Yes | No |
| View pickup photo evidence | Global | Own pickups | No | Own assignments | Pending scoped facility review |
| Review pickup measurement or flag an exception | Yes | No | No | No | Pending scoped facility review |
| Pickup completion evidence, client confirmation and exception review | Pending | Pending | Pending | Pending | Pending |
| Facility-scoped workflow | Pending | No | Pending | Pending | Pending |

All unlisted actions are denied. The Node foundation currently checks the stored role and active status on protected requests. Facility, client, and tab scopes do not exist in the baseline schema and must be designed as additive relationships before scoped workflows are enabled. Pickup reads and assignment actions are server role-protected; the driver endpoint returns only the signed-in driver's assigned pickups. Hiding navigation is not considered authorization.
