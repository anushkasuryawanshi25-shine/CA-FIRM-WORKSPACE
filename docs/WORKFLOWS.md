# Business Workflows & Role Permissions (`docs/WORKFLOWS.md`)

## 1. Role Permission Matrix
Legend: **Full** = all firm records | **Assigned** = only assigned clients/tasks/filings | **Own** = only linked client records | **None** = forbidden (`403`)

| Capability | ADMIN (CA) | STAFF | CLIENT |
|---|---|---|---|
| One-time Admin Init | CLI only | None | None |
| Create/Manage Staff & Roles | Full | None | None |
| View Staff Workload | Full | Self summary only | None |
| Create/Edit Clients | Full | None (View Assigned) | View Own Profile |
| Manage Client Assignments | Full | None | None |
| Manage Services & Checklist Templates | Full | Read-only | None |
| Enroll Client in Service + Recurrence | Full | Read-only (Assigned active clients / active services) | View Own (Redacted DTO) |
| Create/Update Filings | Full | Assigned | View Own |
| Transition Filing: `Under CA Review` → `Ready to File` | Full | None (CA Approval Gate) | None |
| Transition Filing: `Filed` → `Completed` | Full (Evidence required) | Only if `canCompleteFilings` policy or Admin-only (Default: Admin-only CA sign-off; Staff can mark `Filed` with evidence) | None |
| Cancel / Reopen Filing | Full | None | None |
| Create/Manage Document Requests | Full | Assigned | View Own |
| Upload Documents (Portal) | Full (Staff/Admin on behalf) | Assigned (Offline on behalf) | Own |
| Review Document Items (`Accept` / `Reject`) | Full | Assigned | None |
| Manage Tasks | Full | Assigned | None |
| View Compliance Calendar | Full | Assigned | Own Deadlines |
| Comments (`CLIENT_VISIBLE`) | Full | Assigned | Own |
| Internal Notes (`INTERNAL_ONLY`) | Full | Assigned | None |
| Operational Intelligence & Exports | Full | Assigned scope summary | None |
| View Audit Logs | Full | None | None |

> **Governance Decision**: Moving a filing out of `Under CA Review` to `Ready to File` and closing a filing as `Completed` are CA/Admin approval checkpoints by default. Staff may prepare filings, submit them for CA review, and record external filing submission (`Ready to File` → `Filed` with acknowledgement details), while `ADMIN` performs final `Completed` verification (or both `ADMIN` and `STAFF` can mark `Filed` once evidence is attached). Every rule is enforced on the backend.

---

## 2. Filing Lifecycle State Machine *(Planned — Phase 3B / Evidence Gate in Phase 5)*

### 2.1 Primary Happy Path
`CREATED` → `AWAITING_DOCUMENTS` → `READY_FOR_PREPARATION` → `IN_PREPARATION` → `UNDER_CA_REVIEW` → `READY_TO_FILE` → `FILED` → `COMPLETED`

### 2.2 Controlled Exception States
- `ON_HOLD`: Paused due to client non-response, regulatory deferral, or pending clarification.
- `CORRECTION_REQUIRED`: Returned from `UNDER_CA_REVIEW` (or `READY_TO_FILE` / `FILED` if revised return needed) back into preparation.
- `CANCELLED`: Terminal (unless explicitly reopened by `ADMIN` to `CREATED` with reason) when a filing is not applicable for that period.

