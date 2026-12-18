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
| Create/Update Filings | Full (any eligible enrollment; full metadata pre-`FILED`, `notes` only in `FILED`, locked in `COMPLETED`/`CANCELLED`) | Assigned active client (`POST /filings` auto-assigns self); Responsible assigned filings (`PATCH` `priority`, `internalDueDate`, `notes` in prep states; `notes` only in `ON_HOLD`; locked in `UNDER_CA_REVIEW`/`READY_TO_FILE`/`FILED`/`COMPLETED`/`CANCELLED`) | View Own Linked Non-Inactive Clients (Redacted DTO; no mutations) |
| Transition Filing: Preparation & Review Submit (`CREATED` ↔ `AWAITING_DOCUMENTS` → `READY_FOR_PREPARATION` → `IN_PREPARATION` → `UNDER_CA_REVIEW`, `CORRECTION_REQUIRED` → `IN_PREPARATION` / `AWAITING_DOCUMENTS`, Prep-Stage `ON_HOLD` & Resume) | Full | Responsible assigned filings on active clients (`STAFF` cannot resume `ON_HOLD` from `UNDER_CA_REVIEW` or `READY_TO_FILE`) | None |
| Transition Filing: CA Approval, Correction Request, External Filing & Completion (`UNDER_CA_REVIEW` → `READY_TO_FILE` / `CORRECTION_REQUIRED`, `READY_TO_FILE` → `FILED` / `CORRECTION_REQUIRED`, `FILED` → `COMPLETED`) | Full (Admin-only CA & filing sign-off; explicit `filedAt` manual confirmation on `READY_TO_FILE -> FILED`) | None (Admin-only CA approval & external submission checkpoints) | None |
| Cancel / Reopen Filing | Full (`CANCELLED` from non-filed active/hold states; `CANCELLED -> CREATED` reopen when operational) | None | None |
| Create/Manage Document Requests | Full (monitor, `FILING_SYNC_RECOVERY` / General reassign, exceptional cancel; routine create/edit/complete denied `403`) | Assigned (author General/self-assigned Filing requests, mutate items, explicit completion/waiver, cancel) | View Own (redacted DTO) |
| Upload Documents (Portal / Item Fulfillment) | None (`403` — governance separation) | Responsible Assigned `STAFF` (`STAFF_OFFLINE_UPLOAD` on behalf) | Own (`CLIENT_PORTAL` on `REQUESTED` / `CORRECTION_REQUIRED` items) |
| Upload Standalone Vault Docs & Versions | Read-only Vault & Download (`POST` denied `403`) | Assigned `STAFF` (`POST /documents`, `POST /documents/:id/versions`) | Read & Download Own Redacted Vault Docs (`POST` denied `403`) |
| Review Document Items (`Accept` / `Reject`) | None (`403` — separated governance) | Responsible Assigned `STAFF` (`UNDER_REVIEW`, `ACCEPTED`, `CORRECTION_REQUIRED`) | None |
| Manage Tasks | Full (firm-wide CRUD, assignment, lifecycle, reopen, closed-parent cleanup) | Assigned active clients (`MY_TASKS` / accessible clients; self-assigned create; edit/transition own assigned tasks while filing editable; cancel only when creator & assignee; no reopen) | None (`403` across all routes) |
| View Compliance Calendar | Full | Assigned | Own Deadlines |
| Comments (`CLIENT_VISIBLE`) | Full | Assigned | Own |
| Internal Notes (`INTERNAL_ONLY`) | Full | Assigned | None |
| Operational Intelligence & Exports | Full | Assigned scope summary | None |
| View Audit Logs | Full | None | None |

