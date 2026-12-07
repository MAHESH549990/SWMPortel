# Implemented API routes (current Node slice)

All routes are same-origin JSON under `/api/v1`. Errors use `{ "error": { "code", "message", "requestId" } }`; successful responses use `{ "data", "message?" }`. Session mutations require a valid `X-CSRF-Token` obtained from `/auth/csrf` (or returned after login). Every protected request re-reads account status and role from `users`.

| Method | Route | Access | Purpose |
|---|---|---|---|
| GET | `/health` | Public | Process liveness; no database check |
| GET | `/ready` | Public | Database and required-schema readiness |
| GET | `/api/v1/auth/csrf` | Public session | Issue the session CSRF token |
| POST | `/api/v1/auth/signup` | Public + CSRF | Create a pending client request only |
| POST | `/api/v1/auth/login` | Public + CSRF + rate limits | Authenticate active account and rotate session |
| POST | `/api/v1/auth/logout` | Signed in + CSRF | Revoke current session |
| GET | `/api/v1/auth/me` | Signed in | Return current active user |
| GET | `/api/v1/admin/overview` | Admin | Read live client totals, account-approval queue, Form 1 reviews, and recent registrations |
| GET | `/api/v1/admin/users` | Admin | Search/filter client accounts and status counts |
| GET | `/api/v1/admin/users/:id` | Admin | Read a client account detail |
| PATCH | `/api/v1/admin/users/:id/status` | Admin + CSRF | Approve, disable, or restore a client; append audit event |
| GET | `/api/v1/admin/profile-requests` | Admin | List pending Form 1 profile requests |
| PATCH | `/api/v1/admin/profile-requests/:requestId` | Admin + CSRF | Approve or return a client profile request; audit the decision |
| GET | `/api/v1/admin/audit-log` | Admin | Read the latest account audit events |
| GET | `/api/v1/clients/me/profile` | Active client | Read own Form 1 profile and pending review status |
| PUT | `/api/v1/clients/me/profile` | Active client + CSRF | Save initial draft, submit initial profile, or request a reviewed change |

Form 1 currently supports the company/facility fields, three contacts with verification kept explicitly separate, optional complete geofence bounds, initial submissions, versioned edit requests, admin approval/return remarks and audit events. Dynamic administrator-defined fields and evidence-based contact verification are not implemented yet.

Not yet implemented: email verification/reset, scoped permissions, Form 2 waste disclosures, pickup assignments, driver evidence, document workflows, MRF ledger, notifications, exports, AI/provider adapters, WebSockets, and OpenAPI generation. Route presence is not inferred from the proposed requirements contract.
