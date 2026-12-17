# API Contract (`docs/API_CONTRACT.md`)

## 1. Conventions
- **Base Path**: `/api/v1`
- **Transport**: JSON over HTTP (`application/json`), except file uploads (`multipart/form-data`) and file downloads (binary stream with `Content-Disposition: attachment`).
- **Authentication**: `HttpOnly` cookie (`ca_auth_token`) validated against active `AuthSession` in MySQL.
- **CSRF**: `ca_csrf_token` cookie paired with `X-CSRF-Token` request header on mutating endpoints (`POST`, `PUT`, `PATCH`, `DELETE`).
- **Pagination**: Query params `?page=1&limit=20&sortBy=createdAt&sortOrder=desc`.
- **Standard Success Response**:
```json
{
  "success": true,
  "data": {},
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 42,
    "totalPages": 3
  }
}
```
- **Standard Error Response**:
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable error description",
    "details": []
  }
}
```
- **HTTP Status Codes**: `200 OK`, `201 Created`, `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict`, `422 Unprocessable Entity`, `429 Too Many Requests`, `500 Internal Server Error`.

---

## 2. API Endpoint Groups

### 2.1 System & Health
- `GET /api/v1/health` — Public liveness check (`{ status: "ok", service, environment, uptimeSeconds, timestamp }`).
- `GET /api/v1/health/ready` (`/db`) — Live MySQL readiness check (`SELECT 1` via Prisma).
- `GET /api/v1/system/diagnostics` — `[ADMIN]` Protected diagnostics summary (`liveness` + `readiness`).
- `GET /api/v1/auth/csrf-token` — Issues/refreshes `ca_csrf_token` cookie for SPA/Postman bootstrap.

### 2.2 Authentication & Account Management (`/api/v1/auth`)
- `POST /api/v1/auth/login` — Rate-limited + CSRF-protected login; creates `AuthSession` + `AuthRefreshToken`, sets `HttpOnly` `ca_auth_token` (short-lived JWT) and `ca_refresh_token` cookies.
- `POST /api/v1/auth/refresh` — Rate-limited + CSRF-protected atomic refresh-token rotation with reuse detection and session revocation.
- `POST /api/v1/auth/logout` — CSRF-protected; revokes current `AuthSession` + refresh tokens and clears auth cookies.
- `POST /api/v1/auth/logout-all` — CSRF-protected `[Authenticated]`; revokes all active sessions for the current user.
- `GET /api/v1/auth/me` — `[Authenticated]` Returns safe current user profile (`StaffProfile` / linked `ClientUser` summary).
- `POST /api/v1/auth/change-password` (also `PATCH`) — Rate-limited + CSRF-protected `[Authenticated]`; verifies current password, enforces policy & 72-byte limit, updates hash, revokes all active sessions.
- `GET /api/v1/auth/activate/validate?token=...` — Rate-limited; validates activation token status (`VALID`, `INVALID`, `ALREADY_USED`, `REVOKED`, `EXPIRED`, `INELIGIBLE`).
- `POST /api/v1/auth/activate` — Rate-limited + CSRF-protected; consumes activation token atomically, hashes password, and activates `PENDING_ACTIVATION` user.
- `POST /api/v1/auth/forgot-password` — Rate-limited + CSRF-protected; returns generic `200` regardless of account existence; issues hashed single-use reset token only for active accounts (never returned in public response).
- `GET /api/v1/auth/reset-password/validate?token=...` — Rate-limited; validates reset token status.
- `POST /api/v1/auth/reset-password` — Rate-limited + CSRF-protected; consumes reset token atomically, updates password, and revokes all active sessions.

### 2.2B Admin User Provisioning & Management (`/api/v1/users`)
- `GET /api/v1/users` — `[ADMIN]` Paginated user list from MySQL (`search`, `role`, `status`). Includes `hasPassword` boolean without exposing `passwordHash`.
- `POST /api/v1/users` — `[ADMIN]` Provision `STAFF` (with `StaffProfile`) or `CLIENT` user in `PENDING_ACTIVATION` status and issue activation token (`hasPassword: false`).
- `GET /api/v1/users/:id` — `[ADMIN]` Detailed account view (profile, `hasPassword`, active session count, pending activation info).
- `PATCH /api/v1/users/:id` — `[ADMIN]` Update permitted account details (blocks `role` changes and protected `ADMIN` edits) inside `Serializable` tx (`users -> staff_profiles FOR UPDATE`).
- `PATCH /api/v1/users/:id/status` — `[ADMIN]` Enable/disable eligible accounts (`ACTIVE`/`SUSPENDED`/`INACTIVE`/`PENDING_ACTIVATION`), revoking all active sessions on disable and blocking self-modification and `ADMIN` modification. Rejects promoting passwordless users to `ACTIVE` (`400 PENDING_ACTIVATION_REQUIRED`), allows restoring passwordless suspended users to `PENDING_ACTIVATION`, and rejects downgrading password-set users to `PENDING_ACTIVATION` (`400 PASSWORD_ALREADY_SET`).
- `POST /api/v1/users/:id/resend-activation` — `[ADMIN]` Revoke prior unused activation tokens and issue a fresh activation invitation.
- `GET /api/v1/dev/outbox`, `DELETE /api/v1/dev/outbox` — `[ADMIN, Development Only when EMAIL_PROVIDER=none]` Inspect/clear in-memory development links.

### 2.3 Staff Management (`/api/v1/staff`) — Phase 3A Implemented & Hardened in Batch 5
- `GET /api/v1/staff` — `[ADMIN]` Search/filter staff profiles (`employeeCode`, `designation`, `department`, `status`, `isAvailable`, `assignableOnly`) with genuine active assigned client counts & summaries. (Staff account provisioning & enable/disable live in `/api/v1/users`.)
- `GET /api/v1/staff/:id` — `[ADMIN | Self]` Get staff profile and active client assignments (`STAFF` restricted strictly to own profile and excludes `INACTIVE` client assignments).
- `PATCH /api/v1/staff/:id` — `[ADMIN]` + CSRF Update professional profile fields (`employeeCode`, `designation`, `department`, `maxActiveFilings`, `isAvailable`, `joinedAt`).
- *(Planned Phase 6)* `GET /api/v1/staff/suggestions` — `[ADMIN]` Automated assignment workload ranking.

### 2.4 Client Management, Portal Linking & Staff Assignments (`/api/v1/clients`) — Phase 3A Implemented & Hardened in Batch 5
- `GET /api/v1/clients` — `[ADMIN: all | STAFF: active assigned | CLIENT: active linked]` Server-side pagination, search (`clientCode`, `legalName`, `tradeName`, `PAN`, `GSTIN`, `contactPerson`, `primaryEmail`), filters (`entityType`, `status`), sorting, and genuine status counts.
- `POST /api/v1/clients` — `[ADMIN]` + CSRF Create individual or business client profile (optional GSTIN, PAN/GSTIN/TAN/CIN/PIN validation, `CLIENT_CREATED` audit event).
- `GET /api/v1/clients/:id` — `[ADMIN | Assigned STAFF | Linked CLIENT]` Role-scoped DTO (`CLIENT` excludes `internalSummary`, `assignments`, `clientUsers`, `createdBy`, and `auditLogs`; `INACTIVE` or nonexistent clients return consistent `403 FORBIDDEN` to non-`ADMIN` callers).
- `PATCH /api/v1/clients/:id` — `[ADMIN]` + CSRF Update permitted client fields (`CLIENT_UPDATED` audit event).
- `PATCH /api/v1/clients/:id/status` — `[ADMIN]` + CSRF Non-destructive status transition (`ONBOARDING` / `ACTIVE` / `INACTIVE`, `CLIENT_STATUS_CHANGED` audit event).
- `GET /api/v1/clients/:id/users` — `[ADMIN | Assigned STAFF]` List linked client portal accounts.
- `GET /api/v1/clients/:id/eligible-users` — `[ADMIN]` List unmapped `ACTIVE`/`PENDING_ACTIVATION` `CLIENT`-role accounts eligible for linking.
- `POST /api/v1/clients/:id/users` — `[ADMIN]` + CSRF Link an existing eligible `CLIENT`-role account (`CLIENT_USER_LINKED`; atomic primary-contact handling; rejects non-`CLIENT` or duplicate mappings).
- `PATCH /api/v1/clients/:id/users/:clientUserId` — `[ADMIN]` + CSRF Update designation, primary contact flag, or active status.
- `DELETE /api/v1/clients/:id/users/:clientUserId` — `[ADMIN]` + CSRF Immediately unlink portal account and revoke client visibility (`CLIENT_USER_UNLINKED`).
- `GET /api/v1/clients/:id/assignments` — `[ADMIN | Assigned STAFF]` List client staff assignments (`?includeInactive=true` for Admin audit review).
- `POST /api/v1/clients/:id/assignments` — `[ADMIN]` + CSRF Assign an active `STAFF` user (`PRIMARY`, `SECONDARY`, `REVIEWER`) cleanly preventing duplicates (`CLIENT_ASSIGNMENT_CREATED`).
- `PATCH /api/v1/clients/:id/assignments/:assignmentId` — `[ADMIN]` + CSRF Update role, deactivate/reactivate, or atomically reassign to another active staff member (`CLIENT_ASSIGNMENT_REASSIGNED` / `CLIENT_ASSIGNMENT_UPDATED`).
- `DELETE /api/v1/clients/:id/assignments/:assignmentId` — `[ADMIN]` + CSRF Deactivate assignment (`unassignedAt = NOW()`), immediately revoking staff access (`CLIENT_ASSIGNMENT_REMOVED`).

### 2.5 Services & Checklist Templates (`/api/v1/services`, `/api/v1/checklists`)
- **Batch 1 — Services & Checklist Templates *(Implemented & Verified — Phase 3B Batch 1)***:
  - `GET /api/v1/services` — `[ADMIN | STAFF (active only)]` Search, filter (`category`, `defaultFrequency`, `isActive`), sort (`code`, `name`, `category`, `createdAt`, `updatedAt`), and paginate catalog services (`ADMIN` receives `activeEnrollmentsCount`, `totalEnrollmentsCount`, `filingsCount`; `STAFF` receives scoped `activeEnrollmentsCount` for assigned non-inactive clients only, omitting total/filings counts). Explicit `?isActive=false` or `?isActive=ALL` by `STAFF` returns `403`.
  - `POST /api/v1/services` — `[ADMIN]` + CSRF Create service with trimmed uppercase unique `code` (`SERVICE_CREATED` audit event).
  - `GET /api/v1/services/:id` — `[ADMIN | STAFF (active only)]` Fetch service details and linked checklist templates (`STAFF` sees active templates & scoped `activeEnrollmentsCount`; inactive or nonexistent services return `403 FORBIDDEN` to `STAFF`).
  - `PATCH /api/v1/services/:id` — `[ADMIN]` + CSRF Update permitted service details (`FOR UPDATE` in `Serializable` tx) or activate/deactivate safely while preserving historical links (`SERVICE_UPDATED` / `SERVICE_STATUS_CHANGED`).
  - `GET /api/v1/checklists` — `[ADMIN | STAFF (active templates not linked to inactive services)]` Search, filter (`serviceId`, `eligibleForServiceId`, `GENERIC`, `isDefaultForService`, `isActive`), sort, and paginate templates (`STAFF` receives consistent `403 FORBIDDEN` on inactive/missing service filter IDs).
  - `POST /api/v1/checklists` — `[ADMIN]` + CSRF Create generic or service-linked checklist template (optional initial items); atomic default-template enforcement using `Serializable` + row locking (`CHECKLIST_TEMPLATE_CREATED`).
  - `GET /api/v1/checklists/:id` — `[ADMIN | STAFF (eligible active only)]` Fetch template metadata and ordered checklist items (`sortOrder asc`, `createdAt asc`, `id asc`); inactive/missing/ineligible templates return `403 FORBIDDEN` to `STAFF`.
  - `PATCH /api/v1/checklists/:id` — `[ADMIN]` + CSRF Update template metadata, linkage, active status (deactivating clears `isDefaultForService`), or default flag (`CHECKLIST_TEMPLATE_UPDATED` / `CHECKLIST_TEMPLATE_STATUS_CHANGED`). Allows metadata edits/deactivation on deactivated services while blocking relinking, reactivation, or default promotion (`409 SERVICE_INACTIVE`).
  - `POST /api/v1/checklists/:id/items` — `[ADMIN]` + CSRF Add checklist item with whitelisted extension metadata (`pdf,jpg,jpeg,png,xlsx,xls,csv,docx,doc,txt`; `CHECKLIST_ITEM_CREATED`).
  - `PATCH /api/v1/checklists/:id/items/:itemId` — `[ADMIN]` + CSRF Edit checklist item enforcing cross-template ownership (`CHECKLIST_ITEM_UPDATED`).
  - `DELETE /api/v1/checklists/:id/items/:itemId` — `[ADMIN]` + CSRF Remove item from template (`ON DELETE SET NULL` preserves historical `RequestItem` snapshots; `CHECKLIST_ITEM_REMOVED`).
  - `PUT /api/v1/checklists/:id/items/reorder` — `[ADMIN]` + CSRF Atomically reorder all unique template item IDs (`CHECKLIST_ITEMS_REORDERED`).
- **Batch 2 — Client-Service Enrollment *(Implemented — Phase 3B Batch 2)***:
  - `GET /api/v1/clients/:clientId/services` — `[ADMIN | Assigned STAFF | Linked CLIENT]` Query params: `page` (`1..1000`, default `1`), `limit` (`1..100`, default `15`), `search` (max `120`, matches service code/name and non-client checklist template name), `status` (`ALL` | `ACTIVE` | `PAUSED` | `DISCONTINUED`), `frequency` (`ALL` | `MONTHLY` | `QUARTERLY` | `ANNUAL` | `ONE_TIME`), `sortBy` (`serviceName` | `startDate` | `status` | `createdAt`), `sortOrder` (`asc` | `desc`). Returns `{ client, enrollments, counts: { total, active, paused, discontinued }, pagination }`. Each enrollment includes computed `isCurrentlyOperational`, `effectiveState` (`OPERATIONAL` | `SCHEDULED` | `EXPIRED` | `PAUSED` | `DISCONTINUED` | `BLOCKED_DEPENDENCY`), and `effectiveNote`. `CLIENT` receives a redacted DTO (`id`, `clientId`, `serviceId`, `status`, `isActive`, `effectiveState`, `isCurrentlyOperational`, `effectiveNote`, `startDate`, `endDate`, `createdAt`, `updatedAt`, `service`, `recurrence: { frequency, isActive }`) omitting `notes`, `checklistTemplateId`, `checklistTemplate`, and recurrence day offsets.
  - `POST /api/v1/clients/:clientId/services` — `[ADMIN]` + CSRF Body: `{ serviceId (uuid), checklistTemplateId? (uuid | null), startDate (YYYY-MM-DD), endDate? (YYYY-MM-DD | null), notes? (max 2000 | null), recurrence?: { frequency: 'MONTHLY'|'QUARTERLY'|'ANNUAL', generationDayOfMonth: 1..28, internalDueDayOffset: 1..60, statutoryDueDayOffset: 1..90, isActive?: boolean } | null }`. Enforces non-`INACTIVE` client, active service, `endDate >= startDate`, `internalDueDayOffset <= statutoryDueDayOffset`, auto-default checklist when `checklistTemplateId` is omitted, eligible service/generic template or explicit `null` when provided, and `UNIQUE(clientId, serviceId)`. Records `CLIENT_SERVICE_CREATED`.
  - `GET /api/v1/client-services` — `[ADMIN | STAFF (assigned non-inactive clients only)]` Same pagination/filter params plus optional `clientId`, `serviceId`, and `sortBy = clientName`. `CLIENT` rejected `403`.
  - `GET /api/v1/services/:serviceId/enrollments` — `[ADMIN | STAFF (active service & assigned non-inactive clients only)]` Service-wise enrollment listing returning `{ service, enrollments, counts, pagination }` (`404 SERVICE_NOT_FOUND` for `ADMIN`; `403 FORBIDDEN` for `STAFF` on inactive or missing service).
  - `GET /api/v1/client-services/:id` — `[ADMIN | Assigned STAFF | Linked CLIENT]` Fetch single enrollment (`404 ENROLLMENT_NOT_FOUND` for `ADMIN`; `403 FORBIDDEN` for non-`ADMIN` when missing or unauthorized via `assertClientAccess`; redacted DTO for `CLIENT`).
  - `PATCH /api/v1/client-services/:id` — `[ADMIN]` + CSRF Update at least one of `{ checklistTemplateId, startDate, endDate, notes, recurrence }`. Rejects `DISCONTINUED` edits (`409 ENROLLMENT_DISCONTINUED`), blocks enabling recurrence while `PAUSED` (`409 ENROLLMENT_NOT_ACTIVE`), preserves `lastGeneratedPeriodKey` and `lastRunAt`, and emits `CLIENT_SERVICE_UPDATED` or `RECURRENCE_RULE_UPDATED`.
  - `PATCH /api/v1/client-services/:id/status` — `[ADMIN]` + CSRF Body: `{ status: 'ACTIVE'|'PAUSED'|'DISCONTINUED', startDate?, endDate?, checklistTemplateId?, resumeRecurrence?: boolean (default true), reason? (max 500 | null) }`. Synchronizes `isActive = (status === 'ACTIVE')` and `recurrenceRule.isActive`, supports explicit `DISCONTINUED -> ACTIVE` reactivation on the same row after revalidating client/service/checklist/dates, and emits `CLIENT_SERVICE_STATUS_CHANGED`.
  - **Batch 2 Error Codes**: `DUPLICATE_CLIENT_SERVICE` (`409`), `CONCURRENT_ENROLLMENT_CONFLICT` (`409` on `P2034` / concurrent target drift), `CLIENT_INACTIVE` (`409`), `SERVICE_INACTIVE` (`409`), `CHECKLIST_INACTIVE` (`409`), `ENROLLMENT_DISCONTINUED` (`409`), `ENROLLMENT_NOT_ACTIVE` (`409`), `INVALID_CHECKLIST_FOR_SERVICE` (`400`), `INVALID_DATE_RANGE` (`400`), `ENROLLMENT_NOT_FOUND` (`404`), `SERVICE_NOT_FOUND` (`404`). Note: Recurrence configuration is stored as scheduling metadata only; automatic `node-cron` filing generation belongs to Phase 5.

### 2.6 Filings & State Machine (`/api/v1/filings`, `/api/v1/clients/:clientId/filings`) *(Implemented — Phase 3B Batch 3; Acknowledgements & Cron Planned Phase 5)*
- **`GET /api/v1/filings`** — `[ADMIN | Assigned STAFF | Linked CLIENT]` Role-scoped directory with summary counts (`counts`, `countsScope`) and pagination (`filings`, `pagination`).
  - Query params: `page` (`1..1000`, default `1`), `limit` (`1..100`, default `15`), `search` (max `120`), `status` (`ALL` or any of the 11 `FilingStatus` values, default `ALL`), `priority` (`ALL | LOW | MEDIUM | HIGH | URGENT`), `clientId` (UUID), `serviceId` (UUID), `clientServiceId` (UUID), `assignedStaffId` (UUID), `reviewerAdminId` (UUID), `financialYear` (max `20`), `dueBucket` (`ALL | OVERDUE | DUE_7_DAYS`, excluding `FILED`/`COMPLETED`/`CANCELLED`), `sortBy` (`statutoryDueDate` default | `internalDueDate` | `createdAt` | `updatedAt` | `status` | `priority`), `sortOrder` (`asc` default | `desc`).
  - **Client Privacy Guard (`CLIENT`)**: Rejects `priority`, `clientServiceId`, `assignedStaffId`, `reviewerAdminId` query filters and `sortBy = internalDueDate | priority` with `403 FORBIDDEN`; restricts `search` strictly to `filingPeriodKey`, `periodLabel`, `financialYear`, `service.code`, and `service.name`; returns strictly redacted client-safe DTOs (`id`, `clientId`, `serviceId`, `filingPeriodKey`, `periodLabel`, `financialYear`, `status`, `statutoryDueDate`, `filedAt`, `completedAt`, `createdAt`, `updatedAt`, minimal `client` `{ id, clientCode, legalName }`, minimal `service` `{ id, code, name, category }`), omitting `clientServiceId`, `checklistTemplate*`, `assignedStaff*`, `reviewerAdmin*`, `previousActiveStatus`, `priority`, `internalDueDate`, `cancelledAt`, `notes`, `createdBy*`, `availableTransitions`, `readinessScore`, and `delayRisk`. (`readinessScore` and `delayRisk` are omitted for all roles in Batch 3.)
- **`GET /api/v1/clients/:clientId/filings`** — `[ADMIN | Assigned STAFF | Linked CLIENT]` Same query schema and role-scoped response format plus top-level `client` summary (`status` omitted for `CLIENT`). Uses `assertClientAccess` (`STAFF` & `CLIENT` denied on `INACTIVE` clients; conflicting `query.clientId !== params.clientId` returns `400 CONFLICTING_CLIENT_FILTER`).
- **`POST /api/v1/filings`** — `[ADMIN | Assigned STAFF]` + CSRF Creates a manual filing in `CREATED` status (`201 Created`).
  - Body (`.strict()`): `{ clientServiceId (uuid), filingPeriodKey (2..40 `[A-Za-z0-9_-]`), internalDueDate (YYYY-MM-DD), statutoryDueDate (YYYY-MM-DD), priority? ('LOW'|'MEDIUM'|'HIGH'|'URGENT', default 'MEDIUM'), assignedStaffId? (uuid|null), reviewerAdminId? (uuid|null), notes? (max 4000|null) }`. Rejects unknown fields including direct `status`.
  - **Canonical Period & Validation Rules**: Enforces `internalDueDate <= statutoryDueDate`; matches canonical format against enrollment effective frequency (`recurrenceRule.frequency || service.defaultFrequency`): `MONTHLY` → `YYYY-MM`, `QUARTERLY` → `FYyyyy-yy-QN` (Q1 Apr–Jun, Q2 Jul–Sep, Q3 Oct–Dec, Q4 Jan–Mar with consecutive 2-digit FY end), `ANNUAL` → `FYyyyy-yy`, `ONE_TIME` → `ONE_TIME`; derives deterministic `periodLabel` and `financialYear`; validates period falls within enrollment `[startDate, endDate]`; requires enrollment effective state `OPERATIONAL` (`computeEffectiveEligibility`); inherits `checklistTemplateId` directly from `ClientService` (preserving `null` without auto-fallback); blocks exact duplicate `(clientServiceId, filingPeriodKey)` (`409 DUPLICATE_FILING_PERIOD`) and calendar overlaps against non-`CANCELLED` rows (`409 OVERLAPPING_FILING_PERIOD`).
  - **Role Creation Constraints**: `STAFF` must have an active `ClientAssignment` on a non-inactive client, auto-assigns `assignedStaffId` to own `StaffProfile.id`, and returns `403` if `assignedStaffId` or `reviewerAdminId` is supplied. `ADMIN` can assign only an `ACTIVE` `STAFF` holding an active `ClientAssignment` on the client and only an `ACTIVE` `ADMIN` as `reviewerAdminId`. Persists `Filing`, initial `FilingStatusHistory` (`fromStatus: null`, `toStatus: 'CREATED'`), and `FILING_CREATED` audit log inside a `Serializable` transaction (`FOR UPDATE` hierarchy `Client -> Service -> ChecklistTemplate -> ClientService -> sorted Users -> sorted StaffProfiles -> Filing`, verifying `checklistTemplateId` concurrency drift).
- **`GET /api/v1/filings/:id`** — `[ADMIN | Assigned STAFF | Linked CLIENT]` Returns single filing detail with chronological `statusHistory` (`asc` by `createdAt, id`) and backend-computed `availableTransitions` (`ADMIN`/`STAFF` only; omitted for `CLIENT`, and `[]` for non-responsible `STAFF` or `COMPLETED`). Non-`ADMIN` callers receive `403 FORBIDDEN` on missing or unauthorized IDs (`ADMIN` receives `404 FILING_NOT_FOUND`). `CLIENT` `statusHistory` exposes only `{ id, fromStatus, toStatus, createdAt }` (redacting `reason`, `metadata`, `changedBy`).
- **`GET /api/v1/filings/:id/history`** — `[ADMIN | Assigned STAFF | Linked CLIENT]` Returns `{ filingId, status, history }` ordered chronologically with role-appropriate redaction.
- **`PATCH /api/v1/filings/:id`** — `[ADMIN | Responsible Assigned STAFF]` + CSRF Updates metadata (`priority`, `internalDueDate`, `statutoryDueDate`, `assignedStaffId`, `reviewerAdminId`, `notes`) with mandatory `expectedUpdatedAt` ISO timestamp (`409 STALE_FILING_CONFLICT` on mismatch). Direct status updates are rejected (`status` disallowed by `.strict()`).
  - **Metadata Permission Matrix**:
    - `COMPLETED` / `CANCELLED`: Read-only for all roles (`409 FILING_TERMINAL` / `409 FILING_CANCELLED`).
    - `FILED`: `ADMIN` can edit `notes` only (`409 FILING_POST_FILED_LOCKED` on deadlines, priority, assignee, or reviewer); `STAFF` blocked (`403 FILING_LOCKED_FOR_STAFF_EDIT`).
    - `UNDER_CA_REVIEW` / `READY_TO_FILE`: `ADMIN` may edit all pre-filed fields (`assignedStaffId = null` blocked `409 ASSIGNED_STAFF_REQUIRED` in `IN_PREPARATION`/`UNDER_CA_REVIEW`/`READY_TO_FILE` or `ON_HOLD` from those states); `STAFF` blocked (`403 FILING_LOCKED_FOR_STAFF_EDIT`).
    - `ON_HOLD`: `ADMIN` may edit pre-filed fields (preserving held-state staff invariant); responsible `STAFF` may edit **`notes` only** (`403 FILING_FIELD_LOCKED_FOR_STATE` on `priority`/`internalDueDate`).
    - `CREATED`, `AWAITING_DOCUMENTS`, `READY_FOR_PREPARATION`, `IN_PREPARATION`, `CORRECTION_REQUIRED`: `ADMIN` may edit all metadata fields; responsible `STAFF` (`filing.assignedStaffId === actorStaffProfile.id` + active client assignment) may edit `priority`, `internalDueDate`, and `notes` (`403` on `statutoryDueDate`, `assignedStaffId`, `reviewerAdminId`, or non-responsible staff).
  - Persists monotonic `updatedAt` and emits `FILING_STAFF_ASSIGNED` and/or `FILING_UPDATED` audit logs atomically.
- **`POST /api/v1/filings/:id/transition`** — `[ADMIN | Responsible Assigned STAFF]` + CSRF Executes validated lifecycle state transitions using the authoritative backend transition matrix (`filings.transitions.js`).
  - Body (`.strict()`): `{ expectedCurrentStatus, expectedUpdatedAt, toStatus, reason? (max 1000|null), confirmDocumentReadiness?, confirmPreparationComplete?, confirmExternalSubmission?, confirmFilingWorkComplete?, filedAt? (YYYY-MM-DD) }`.
  - Rejects stale status (`409 STALE_STATUS_CONFLICT`), stale timestamp (`409 STALE_FILING_CONFLICT`), invalid/terminal transitions (`409 INVALID_STATUS_TRANSITION`, `FILING_TERMINAL`, `SAME_STATUS_TRANSITION`, `INVALID_HOLD_RESUME_STATE`), missing required reasons (`400 TRANSITION_REASON_REQUIRED`), missing or inapplicable explicit confirmation flags (`400 CONFIRMATION_REQUIRED` / `400 INVALID_TRANSITION_CONFIRMATION`), future external filing dates (`400 FUTURE_FILING_DATE`), inactive/missing staff invariants (`409 ASSIGNED_STAFF_REQUIRED`), or ineligible reopen (`409 ENROLLMENT_NOT_OPERATIONAL` / period conflict). On `ADMIN` `CANCELLED -> CREATED` reopening (`REOPEN_FILING`), automatically clears ineligible retained `assignedStaffId`/`reviewerAdminId` values (`null`) while preserving eligible retained assignees, recording `clearedAssignedStaffId`, `staffClearReason`, `clearedReviewerAdminId`, and `reviewerClearReason` in `FilingStatusHistory` and `AuditLog`. Inserts immutable `FilingStatusHistory` and `FILING_STATUS_CHANGED` `AuditLog` inside a `Serializable` transaction (mapping `P2034` & MySQL `1213`/`1205` lock conflicts via `isTransientMysqlLockError`).
- **Batch 3 Error Codes**: `DUPLICATE_FILING_PERIOD` (`409`), `OVERLAPPING_FILING_PERIOD` (`409`), `CONCURRENT_FILING_CONFLICT` (`409`), `STALE_FILING_CONFLICT` (`409`), `STALE_STATUS_CONFLICT` (`409`), `ENROLLMENT_NOT_OPERATIONAL` (`409`), `INVALID_FILING_PERIOD` (`400`), `PERIOD_OUTSIDE_ENROLLMENT` (`400`/`409`), `INVALID_DATE_RANGE` (`400`), `INVALID_STATUS_TRANSITION` (`409`), `SAME_STATUS_TRANSITION` (`409`), `FILING_TERMINAL` (`409`), `FILING_CANCELLED` (`409`), `INVALID_HOLD_RESUME_STATE` (`409`), `ASSIGNED_STAFF_REQUIRED` (`409`), `INVALID_STAFF_ASSIGNMENT` (`409`), `STAFF_ACCOUNT_NOT_ACTIVE` (`409`), `INVALID_REVIEWER_ADMIN` (`409`), `MISSING_EXTERNAL_FILING_DATE` (`409`), `FILING_POST_FILED_LOCKED` (`409`), `FILING_LOCKED_FOR_STAFF_EDIT` (`403`), `FILING_FIELD_LOCKED_FOR_STATE` (`403`), `TRANSITION_REASON_REQUIRED` (`400`), `CONFIRMATION_REQUIRED` (`400`), `INVALID_TRANSITION_CONFIRMATION` (`400`), `FUTURE_FILING_DATE` (`400`), `CONFLICTING_CLIENT_FILTER` (`400`), `FILING_NOT_FOUND` (`404`).
- *(Planned — Phase 5)* `POST /api/v1/filings/:id/acknowledgements` — `[ADMIN | Assigned STAFF]` Record external filing submission evidence (multipart receipt PDF + ARN/SRN/portal/filedAt).
- *(Planned — Phase 5)* `POST /api/v1/filings/recurring/run` — `[ADMIN]` Manually trigger idempotent recurring filing generator.

### 2.7 Document Requests, Uploads & Verification (`/api/v1/document-requests`, `/api/v1/documents`) *(Planned — Phase 4)*
- `GET /api/v1/document-requests` — `[Role-scoped]` List document requests (`CLIENT` sees actionable requests for their entity).
- `POST /api/v1/document-requests` — `[ADMIN | Assigned STAFF]` Create request from template or custom items.
- `GET /api/v1/document-requests/:id` — `[Role-scoped]` Request detail with item statuses, versions, and latest review feedback.
- `POST /api/v1/document-requests/:id/items` — `[ADMIN | Assigned STAFF]` Add additional item to an open request.
- `POST /api/v1/request-items/:itemId/upload` — `[Linked CLIENT | ADMIN | Assigned STAFF]` Multipart upload (`file`) fulfilling or resubmitting an item; performs SHA-256 check and version increment.
- `POST /api/v1/request-items/:itemId/review` — `[ADMIN | Assigned STAFF]` Submit `UNDER_REVIEW`, `ACCEPTED`, or `CORRECTION_REQUIRED` (requires `remarks`/`rejectionReason`).
- `GET /api/v1/documents` — `[Role-scoped]` Search client document vault.
- `POST /api/v1/documents` — `[ADMIN | Assigned STAFF | Linked CLIENT]` Direct vault upload (scoped to authorized client/filing).
- `GET /api/v1/documents/:id` — `[Role-scoped]` Document metadata + version history.
- `GET /api/v1/documents/:id/download` — `[Role-scoped]` Stream latest (or `?versionId=`) file securely with `Content-Disposition: attachment`.

### 2.8 Tasks (`/api/v1/tasks`, `/api/v1/filings/:filingId/tasks`, `/api/v1/clients/:clientId/tasks`) *(Implemented — Phase 3B Batch 4; 8 Endpoints, Strictly Internal — `CLIENT` Denied `403`)*
- **`GET /api/v1/tasks`** — `[ADMIN | Assigned STAFF]` Role-scoped internal task directory (`CLIENT` denied `403`).
  - Query params (`.strict()`): `page` (`1..1000`, default `1`), `limit` (`1..100`, default `15`), `search` (max `120`), `status` (`ALL | TODO | IN_PROGRESS | BLOCKED | DONE | CANCELLED`, default `ALL`), `priority` (`ALL | LOW | MEDIUM | HIGH | URGENT`), `clientId` (UUID), `filingId` (UUID), `assignedToId` (UUID), `scope` (`ALL | MY_TASKS | UNASSIGNED`, default `ALL`), `taskType` (`ALL | FILING_LINKED | STANDALONE`, default `ALL`), `dueBucket` (`ALL | OVERDUE | DUE_7_DAYS | NO_DUE_DATE`, default `ALL` — evaluated strictly against UTC midnight `getTodayUtcMidnight()`), `sortBy` (`dueDate` | `priority` | `status` | `createdAt` | `updatedAt`, default `dueDate`), `sortOrder` (`asc` | `desc`, default `asc`).
  - Returns `{ tasks, counts: { total, open, todo, inProgress, blocked, done, cancelled, overdue, completionPercentage }, countsScope: 'AUTHORIZED_DIRECTORY_SCOPE', pagination }`, where `completionPercentage = Math.round(done / (total - cancelled) * 100)` (`0` when non-cancelled count is `0`).
- **`GET /api/v1/filings/:filingId/tasks`** — `[ADMIN | Assigned STAFF]` Filing-scoped task list and progress metrics (`countsScope: 'FILING_SCOPE'`, plus parent `filing` & `client` summaries). `conflicting clientId` or `filingId` filters return `400`. `CLIENT` denied `403`.
- **`GET /api/v1/clients/:clientId/tasks`** — `[ADMIN | Assigned STAFF]` Client-scoped task list across both standalone and filing-linked tasks (`countsScope: 'CLIENT_SCOPE'`, plus `client` summary). `INACTIVE` clients are denied to `STAFF` (`403`). `CLIENT` denied `403`.
- **`POST /api/v1/tasks`** — `[ADMIN | Assigned STAFF]` + CSRF Creates a `TODO` task (`201 Created`).
  - Body (`.strict()`): `{ clientId? (uuid|null), filingId? (uuid|null), title (2..200), description? (max 4000|null), priority? ('LOW'|'MEDIUM'|'HIGH'|'URGENT', default 'MEDIUM'), assignedToId? (uuid|null), dueDate? (YYYY-MM-DD|null) }`.
  - Validates that `filingId` and `clientId` (if both supplied) match (`400 FILING_CLIENT_MISMATCH`), derives `clientId` from parent filing when `filingId` is set (`taskType` = `FILING_LINKED` vs. `CLIENT_STANDALONE`), blocks creation on `INACTIVE` clients (`403` for `STAFF`, `409` for `ADMIN`) and `COMPLETED`/`CANCELLED` parent filings (`409`), restricts `STAFF` to self-assigned creation on active assigned clients while parent filing is not in `UNDER_CA_REVIEW`/`READY_TO_FILE`/`FILED`/`COMPLETED`/`CANCELLED` (`403`), and validates `ADMIN`-selected `ACTIVE` client-assigned staff (`409 INVALID_STAFF_ASSIGNMENT` / `STAFF_ACCOUNT_NOT_ACTIVE`). Records `TASK_CREATED` (and `TASK_ASSIGNED` when assigned) in `AuditLog`.
- **`GET /api/v1/tasks/:id`** — `[ADMIN | Assigned STAFF]` Returns full internal task details with backend-computed `availableTransitions` (`CLIENT` denied `403`; nonexistent or unauthorized IDs return consistent `403 FORBIDDEN` to `STAFF`, `404 TASK_NOT_FOUND` to `ADMIN`).
- **`PATCH /api/v1/tasks/:id`** — `[ADMIN | Responsible Assigned STAFF]` + CSRF Updates permitted metadata (`title`, `description`, `priority`, `dueDate`, and `ADMIN`-only `assignedToId`) with mandatory `expectedUpdatedAt` ISO concurrency token (`409 STALE_TASK_CONFLICT`). `clientId`, `filingId`, and direct `status` updates are rejected (`400`). Locked in `DONE`/`CANCELLED` (`409 TASK_TERMINAL` / `TASK_CANCELLED`) and under `INACTIVE` clients or closed/review-locked parent filings. Emits `TASK_UPDATED` / `TASK_ASSIGNED`.
- **`POST /api/v1/tasks/:id/transition`** — `[ADMIN | Responsible Assigned STAFF]` + CSRF Executes state transitions via `tasks.transitions.js`.
  - Body (`.strict()`): `{ expectedCurrentStatus ('TODO'|'IN_PROGRESS'|'BLOCKED'|'DONE'|'CANCELLED'), expectedUpdatedAt, toStatus, reason? (max 1000|null) }`.
  - Enforces `TODO` / `IN_PROGRESS` / `BLOCKED` / `DONE` (terminal) / `CANCELLED` rules (`reason` required on `BLOCKED`, unblocking from `BLOCKED`, `CANCELLED`, `REOPEN_TASK`, and closed-parent cleanup), restricts `STAFF` cancellation to creator (`createdById === actor.id`) **and** current assignee (`assignedToId === staffProfile.id`), restricts `CANCELLED -> TODO` reopening and closed-parent (`INACTIVE` client / `COMPLETED` or `CANCELLED` filing) leftover open-task cleanup to `ADMIN` only, automatically clears an inactive or unassigned retained assignee on `REOPEN_TASK` (`clearedIneligibleAssigneeId` recorded in `TASK_STATUS_CHANGED`), and enforces `expectedCurrentStatus` / `expectedUpdatedAt` inside `Serializable` transactions (`FOR SHARE` parent locks → `FOR UPDATE` task lock, mapping `P2034` & MySQL `1213`/`1205` to `409 CONCURRENT_TASK_CONFLICT`).
  - Task completion does **not** trigger automatic parent filing status changes.
- **`GET /api/v1/tasks/:id/history`** — `[ADMIN | Assigned STAFF]` Returns sanitized chronological task `AuditLog` entries (`TASK_CREATED`, `TASK_UPDATED`, `TASK_ASSIGNED`, `TASK_STATUS_CHANGED`). `CLIENT` denied `403`.
- **Batch 4 Error Codes**: `FILING_CLIENT_MISMATCH` (`400`), `INVALID_STAFF_ASSIGNMENT` (`409`), `STAFF_ACCOUNT_NOT_ACTIVE` (`409`), `STAFF_NOT_FOUND` (`404`), `TASK_NOT_FOUND` (`404`), `TASK_TERMINAL` (`409`), `TASK_CANCELLED` (`409`), `SAME_STATUS_TRANSITION` (`409`), `INVALID_TASK_TRANSITION` (`409`), `TRANSITION_REASON_REQUIRED` (`400`), `STALE_TASK_CONFLICT` (`409`), `STALE_STATUS_CONFLICT` (`409`), `CONCURRENT_TASK_CONFLICT` (`409`), `PARENT_FILING_COMPLETED` (`409`), `PARENT_FILING_CANCELLED` (`409`), `CLIENT_INACTIVE` (`403`/`409`), `FILING_LOCKED_FOR_STAFF_EDIT` (`403`), `CONFLICTING_CLIENT_FILTER` (`400`), `CONFLICTING_FILING_FILTER` (`400`).

### 2.9 Calendar, Comments & Notifications *(Planned — Phase 5)*
- `GET /api/v1/calendar/events` — `[Role-scoped]` Unified FullCalendar events (`statutory_due`, `internal_due`, `task_due`) for `?start=&end=`.
- `GET /api/v1/filings/:filingId/comments` — `[Role-scoped]` List comments (`CLIENT` receives `CLIENT_VISIBLE` only).
- `POST /api/v1/filings/:filingId/comments` — `[Role-scoped]` Post comment (`CLIENT` forced to `CLIENT_VISIBLE`; Staff/Admin may choose `INTERNAL_ONLY` or `CLIENT_VISIBLE`).
- `GET /api/v1/notifications` — `[Authenticated]` Paginated user notifications + unread count.
- `PATCH /api/v1/notifications/:id/read` — `[Recipient]` Mark notification read.
- `POST /api/v1/notifications/read-all` — `[Authenticated]` Mark all unread notifications read.

### 2.10 Intelligence, Dashboards, Reports & Audit *(Planned — Phase 6)*
- `GET /api/v1/dashboard/summary` — `[Role-specific]` Real-time KPIs, action queues, and charts data for `ADMIN`, `STAFF`, or `CLIENT`.
- `GET /api/v1/analytics/bottlenecks` — `[ADMIN]` Stage dwell times, rejection hotspots, overdue breakdown.
- `GET /api/v1/reports/filings/export` — `[ADMIN | STAFF (scoped)]` Download CSV or JSON filing compliance report.
- `GET /api/v1/audit-logs` — `[ADMIN]` Filterable immutable audit trail (actor, action, entityType, clientId, date range).