> **Governance Decision (Batch 3 Implemented)**: Moving a filing through `UNDER_CA_REVIEW` approval/correction, recording manual external submission (`READY_TO_FILE -> FILED`), closing a filing as `COMPLETED`, putting `UNDER_CA_REVIEW`/`READY_TO_FILE` filings on hold or resuming them, and cancelling/reopening filings are strictly **`ADMIN`-only** checkpoints in Batch 3. Responsible `STAFF` execute preparation workflow transitions (`CREATED`, `AWAITING_DOCUMENTS`, `READY_FOR_PREPARATION`, `IN_PREPARATION`, `CORRECTION_REQUIRED`, and prep-stage `ON_HOLD`/resume) and submit for CA review. Note: `FILED` does not transition back to `CORRECTION_REQUIRED` in Batch 3 (`FILED -> COMPLETED` only); document-request item acceptance gates and `FilingAcknowledgement` attachment gates are deferred to Phases 4–5 and replaced in Batch 3 with explicit transition confirmation booleans (`confirmDocumentReadiness`, `confirmPreparationComplete`, `confirmExternalSubmission`, `confirmFilingWorkComplete`). Every rule is enforced inside `filings.transitions.js` and `filings.service.js`.

---

## 2. Filing Lifecycle State Machine *(Implemented — Phase 3B Batch 3; Document & Evidence Gates Planned Phases 4–5)*

### 2.1 Primary Happy Path
`CREATED` → `AWAITING_DOCUMENTS` → `READY_FOR_PREPARATION` → `IN_PREPARATION` → `UNDER_CA_REVIEW` → `READY_TO_FILE` → `FILED` → `COMPLETED`

### 2.2 Controlled Exception States
- `ON_HOLD`: Paused while preserving the exact non-hold state in `previousActiveStatus`. Can only resume to that exact `previousActiveStatus` (or transition to `CANCELLED` by `ADMIN`), clearing `previousActiveStatus` upon resume/cancel.
- `CORRECTION_REQUIRED`: Returned by `ADMIN` from `UNDER_CA_REVIEW` or `READY_TO_FILE` with mandatory review reason; can move back to `IN_PREPARATION` (when an active assigned staff holds an active assignment) or `AWAITING_DOCUMENTS`.
- `CANCELLED`: Soft terminal state (`cancelledAt = NOW()`). Retains its `(clientServiceId, filingPeriodKey)` unique row so duplicate creation for the same key is blocked, while allowing other non-overlapping keys; `ADMIN` may reopen `CANCELLED → CREATED` (clearing `cancelledAt`) when client/service/enrollment remain `OPERATIONAL` and the period still falls within enrollment dates without colliding with active filings. Any retained `assignedStaffId` or `reviewerAdminId` that has since become inactive or unassigned is automatically cleared to `null` during reopening (`clearedAssignedStaffId`/`staffClearReason` and `clearedReviewerAdminId`/`reviewerClearReason` logged in `FilingStatusHistory` and `AuditLog`), while eligible retained assignees are preserved cleanly.

