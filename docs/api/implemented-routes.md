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
| GET | `/api/v1/admin/users` | Admin | Search/filter client accounts and status counts |
| GET | `/api/v1/admin/users/:id` | Admin | Read a client account detail |
| PATCH | `/api/v1/admin/users/:id/status` | Admin + CSRF | Approve, disable, or restore a client; append audit event |
| GET | `/api/v1/admin/audit-log` | Admin | Read the latest account audit events |

Not yet implemented: email verification/reset, scoped permissions, profile/waste forms, pickup assignments, driver evidence, document workflows, MRF ledger, notifications, exports, AI/provider adapters, WebSockets, and OpenAPI generation. Route presence is not inferred from the proposed requirements contract.