### 2.3 Allowed Transitions Table (Enforced in `filings.service.js`)
| From Status | Allowed To Status | Permitted Roles | Mandatory Preconditions |
|---|---|---|---|
| `CREATED` | `AWAITING_DOCUMENTS` | `ADMIN`, `STAFF` | None (auto-transitions when document request is issued) |
| `CREATED` | `READY_FOR_PREPARATION` | `ADMIN`, `STAFF` | Allowed when service requires no client documents |
| `CREATED` | `ON_HOLD`, `CANCELLED` | `ADMIN` (Hold: `ADMIN`/`STAFF`) | Non-empty `reason` required |
| `AWAITING_DOCUMENTS` | `READY_FOR_PREPARATION` | `ADMIN`, `STAFF` | All **mandatory** checklist items in active request(s) are `ACCEPTED` (or `ADMIN` explicit override with logged reason) |
| `AWAITING_DOCUMENTS` | `ON_HOLD`, `CANCELLED` | `ADMIN` (Hold: `ADMIN`/`STAFF`) | Non-empty `reason` required |
| `READY_FOR_PREPARATION` | `IN_PREPARATION` | `ADMIN`, `STAFF` | Filing has an assigned preparer (`assignedStaffId`) |
| `READY_FOR_PREPARATION` | `AWAITING_DOCUMENTS` | `ADMIN`, `STAFF` | Reason required (e.g., additional document needed) |
| `IN_PREPARATION` | `UNDER_CA_REVIEW` | `ADMIN`, `STAFF` | Zero blocking open `BLOCKED` tasks on the filing |
| `IN_PREPARATION` | `AWAITING_DOCUMENTS`, `ON_HOLD` | `ADMIN`, `STAFF` | Reason required |
| `UNDER_CA_REVIEW` | `READY_TO_FILE` | `ADMIN` only | CA approval note optional |
| `UNDER_CA_REVIEW` | `CORRECTION_REQUIRED` | `ADMIN` only | Non-empty review rejection `reason` required |
| `CORRECTION_REQUIRED` | `IN_PREPARATION` | `ADMIN`, `STAFF` | Staff acknowledges correction |
| `CORRECTION_REQUIRED` | `AWAITING_DOCUMENTS` | `ADMIN`, `STAFF` | Reason required |
| `READY_TO_FILE` | `FILED` | `ADMIN`, `STAFF` | Must record at least one `FilingAcknowledgement` (ARN/SRN/Acknowledgement No. + `filedAt`) OR provide evidence payload in transition |
| `READY_TO_FILE` | `CORRECTION_REQUIRED`, `ON_HOLD` | `ADMIN` | Reason required |
| `FILED` | `COMPLETED` | `ADMIN` only | At least one verified `FilingAcknowledgement` with acknowledgement reference number AND attached receipt document (`documentId` / file) unless service config marks receipt file optional |
| `FILED` | `CORRECTION_REQUIRED` | `ADMIN` only | Reason required (e.g., revised filing needed) |
| `ON_HOLD` | Previous non-hold active state (`AWAITING_DOCUMENTS`, `READY_FOR_PREPARATION`, `IN_PREPARATION`) | `ADMIN`, `STAFF` | Reason required |
| `ON_HOLD` | `CANCELLED` | `ADMIN` only | Reason required |
| `CANCELLED` | `CREATED` | `ADMIN` only | Explicit reopen reason required |

Every transition executes inside `prisma.$transaction`:
1. Validates transition legality, role permission, and domain preconditions.
2. Updates `Filing.status` (and timestamps like `filedAt`, `completedAt`).
3. Inserts immutable `FilingStatusHistory` row (`fromStatus`, `toStatus`, `changedById`, `reason`, `metadata`).
4. Inserts `AuditLog` entry and creates `Notification` records for relevant assignees/clients.

---

## 3. Document Request & Verification Workflow *(Planned — Phase 4)*

### 3.1 Item-Level State Machine
`REQUESTED` → `SUBMITTED` → `UNDER_REVIEW` → `ACCEPTED` or `CORRECTION_REQUIRED`
`CORRECTION_REQUIRED` → `RESUBMITTED` → `UNDER_REVIEW` → `ACCEPTED` or `CORRECTION_REQUIRED`

### 3.2 Operational Rules
1. **Checklist Instantiation**: Creating a `DocumentRequest` for a `Filing` (or `Client`) copies items from a `ChecklistTemplate` (or custom list), setting `isMandatory`, `title`, `description`, and initial status `REQUESTED`.
2. **Client Portal Upload**:
   - `CLIENT` uploads a file to a `REQUESTED` or `CORRECTION_REQUIRED` item.
   - Server validates file type/size, computes SHA-256 hash, checks duplicate hashes for the client (returning duplicate warning metadata if matched, and preventing exact re-upload to the same item if identical hash already active), stores file privately with UUID key, creates `Document` + `DocumentVersion` (`versionNumber = prev + 1`, `source = 'CLIENT_PORTAL'`), and transitions item to `SUBMITTED` (if first upload) or `RESUBMITTED` (if previously `CORRECTION_REQUIRED`).