### 2.3 Authoritative Transition Matrix (Enforced in `filings.transitions.js`)
| From Status | Allowed To Status | `actionType` | Permitted Roles | Reason / Preconditions & Confirmations |
|---|---|---|---|---|
| `CREATED` | `AWAITING_DOCUMENTS` | `REQUEST_DOCUMENTS_PHASE` | `ADMIN`, Responsible `STAFF` | Reason optional |
| `CREATED` | `READY_FOR_PREPARATION` | `BYPASS_DOCUMENTS_FOR_PREPARATION` | `ADMIN`, Responsible `STAFF` | Meaningful `reason` required (`manualBypassDocumentCollection`) |
| `CREATED` | `ON_HOLD` | `HOLD_FILING` | `ADMIN`, Responsible `STAFF` | Meaningful `reason` required; stores `previousActiveStatus = 'CREATED'` |
| `CREATED` | `CANCELLED` | `CANCEL_FILING` | `ADMIN` only | Meaningful `reason` required; sets `cancelledAt` |
| `AWAITING_DOCUMENTS` | `READY_FOR_PREPARATION` | `CONFIRM_DOCUMENTS_READY` | `ADMIN`, Responsible `STAFF` | Meaningful `reason` + explicit `confirmDocumentReadiness: true` *(Phase 4 will wire document item acceptance)* |
| `AWAITING_DOCUMENTS` | `ON_HOLD` | `HOLD_FILING` | `ADMIN`, Responsible `STAFF` | Meaningful `reason` required; stores `previousActiveStatus` |
| `AWAITING_DOCUMENTS` | `CANCELLED` | `CANCEL_FILING` | `ADMIN` only | Meaningful `reason` required |
| `READY_FOR_PREPARATION` | `IN_PREPARATION` | `START_PREPARATION` | `ADMIN`, Responsible `STAFF` | Reason optional; requires active `assignedStaffId` with active `ClientAssignment` & `ACTIVE` user |
| `READY_FOR_PREPARATION` | `AWAITING_DOCUMENTS` | `RETURN_TO_AWAITING_DOCUMENTS` | `ADMIN`, Responsible `STAFF` | Meaningful `reason` required |
| `READY_FOR_PREPARATION` | `ON_HOLD` | `HOLD_FILING` | `ADMIN`, Responsible `STAFF` | Meaningful `reason` required |
| `READY_FOR_PREPARATION` | `CANCELLED` | `CANCEL_FILING` | `ADMIN` only | Meaningful `reason` required |
| `IN_PREPARATION` | `UNDER_CA_REVIEW` | `SUBMIT_FOR_CA_REVIEW` | `ADMIN`, Responsible `STAFF` | Meaningful `reason` + `confirmPreparationComplete: true` + active assigned staff invariant *(Phase 3B Batch 4 adds `BLOCKED` task check when tasks ship)* |
| `IN_PREPARATION` | `AWAITING_DOCUMENTS` | `RETURN_TO_AWAITING_DOCUMENTS` | `ADMIN`, Responsible `STAFF` | Meaningful `reason` required |
| `IN_PREPARATION` | `ON_HOLD` | `HOLD_FILING` | `ADMIN`, Responsible `STAFF` | Meaningful `reason` required |
| `IN_PREPARATION` | `CANCELLED` | `CANCEL_FILING` | `ADMIN` only | Meaningful `reason` required |
| `UNDER_CA_REVIEW` | `READY_TO_FILE` | `CA_APPROVE` | `ADMIN` only | Reason optional; requires active assigned staff invariant; auto-assigns acting `ADMIN` if `reviewerAdminId` was unset |
| `UNDER_CA_REVIEW` | `CORRECTION_REQUIRED` | `CA_REQUEST_CORRECTION` | `ADMIN` only | Meaningful `reason` required; records `reviewOutcome = 'CORRECTION_REQUIRED'` & acting reviewer |
| `UNDER_CA_REVIEW` | `ON_HOLD` | `HOLD_FILING` | `ADMIN` only | Meaningful `reason` required |
| `UNDER_CA_REVIEW` | `CANCELLED` | `CANCEL_FILING` | `ADMIN` only | Meaningful `reason` required |
| `CORRECTION_REQUIRED` | `IN_PREPARATION` | `RESUME_PREPARATION_FROM_CORRECTION` | `ADMIN`, Responsible `STAFF` | Reason optional; requires active assigned staff invariant |
| `CORRECTION_REQUIRED` | `AWAITING_DOCUMENTS` | `RETURN_TO_AWAITING_DOCUMENTS` | `ADMIN`, Responsible `STAFF` | Meaningful `reason` required |
| `CORRECTION_REQUIRED` | `ON_HOLD` | `HOLD_FILING` | `ADMIN`, Responsible `STAFF` | Meaningful `reason` required |
| `CORRECTION_REQUIRED` | `CANCELLED` | `CANCEL_FILING` | `ADMIN` only | Meaningful `reason` required |
| `READY_TO_FILE` | `FILED` | `RECORD_EXTERNAL_FILING` | `ADMIN` only | Meaningful `reason` + `confirmExternalSubmission: true` + optional non-future `filedAt` (`YYYY-MM-DD`, defaults UTC today; recorded manually by firm — no govt portal check) |
| `READY_TO_FILE` | `CORRECTION_REQUIRED` | `CA_REQUEST_CORRECTION` | `ADMIN` only | Meaningful `reason` required |
| `READY_TO_FILE` | `ON_HOLD` | `HOLD_FILING` | `ADMIN` only | Meaningful `reason` required |
| `READY_TO_FILE` | `CANCELLED` | `CANCEL_FILING` | `ADMIN` only | Meaningful `reason` required |
| `FILED` | `COMPLETED` | `MARK_COMPLETED` | `ADMIN` only | Meaningful `reason` + `confirmFilingWorkComplete: true` + valid non-null `filedAt` (`MISSING_EXTERNAL_FILING_DATE` if absent) *(Phase 5 adds verified `FilingAcknowledgement` attachment gate)* |
| `ON_HOLD` | `previousActiveStatus` (`CREATED`, `AWAITING_DOCUMENTS`, `READY_FOR_PREPARATION`, `IN_PREPARATION`, `CORRECTION_REQUIRED`, `UNDER_CA_REVIEW`, `READY_TO_FILE`) | `RESUME_FROM_HOLD` | `ADMIN`, or Responsible `STAFF` if held from prep states (`CREATED`, `AWAITING_DOCUMENTS`, `READY_FOR_PREPARATION`, `IN_PREPARATION`, `CORRECTION_REQUIRED`); `ADMIN` only for `UNDER_CA_REVIEW` & `READY_TO_FILE` | Meaningful `reason` required; must target exact stored `previousActiveStatus`; clears `previousActiveStatus`; re-checks active staff invariant when resuming to `IN_PREPARATION`, `UNDER_CA_REVIEW`, or `READY_TO_FILE` |
| `ON_HOLD` | `CANCELLED` | `CANCEL_FILING` | `ADMIN` only | Meaningful `reason` required; clears `previousActiveStatus` and sets `cancelledAt` |
| `CANCELLED` | `CREATED` | `REOPEN_FILING` | `ADMIN` only | Meaningful `reason` required; requires `OPERATIONAL` client/service/enrollment, active retained staff/reviewer (if set), valid period bounds, and no period overlap; clears `cancelledAt` |
| `COMPLETED` | *(none — terminal)* | — | — | Any outgoing transition rejected (`409 FILING_TERMINAL`) |

