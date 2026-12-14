# SWM Portal data model overview

The diagram shows the current relational ownership and workflow links. Some migration 011 tables may not yet exist in a particular database; check `/ready` and the migration status before relying on them.

```mermaid
erDiagram
  USERS ||--o{ WASTE_BAG_TYPES : receives
  WASTE_CATEGORIES ||--o{ WASTE_BAG_TYPES : configures
  WASTE_BAG_TYPES ||--o{ WASTE_BAG_EVENTS : records
  WASTE_BAG_TYPES ||--o{ WASTE_BAGS : labels
  CLIENT_DAILY_WASTE_LOGS ||--o{ WASTE_BAGS : packs
  PICKUPS o|--o{ WASTE_BAGS : reserves
  WASTE_BAGS ||--o{ WASTE_BAG_STAMPS : traces
  PICKUPS ||--o{ PICKUP_CORRECTIONS : archives
  USERS ||--o| CLIENT_PROFILES : owns
  CLIENT_PROFILES ||--o{ CLIENT_PROFILE_CONTACTS : has
  CLIENT_PROFILES ||--o{ CLIENT_PROFILE_REQUESTS : changes
  USERS ||--o{ CLIENT_WASTE_DISCLOSURES : submits
  WASTE_CATEGORIES ||--o{ CLIENT_WASTE_DISCLOSURES : classifies
  CLIENT_WASTE_DISCLOSURES ||--o{ WASTE_DISCLOSURE_REQUESTS : reviews
  CLIENT_WASTE_DISCLOSURES ||--o{ CLIENT_DAILY_WASTE_LOGS : measures
  USERS ||--o{ CLIENT_DAILY_WASTE_LOGS : records
  USERS ||--o{ PICKUPS : requests
  PICKUPS ||--o{ PICKUP_LOG_ALLOCATIONS : allocates
  CLIENT_DAILY_WASTE_LOGS ||--o{ PICKUP_LOG_ALLOCATIONS : source
  USERS ||--o{ PICKUPS : assigned_driver
  PICKUPS ||--o| PICKUP_DRIVER_SUBMISSIONS : reports
  PICKUPS ||--o{ PICKUP_PHOTOS : evidence
  USERS ||--o{ CLIENT_STATUTORY_DOCUMENTS : uploads
  CLIENT_STATUTORY_DOCUMENTS ||--o{ STATUTORY_DOCUMENT_AI_ANALYSES : advisory_history
  USERS ||--o{ STATUTORY_DOCUMENT_AI_ANALYSES : requests
  USERS ||--o{ CLIENT_DOCUMENTARY_EVIDENCE : submits
  CLIENT_DOCUMENTARY_EVIDENCE ||--o{ PRIVATE_EVIDENCE_FILES : attaches
  MRF_FACILITIES ||--o{ MRF_INVENTORY_MOVEMENTS : records
  MRF_FACILITIES ||--o{ MRF_OPERATIONS : records
  WASTE_CATEGORIES ||--o{ MRF_INVENTORY_MOVEMENTS : categorizes
  WASTE_CATEGORIES ||--o{ MRF_OPERATIONS : classifies
  MRF_INVENTORY_MOVEMENTS ||--o{ MRF_DISPATCH_ALLOCATIONS : source_or_outflow
  MRF_OPERATIONS ||--o{ MRF_INVENTORY_MOVEMENTS : posts
  MRF_OPERATIONS ||--o| MRF_OPERATIONS : corrects
  MRF_FACILITIES ||--o{ MRF_VENDOR_AUTHORIZATIONS : scopes
  WASTE_CATEGORIES ||--o{ MRF_VENDOR_AUTHORIZATIONS : covers
  PRIVATE_EVIDENCE_FILES o|--o| MRF_VENDOR_AUTHORIZATIONS : supports
  MRF_VENDOR_AUTHORIZATIONS ||--o{ MRF_DISPATCH_EVIDENCE : authorizes
  MRF_INVENTORY_MOVEMENTS ||--o| MRF_DISPATCH_EVIDENCE : documents
  PRIVATE_EVIDENCE_FILES ||--o| MRF_DISPATCH_EVIDENCE : proves
  USERS ||--o{ USER_CLIENT_SCOPES : assigned
  USERS ||--o{ USER_FACILITY_SCOPES : assigned
  USERS ||--o{ USER_TAB_PERMISSIONS : receives
  USERS ||--o{ NOTIFICATIONS : receives
  USERS ||--o{ AUTH_CHALLENGES : verifies
  USERS ||--o{ AUDIT_EVENTS : acts
```

## Data invariants

- A client owns its profile, disclosures, daily logs, pickups, statutory documents and Form 5 evidence. API access is scoped to the authenticated account.
- A pickup allocation links measured Form 3 source rows to requested and collected quantities; allocation checks prevent requesting more than measured availability.
- Pickup completion requires accepted evidence and client confirmation. Production client confirmation additionally consumes a verified-recipient OTP.
- An MRF receipt creates accepted stock movements only after a pickup is reviewed, photo-backed and client-confirmed. Rejections, processing and dispatches allocate outflows to available inbound lots; corrections append compensating records.
- Staff scope relationships and tab permissions are independent. Each staff request checks role, permission and assigned client/facility identifiers server-side.
- Private file metadata stores opaque storage keys, not public file paths. Downloads perform a separate ownership/scope check and audit the access.
- Audit events preserve workflow actors and request IDs. Corrections should be represented as compensating records, not silent history deletion.

AI advisory output is private administrator-only data. It remains distinct from the document's human review status and from the statutory document itself.

For authoritative column definitions, read `database/schema.sql` and migrations `001` through `018` in order, then verify the exact target schema with read-only catalog queries.
