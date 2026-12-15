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
- `GET /api/v1/users` — `[ADMIN]` Paginated user list from MySQL (`search`, `role`, `status`).
- `POST /api/v1/users` — `[ADMIN]` Provision `STAFF` (with `StaffProfile`) or `CLIENT` user in `PENDING_ACTIVATION` status and issue activation token.
- `GET /api/v1/users/:id` — `[ADMIN]` Detailed account view (profile, active session count, pending activation info).
- `PATCH /api/v1/users/:id` — `[ADMIN]` Update permitted account details (blocks `role` changes and protected `ADMIN` edits).
- `PATCH /api/v1/users/:id/status` — `[ADMIN]` Enable/disable eligible accounts (revokes all active sessions when disabling; blocks self-modification and `ADMIN` modification).
- `POST /api/v1/users/:id/resend-activation` — `[ADMIN]` Revoke prior unused activation tokens and issue a fresh activation invitation.
- `GET /api/v1/dev/outbox`, `DELETE /api/v1/dev/outbox` — `[ADMIN, Development Only when EMAIL_PROVIDER=none]` Inspect/clear in-memory development links.

### 2.3 Staff Management (`/api/v1/staff`)
- `GET /api/v1/staff` — `[ADMIN]` List staff with active filing/task workload counts.
- `POST /api/v1/staff` — `[ADMIN]` Create staff user (`PENDING_ACTIVATION`) + `StaffProfile` + activation token.
- `GET /api/v1/staff/:id` — `[ADMIN | Self]` Get staff profile, assignments, and workload metrics.
- `PATCH /api/v1/staff/:id` — `[ADMIN]` Update staff profile, capacity, availability, or account status.
- `POST /api/v1/staff/:id/reissue-activation` — `[ADMIN]` Reissue activation token for unactivated staff.
- `GET /api/v1/staff/suggestions` — `[ADMIN]` Rank eligible staff for a client/filing based on workload & assignment familiarity.

### 2.4 Client Management (`/api/v1/clients`)
- `GET /api/v1/clients` — `[ADMIN: all | STAFF: assigned | CLIENT: own]` Search, filter by status/entityType.
- `POST /api/v1/clients` — `[ADMIN]` Create client profile.
- `GET /api/v1/clients/:id` — `[ADMIN | Assigned STAFF | Linked CLIENT]` 360-degree client summary (profile, active services, assignments, filing counts, open document requests).
- `PATCH /api/v1/clients/:id` — `[ADMIN]` Update client details/status.
- `GET /api/v1/clients/:id/assignments` — `[ADMIN | Assigned STAFF]` List assigned staff.
- `PUT /api/v1/clients/:id/assignments` — `[ADMIN]` Assign/update/deactivate staff assignments for client.
- `GET /api/v1/clients/:id/users` — `[ADMIN | Assigned STAFF]` List linked portal users.
- `POST /api/v1/clients/:id/users` — `[ADMIN]` Create/link `CLIENT` portal user (`PENDING_ACTIVATION` + activation token).
- `PATCH /api/v1/clients/:id/users/:clientUserId` — `[ADMIN]` Activate/deactivate/update primary contact flag.

### 2.5 Services & Checklist Templates (`/api/v1/services`, `/api/v1/checklists`)
- `GET /api/v1/services` — `[ADMIN | STAFF]` List firm service catalog.
- `POST /api/v1/services` — `[ADMIN]` Create service.
- `PATCH /api/v1/services/:id` — `[ADMIN]` Update service.
- `GET /api/v1/checklists` — `[ADMIN | STAFF]` List checklist templates and items.
- `POST /api/v1/checklists` — `[ADMIN]` Create checklist template with ordered items.
- `PATCH /api/v1/checklists/:id` — `[ADMIN]` Update checklist template & items.
- `GET /api/v1/clients/:clientId/services` — `[ADMIN | Assigned STAFF | Linked CLIENT]` List enrolled services & recurrence rules.
- `POST /api/v1/clients/:clientId/services` — `[ADMIN]` Enroll client in a service (with optional `RecurrenceRule`).
- `PATCH /api/v1/client-services/:id` — `[ADMIN]` Update enrollment or recurrence rule.

### 2.6 Filings & Acknowledgements (`/api/v1/filings`)
- `GET /api/v1/filings` — `[Role-scoped]` Filter by status, client, service, assignee, delayRisk, period, date range.
- `POST /api/v1/filings` — `[ADMIN | Assigned STAFF]` Create ad-hoc or period filing (auto-attaches checklist request if specified).
- `GET /api/v1/filings/:id` — `[Role-scoped]` Full filing detail: status history, readiness breakdown, document requests, tasks, acknowledgements, comments (filtered by visibility for `CLIENT`).
- `PATCH /api/v1/filings/:id` — `[ADMIN | Assigned STAFF]` Update metadata (priority, assignee, internal/statutory due dates).
- `POST /api/v1/filings/:id/transition` — `[Role-scoped per transition rule]` Execute validated state transition (`toStatus`, `reason`, optional evidence).
- `POST /api/v1/filings/:id/acknowledgements` — `[ADMIN | Assigned STAFF]` Record external filing submission evidence (multipart optional receipt PDF + ARN/SRN/portal/filedAt).
- `POST /api/v1/filings/recurring/run` — `[ADMIN]` Manually trigger idempotent recurring filing generator.

### 2.7 Document Requests, Uploads & Verification (`/api/v1/document-requests`, `/api/v1/documents`)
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

### 2.8 Tasks (`/api/v1/tasks`)
- `GET /api/v1/tasks` — `[ADMIN | STAFF (assigned/client-scoped)]` Filter by status, priority, assignee, filingId, clientId, overdue.
- `POST /api/v1/tasks` — `[ADMIN | Assigned STAFF]` Create task.
- `PATCH /api/v1/tasks/:id` — `[ADMIN | Assigned STAFF]` Update status, priority, assignee, dueDate.
- `DELETE /api/v1/tasks/:id` — `[ADMIN | Creator STAFF]` Cancel/remove non-completed task.

### 2.9 Calendar, Comments & Notifications
- `GET /api/v1/calendar/events` — `[Role-scoped]` Unified FullCalendar events (`statutory_due`, `internal_due`, `task_due`) for `?start=&end=`.
- `GET /api/v1/filings/:filingId/comments` — `[Role-scoped]` List comments (`CLIENT` receives `CLIENT_VISIBLE` only).
- `POST /api/v1/filings/:filingId/comments` — `[Role-scoped]` Post comment (`CLIENT` forced to `CLIENT_VISIBLE`; Staff/Admin may choose `INTERNAL_ONLY` or `CLIENT_VISIBLE`).
- `GET /api/v1/notifications` — `[Authenticated]` Paginated user notifications + unread count.
- `PATCH /api/v1/notifications/:id/read` — `[Recipient]` Mark notification read.
- `POST /api/v1/notifications/read-all` — `[Authenticated]` Mark all unread notifications read.

### 2.10 Intelligence, Dashboards, Reports & Audit
- `GET /api/v1/dashboard/summary` — `[Role-specific]` Real-time KPIs, action queues, and charts data for `ADMIN`, `STAFF`, or `CLIENT`.
- `GET /api/v1/analytics/bottlenecks` — `[ADMIN]` Stage dwell times, rejection hotspots, overdue breakdown.
- `GET /api/v1/reports/filings/export` — `[ADMIN | STAFF (scoped)]` Download CSV or JSON filing compliance report.
- `GET /api/v1/audit-logs` — `[ADMIN]` Filterable immutable audit trail (actor, action, entityType, clientId, date range).