Every transition executes inside a `Serializable` `prisma.$transaction` with `FOR UPDATE` row locking (`Client -> Service -> ChecklistTemplate -> ClientService -> Staff/Users -> Filing`) and optimistic concurrency validation (`expectedCurrentStatus`, `expectedUpdatedAt`):
1. Validates staff responsibility, transition legality, role permission, explicit confirmations, non-future `filedAt`, and runtime invariants.
2. Updates `Filing.status`, monotonic `updatedAt`, and lifecycle timestamps/reviewer attribution.
3. Inserts an immutable `FilingStatusHistory` row (`fromStatus`, `toStatus`, `changedById`, `reason`, structured `metadata`).
4. Inserts a transactional `AuditLog` entry (`FILING_STATUS_CHANGED`). *(Persistent `Notification` emission is planned for Phase 5. Batch 4 task completion does not automatically alter filing status or block filing transitions.)*

---

## 2B. Task Management Lifecycle *(Implemented — Phase 3B Batch 4)*

### 2B.1 Task Types & Scoping
- Supports **`FILING_LINKED`** (`filingId != null`, `clientId` derived strictly from parent filing) and **`CLIENT_STANDALONE`** (`filingId == null`, explicit `clientId`), both immutable in `clientId`/`filingId` after creation.
- **Role Boundaries**: `CLIENT` portal accounts are denied (`403`) across all 8 task routes and never see internal task data in Portal views. `STAFF` access requires an active `ClientAssignment` on non-`INACTIVE` clients; edits/transitions require current responsibility (`assignedToId === actorStaffProfile.id`), and creation defaults to self-assignment while parent filing is not `UNDER_CA_REVIEW`/`READY_TO_FILE`/`FILED`/`COMPLETED`/`CANCELLED`.