3. **Offline Staff Upload (On Behalf of Client)**:
   - Authorized `STAFF` or `ADMIN` may upload a document received via WhatsApp/email/physical copy on behalf of the client.
   - Recorded with `source = 'STAFF_OFFLINE_UPLOAD'` and `uploadedById = staffUser.id`, preserving complete provenance.
4. **Item Review**:
   - `STAFF` (assigned) or `ADMIN` marks an item `UNDER_REVIEW` (optional explicit step or direct review from `SUBMITTED`/`RESUBMITTED`) and submits a `DocumentReview` decision:
     - `ACCEPTED`: Item status becomes `ACCEPTED`. If all mandatory items across the filing's active requests are `ACCEPTED` and filing is in `AWAITING_DOCUMENTS`, the system notifies the assigned staff (and optionally auto-advances or highlights readiness for `READY_FOR_PREPARATION`).
     - `CORRECTION_REQUIRED`: Requires non-empty `rejectionReason`. Item status becomes `CORRECTION_REQUIRED`. Client receives an actionable notification with the exact rejection reason.
5. **Version Preservation**: Older `DocumentVersion` rows are never overwritten or deleted on resubmission; `Document.currentVersionId` points to the latest version while full history remains downloadable by authorized users.

---

## 4. Onboarding & Account Activation Workflow
1. **Initial Setup**: Operator runs `npm --prefix server run init-admin` (executes `server/src/scripts/initAdmin.js`) with interactive masked prompts or runtime `ADMIN_INIT_NAME`, `ADMIN_INIT_EMAIL`, `ADMIN_INIT_PASSWORD`. Inside a `Serializable` transaction, the script verifies zero `ADMIN` users exist, enforces password policy and bcrypt's 72-byte UTF-8 ceiling, hashes with `bcryptjs`, creates the active `ADMIN` user, and records an `INITIAL_ADMIN_CREATED` audit event.
2. **Authentication & Token Lifecycle (Phase 2A)**: Login issues a short-lived `HttpOnly` JWT access cookie (`15m`) + `HttpOnly` rotating refresh token cookie (`7d`, SHA-256 hash stored in `auth_refresh_tokens`) tied to an `AuthSession`. Refresh rotation atomically invalidates the prior token and revokes the entire session on reuse detection. Changing password revokes all active user sessions.
3. **Staff & Client User Provisioning (Phase 2B)**: `ADMIN` creates a Staff account (`User` + `StaffProfile`, `role = STAFF`) or Client portal user (`User`, `role = CLIENT` — without creating placeholder Client entities) in `PENDING_ACTIVATION` status. System generates a cryptographically random 32-byte token, stores its SHA-256 hash in `AccountToken` (`type = 'ACTIVATION'`, configurable 48h expiry), revokes any prior unused activation tokens on resend, and delivers via configured SMTP or the development-only outbox (`emailSent: false`).
4. **Account Activation (Phase 2B)**: User opens `/activate?token=...`, frontend validates token via `GET /api/v1/auth/activate/validate`, submits password + confirmation, server atomically claims the token (`usedAt`), enforces password policy & 72-byte ceiling, sets `User.status = 'ACTIVE'`, records `ACCOUNT_ACTIVATED` audit event, and redirects to `/login`.
5. **Password Recovery (Phase 2B)**: User submits email on `/forgot-password` (`POST /api/v1/auth/forgot-password`), receiving a generic `200` response regardless of account existence. Only `ACTIVE` accounts receive a single-use `PASSWORD_RESET` token (`30m` expiry) delivered via SMTP or the Admin-only development outbox (never returned in public API responses). On `/reset-password?token=...`, consuming the token updates `passwordHash`, revokes all active `AuthSession` & `AuthRefreshToken` rows, and logs `PASSWORD_RESET_COMPLETED`. Disabled accounts (`SUSPENDED`/`INACTIVE`) cannot use recovery.

