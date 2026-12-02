# SWM Compliance Portal

Stage 1 foundation for an organization-facing solid waste management portal. The application uses PHP 8.2+, MySQL 8, server-rendered pages, and a role-aware session foundation.

## Local setup

1. Install PHP 8.2+ with PDO MySQL.
2. Create a MySQL database and import `database/schema.sql`.
3. Copy `.env.example` to `.env` and set the database credentials.
4. Point the web server document root to `public/` and route requests through `public/index.php`.
5. From the project root, run `php bin/create-admin.php "Organization Admin" admin@example.org` and choose a strong password when prompted. This script runs only in the command line and refuses to bootstrap if an active administrator already exists.

For a quick local PHP server, run `php -S 127.0.0.1:8080 -t public public/index.php` after configuration. This is for development only, not production hosting.

## Security foundation

- Passwords are checked with PHP's password hashing APIs.
- Database calls use PDO prepared statements and native prepares.
- POST requests require a session CSRF token.
- Session cookies are HttpOnly and SameSite Lax; enable `SESSION_SECURE_COOKIE=true` behind HTTPS.
- Session ID rotates after login; authorization checks use server-side role data.
- Error details are hidden when `APP_DEBUG=false`.
- Secrets belong in the host's environment settings, never in source control.

This is an incremental foundation, not a finished or production-approved compliance system. Before organizational records are onboarded, continue with account lifecycle controls, stronger abuse monitoring, audit logging, and production deployment configuration.

Public sign-up creates a pending client account request. An active administrator must approve it from Administration before the user can sign in. If you imported an earlier version of the schema, update the status column once with:

```sql
ALTER TABLE users MODIFY status ENUM('pending','active','disabled') NOT NULL DEFAULT 'pending';
```

## Author
-- Mahesh Bhatt