### 2B.2 Task State Machine (`tasks.transitions.js`)
- **Primary Flow**: `TODO` ↔ `IN_PROGRESS` → `DONE` (sets `completedAt`, terminal — no outgoing transitions).
- **Blocking & Unblocking**: `TODO` / `IN_PROGRESS` → `BLOCKED` (`reason` required); `BLOCKED` → `IN_PROGRESS` or `TODO` (`reason` required). Ordinary `BLOCKED` → `DONE` is rejected (`409`).
- **Cancellation & Reopening**: `TODO` / `IN_PROGRESS` / `BLOCKED` → `CANCELLED` (`reason` required; `ADMIN` firm-wide, `STAFF` only when both `createdById === actor.id` and current assignee on an active editable parent). `CANCELLED` → `TODO` (`REOPEN_TASK`, `reason` required) is strictly `ADMIN`-only; if a retained assignee is no longer active or assigned to the client, reopening automatically sets `assignedToId = null` and records `clearedIneligibleAssigneeId` in `TASK_STATUS_CHANGED`.
- **Closed / Inactive Parent Guard**: Under `INACTIVE` clients or `CANCELLED` parent filings, normal operations are blocked and only `ADMIN` cleanup cancellation (`CANCELLED` with reason) is permitted on leftover open tasks. Under `COMPLETED` parent filings, only `ADMIN` cleanup completion (`DONE`) or cleanup cancellation (`CANCELLED`) with reason is permitted.
- **Summary Counts, Advisories & Concurrency (Batch 4 + Batch 5)**: Counts (`total`, `open`, `todo`, `inProgress`, `blocked`, `done`, `cancelled`, `overdue` using `dueDate < todayUtcMidnight` on open tasks, `completionPercentage` excluding `CANCELLED`) are derived live from MySQL, displayed across Admin/Staff task directories, `FilingTasksSection`, and `ClientTasksSection` (`ClientDetailsPage.jsx`), and summarized via non-blocking `FilingTaskAdvisory` notices when moving filings to `UNDER_CA_REVIEW` or `COMPLETED` (`FilingDetailsPage.jsx`, `FilingTransitionDialog.jsx`). Mutations follow the firm-wide top-down `Serializable` lock hierarchy (`Client -> Users -> StaffProfiles -> ClientAssignments -> Filing -> Task`), enforce `expectedUpdatedAt`/`expectedCurrentStatus`, and map transient lock conflicts (`P2034`, MySQL `1213`/`1205`) to `409 CONCURRENT_TASK_CONFLICT`. Task completion and filing transitions remain strictly independent (no mandatory blocking gates or cascading task closures).
- **Passwordless Account Lifecycle Hardening (Batch 5)**: User provisioning exposes `hasPassword: Boolean(user.passwordHash)` without leaking `passwordHash`. `ADMIN` cannot force a passwordless `PENDING_ACTIVATION`/`SUSPENDED` account directly to `ACTIVE` (`400 PENDING_ACTIVATION_REQUIRED`), may restore a suspended passwordless account back to `PENDING_ACTIVATION` (**Restore Pending**) to reissue activation links, and cannot downgrade a password-set account back to `PENDING_ACTIVATION` (`400 PASSWORD_ALREADY_SET`).

---

## 3. Document Request, Upload, Verification & Vault Workflow *(Complete — Phases 4A & 4BCD)*

### 3.1 Request & Item States (`DocumentRequest` / `RequestItem`)
- **DocumentRequest Statuses**: `OPEN` → `PARTIALLY_SUBMITTED` → `UNDER_REVIEW` → `COMPLETED` | `CANCELLED`
  - Auto-transitions across `OPEN` / `PARTIALLY_SUBMITTED` / `UNDER_REVIEW` on every upload/review, moves to `COMPLETED` automatically (`AUTO`) when every item reaches `ACCEPTED`, or closes via `EXPLICIT_STAFF` completion (`POST .../complete`) once all mandatory items are `ACCEPTED` and zero reviews remain pending (waiving remaining optional items into `waiverDetails`).
- **Item-Level State Machine**:
  `REQUESTED` → `SUBMITTED` → `UNDER_REVIEW` → `ACCEPTED` or `CORRECTION_REQUIRED`
  `CORRECTION_REQUIRED` → `RESUBMITTED` → `UNDER_REVIEW` → `ACCEPTED` or `CORRECTION_REQUIRED`

