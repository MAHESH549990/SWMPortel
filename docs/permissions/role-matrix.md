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
| Pickup, driver, facility and evidence modules | Pending later phases | Pending later phases | Pending later phases | Pending later phases | Pending later phases |

All unlisted actions are denied. The Node foundation currently checks the stored role and active status on protected requests. Facility, client, and tab scopes do not exist in the baseline schema and must be designed as additive relationships before their workflows are enabled. Hiding navigation is not considered authorization.
