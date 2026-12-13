# Hosting and service cost planning

This is a budgeting worksheet, not a quote or promise that a provider currently has a free tier. Provider plans, quotas, billing rules, currency conversion, taxes, and overage rates change. Verify the selected plan and current terms before entering payment details or using organization data.

## Current application shape

- The Node/Express service serves both the built React frontend and `/api/v1` from one origin. The current session and CSRF design assumes same-origin requests. A separate Netlify frontend would require a deliberate cross-origin cookie, CSRF, CORS, and domain configuration change; it is not required by this branch.
- TiDB Cloud is the database target already configured by the project. Its tier and usage charges are separate from web hosting.
- Local private-file storage is for development only. Production configuration requires private S3-compatible object storage.
- Budget for email and verified-recipient pickup codes alongside private storage. A reduced-mode deployment can start without email and storage but cannot complete those workflows. Reminders and AI are separate opt-in services.
- Core workflow code does not require a paid AI, mapping, SMS, or WhatsApp API. Keep optional integrations disabled until the organization has selected and costed them.

## Cost categories to include

| Cost line | What drives the bill | Planning input |
| --- | --- | --- |
| Node web service | Instance plan, runtime hours, scaling, bandwidth | Provider plan and expected monthly runtime |
| Database | Compute/tier, storage, connections, backups, transfer | Expected records, file metadata, query load, backup retention |
| Private object storage | Stored GB, requests, egress, retention/versioning | Average file size × monthly uploads × retention, plus downloads |
| Email | Verification/recovery/notification volume and provider plan | Messages per month × current rate or included allowance |
| OTP/SMS/WhatsApp | Messages, destination, template, provider fees | Messages × current country/channel rate; enable only if required |
| Scheduler/worker | Runtime or managed job plan, retries, queue monitoring | Runs per day × runtime and provider plan |
| Optional AI/OCR | Input/output tokens or pages, model, retries | Expected requests/pages × current provider rate |
| Domain and monitoring | Domain renewal, logs, alerts, uptime checks | Annual renewal and selected monitoring plan |
| Tax and overage buffer | Applicable tax, currency conversion, quota overage | Current invoice terms plus an organization-approved reserve |

Estimate monthly total as:

```text
web service + database + worker/scheduler + domain/monitoring
+ (stored GB × storage rate) + (egress GB × egress rate)
+ (email count × email rate) + (OTP count × OTP rate)
+ (AI tokens/pages × service rate) + taxes + overage reserve
```

Record low, expected, and peak usage separately. Recalculate when user count, retention, file sizes, reports, or notification frequency changes. Set provider usage alerts and spending limits where available; review invoices and disable unused integrations.

## Free/demo planning

Treat a free allowance as a time-limited or quota-limited demo budget, not an availability guarantee. Confirm current eligibility, sleeping/cold-start behavior, persistent disk/storage behavior, backup availability, bandwidth, connection limits, and acceptable use in the provider's own account before launch. Do not place sensitive organization records on a demo plan unless the organization approves its security, residency, access, and recovery controls. Never use the local filesystem as the production evidence store.

The planning brief's prior figures of INR 2,700 and INR 10,650 per month were illustrative placeholders, not verified supplier prices. They must not be used for procurement or represented as current costs without rebuilding this worksheet from the selected provider's current rates and expected usage.

## Procurement checkpoints

1. Price the Render web service and TiDB tier independently; include backups and expected traffic rather than selecting solely by a “free” label.
2. Select private object storage and confirm private access, TLS, lifecycle/retention, backup, and restore behavior before uploading real evidence.
3. Price email and any required recipient OTP channel using the organization's expected monthly volume and Indian destinations.
4. Decide whether a durable external scheduler/worker is needed for reminders; a sleeping web process is not a reliable timer.
5. Keep AI/OCR optional. Add provider usage ceilings and a manual review path before enabling them.
6. Confirm who owns billing, invoices, alerts, secret rotation, backups, and account recovery.

Provider starting points supplied by the project owner: [Render pricing](https://render.com/pricing) and [TiDB Cloud pricing](https://www.pingcap.com/tidb-cloud-pricing/). Recheck current pricing, quotas, and terms directly before deployment or purchase.