### 3.2 Operational Rules
1. **Checklist Instantiation & Snapshot Provenance *(Implemented — Phase 4A)***:
   - Only active client-assigned `STAFF` create `CLIENT_GENERAL` or self-assigned `FILING_SPECIFIC` document requests (`ADMIN` and `CLIENT` denied `403`).
   - Creating a request copies selected items (or accepts custom requirements) into immutable item snapshots (`title`, `description`, `acceptedFormats`, `maxFileSizeMb <= 15`, `isMandatory`, `dueDate`, `sortOrder`, optional `checklistItemId`) with initial status `REQUESTED`. Subsequent edits or deletions on the master `ChecklistTemplate`/`ChecklistItem` do not mutate existing `RequestItem` snapshots.
   - `GET /api/v1/checklists` returns `templates` with `itemsCount`; empty (`0`-item) templates (e.g., an empty generic checklist) are excluded from selectable request loading with an explanatory UI notice, loading/error/empty states stay cleanly separated, and switching filings clears stale snapshot provenance without silent service-default fallback.
   - Creating active duplicate `checklistItemId` requirements across non-cancelled requests on the same filing is blocked (`409 DUPLICATE_FILING_CHECKLIST_ITEMS`).
2. **Responsibility Ownership, Filing Sync & Governance *(Implemented — Phase 4A)***:
   - `FILING_SPECIFIC` non-terminal requests automatically follow parent `Filing.assignedStaffId` transactionally (`syncOpenFilingDocumentRequestsOwnership` during filing reassignment, unassignment, and `ADMIN` `CANCELLED -> CREATED` filing reopening `FILING_REOPEN_AUTO_CLEAR`).
   - `ADMIN` retains firm-wide monitoring, `CLIENT_GENERAL` staff reassignment, controlled `FILING_SYNC_RECOVERY` (**Sync to Filing Assignee** when drifted), and exceptional `OPEN` cancellation (only when client `INACTIVE`, parent filing closed, or zero eligible active staff exist). Non-`ADMIN` missing/unauthorized lookups return uniform `403`; `CLIENT` DTOs strip staff identities, checklist metadata, recovery flags, and audit history.
3. **Active vs. Historical Requirement Counts *(Implemented — Phase 4A)***:
   - Directory and contextual Client/Filing `counts` (`totalRequirements`, `mandatoryRequirements`, `optionalRequirements`, `overdueRequirements`) sum items strictly from non-terminal requests (`OPEN`, `PARTIALLY_SUBMITTED`, `UNDER_REVIEW`), excluding `CANCELLED` and `COMPLETED` requests while preserving `counts.total`, `counts.cancelled`, `counts.completed`, per-request `itemsSummary`, and full audit history.
4. **Client Portal Upload & Staff Offline Upload *(Implemented — Phase 4BCD)***:
   - Linked `CLIENT` (`CLIENT_PORTAL`) or responsible `STAFF` (`STAFF_OFFLINE_UPLOAD`) uploads a file to a `REQUESTED` or `CORRECTION_REQUIRED` item while the parent client is active and any parent filing is not `ON_HOLD`, `COMPLETED`, or `CANCELLED`.
   - Server pre-authorizes actor & target state before streaming to temp storage, validates extension against per-item `acceptedFormats` & executable blacklist, verifies compatible MIME + magic-byte / OOXML bounds (`scanStagedFileHook()` returns `NOT_SCANNED_AV_NOT_CONFIGURED` until Phase 8 AV setup), computes SHA-256 hash & per-client duplicate flag (`isDuplicateHash`), promotes atomically into private UUID storage, creates or increments `DocumentVersion` (`1..N`), transitions item to `SUBMITTED` or `RESUBMITTED`, and cleans up physical files cleanly on DB errors.
5. **Item Review, Immutable Versions, Collection Completion & Advisories *(Implemented — Phase 4BCD)***:
   - Responsible `STAFF` reviews the active version (`UNDER_REVIEW`, `ACCEPTED`, or `CORRECTION_REQUIRED` with `remarks >= 5` chars) under `expectedVersionId` + `expectedItemUpdatedAt` locks while preserving every superseded `DocumentVersion` file for audit & download (`GET /documents/:id/versions/:versionId/download`).
   - Standalone Vault uploads (`POST /documents`, `POST /documents/:id/versions`) store non-request client/filing documents cleanly (`409` blocks bypassing request item workflows via `/versions`), while `computeFilingDocumentAdvisory` surfaces live non-blocking mandatory-item warnings on `FilingDetailsPage` and `FilingTransitionDialog` without blocking filing stage changes.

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