---

## 4B. Client Management, Portal Linking & Staff Assignment Workflow (Phase 3A)
1. **Client Onboarding & Lifecycle (`ONBOARDING` → `ACTIVE` → `INACTIVE`)**: `ADMIN` creates individual or business `Client` profiles (`POST /api/v1/clients`), validates PAN/GSTIN/TAN/CIN/PIN code formats without forcing GSTIN on non-GST entities or fake email/phone uniqueness, and manages status transitions via `PATCH /api/v1/clients/:id/status`. `INACTIVE` archives clients non-destructively while blocking operational `STAFF` and `CLIENT` access.
2. **Client Portal Mapping (`ClientUser`)**: Only existing eligible `CLIENT`-role accounts (`ACTIVE` or `PENDING_ACTIVATION`) may be linked (`POST /api/v1/clients/:id/users`). Duplicate active links are rejected (`409`). Setting `isPrimaryContact` updates sibling links atomically inside `prisma.$transaction`. Unlinking (`DELETE /api/v1/clients/:id/users/:clientUserId`) or setting `isActive: false` revokes portal visibility immediately on the next request (`assertClientAccess`). Client DTOs strip `internalSummary`, `assignments`, `createdBy`, and `auditLogs`.
3. **Staff Assignments & Access Enforcement (`ClientAssignment`)**: Only `ACTIVE` `STAFF` accounts can be assigned (`PRIMARY`, `SECONDARY`, or `REVIEWER`). Duplicate active `(clientId, staffProfileId)` links are rejected (`409`); reassignment atomically closes the old assignment (`isActive = false`, `unassignedAt`) and creates/reactivates the target assignment inside `prisma.$transaction`. Removing an assignment or suspending a staff account immediately denies `STAFF` access to `/api/v1/clients/:id` (`403`) on subsequent backend requests.

---

## 4C. Client-Service Enrollment Lifecycle & Effective Eligibility (Phase 3B Batch 2)
1. **Enrollment Eligibility & Checklist Selection**: `ADMIN` enrolls non-`INACTIVE` clients into active `Service` catalog entries (`POST /api/v1/clients/:clientId/services`). When `checklistTemplateId` is omitted, the service's active default `ChecklistTemplate` is automatically suggested and persisted; active service-linked or generic alternatives (or `null` for unattached) are allowed, while unrelated or inactive templates are rejected. Subsequent service default changes or template deactivations never erase or silently overwrite historical enrollments.
2. **Lifecycle Transitions (`ACTIVE` ↔ `PAUSED` → `DISCONTINUED` → `ACTIVE`)**:
   - `PAUSED` suspends the engagement (`isActive = false`, `recurrenceRule.isActive = false`) while keeping configuration and history intact.
   - `DISCONTINUED` retires the mandate non-destructively (recording `endDate` if unset, disabling recurrence, and blocking direct `PATCH /client-services/:id` edits).
   - Explicit reactivation (`DISCONTINUED → ACTIVE`) reuses the canonical `(clientId, serviceId)` record (no duplicate rows), clearing stale past discontinuation dates unless supplied, and revalidating client, service, checklist template, dates, and recurrence settings.
3. **Operational Effective-Date Semantics**: `computeEffectiveEligibility` computes `isCurrentlyOperational` and `effectiveState` (`OPERATIONAL`, `SCHEDULED` for future `startDate`, `EXPIRED` for passed `endDate`, `PAUSED`, `DISCONTINUED`, or `BLOCKED_DEPENDENCY` when client/service is inactive), ensuring scheduled or expired `ACTIVE` rows are never represented as currently operational.
4. **Concurrency & Audit Integrity**: All mutations lock rows in strict top-down hierarchy (`clients` → `services` → `checklist_templates` → `client_services` via `FOR UPDATE`) inside `Serializable` transactions, handling `P2002` (`DUPLICATE_CLIENT_SERVICE`) and `P2034` (`CONCURRENT_ENROLLMENT_CONFLICT`) cleanly while preserving `lastGeneratedPeriodKey` and `lastRunAt` and recording transactional `AuditLog` events (`CLIENT_SERVICE_CREATED`, `CLIENT_SERVICE_UPDATED`, `RECURRENCE_RULE_UPDATED`, `CLIENT_SERVICE_STATUS_CHANGED`).
5. **Access Control & Portal Separation**: `STAFF` can view enrollments only for actively assigned non-inactive clients (`GET /api/v1/clients/:clientId/services`, `GET /api/v1/client-services`, `GET /api/v1/services/:serviceId/enrollments` for active services, and `GET /api/v1/client-services/:id`), with all mutations returning `403`. `CLIENT` access is limited to `GET /api/v1/clients/:clientId/services` and `GET /api/v1/client-services/:id` for linked active/onboarding entities using a redacted DTO without `notes`, `checklistTemplate`, or trigger offsets.

---

## 5. Recurring Filing Generation Workflow *(Execution Planned — Phase 5)*
1. `ClientService` stores the client's service enrollment (`status = ACTIVE`, effective dates, selected `checklistTemplateId`) alongside an optional `RecurrenceRule` (`MONTHLY`, `QUARTERLY`, `ANNUAL`, `generationDayOfMonth`, `internalDueDayOffset`, `statutoryDueDayOffset` — treating offsets as firm scheduling settings rather than verified portal tax deadlines).
2. *(Phase 5)* `node-cron` runs daily (and `ADMIN` can trigger manually via `POST /api/v1/filings/recurring/run`).
3. For each operationally eligible `ClientService` with `RecurrenceRule.isActive = true`:
   - Determine current/upcoming `filingPeriodKey` (e.g., `2026-12` for Monthly, `2026-Q3` for Quarterly, `FY2025-26` for Annual).
   - Check/insert inside `prisma.$transaction` using unique constraint `(clientServiceId, filingPeriodKey)`.
   - If a filing for that `(clientServiceId, filingPeriodKey)` already exists, skip safely (idempotent — zero duplicates).
   - If created, auto-create initial `DocumentRequest` copying a snapshot of items from `ClientService.checklistTemplateId` (falling back to the service's active default `ChecklistTemplate` if present), assign default `Staff` from `ClientAssignment` (Primary), set `internalDueDate` and `statutoryDueDate`, log `FilingStatusHistory`, and emit notifications.

---

## 6. Operational Intelligence Rules (Deterministic & Transparent)
1. **Filing Readiness Score (`0–100`)**:
   - Mandatory checklist acceptance rate: `60%` weight (`acceptedMandatory / totalMandatory * 60`; if 0 mandatory items, full `60`).
   - Optional checklist completion / no pending rejections: `15%` weight (deducts if any items are `CORRECTION_REQUIRED`).
   - Task completion rate on filing: `15%` weight (`doneTasks / totalTasks * 15`; if 0 tasks, `15`).
   - Workflow stage progression bonus: `10%` weight based on current `FilingStatus` (`IN_PREPARATION`+, `UNDER_CA_REVIEW`+, etc.).
2. **Delay Risk Level**:
   - Evaluates active (non-`COMPLETED`, non-`CANCELLED`) filings against `min(internalDueDate, statutoryDueDate)` (`daysRemaining`):
   - `CRITICAL`: Past due (`daysRemaining < 0`), or `daysRemaining <= 2` and status earlier than `READY_TO_FILE`, or readiness `< 50` with `daysRemaining <= 5`.
   - `HIGH`: `daysRemaining <= 5` and readiness `< 75`, or `BLOCKED` tasks / `CORRECTION_REQUIRED` items within 7 days of deadline.
   - `MEDIUM`: `daysRemaining <= 10` and readiness `< 85`.
   - `LOW`: Otherwise on track.
3. **Staff Assignment Assistance**:
   - Ranks active `STAFF` by a composite score: active weighted workload (open filings + open tasks vs. `maxActiveFilings` capacity), existing primary/secondary `ClientAssignment` familiarity, and zero overdue critical items.
