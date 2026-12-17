# Digital Document and Filing Tracking System for CA Firms

A centralized, secure operations workspace for Chartered Accountancy (CA) firms to manage clients, staff assignments, document collection and verification, filing lifecycles, statutory deadlines, recurring compliance schedules, notifications, analytics, and audit trails.

> **Current Stage**: **Phase 3B Batch 4 — Task Management System Complete** (`Parts 1–4 Complete` — `199/199` combined automated tests/assertions passing: `94/94` backend mocked/unit, `28/28` isolated live MySQL, `47/47` frontend, and `30/30` Postman/Newman Folder `08`; `1,841`-module Vite production build passed; `22/22` project-owner manual desktop verification steps completed). Next checkpoint: **Phase 3B Batch 5 — Integration & Verification** (**Not Started**, awaiting explicit approval).

---

## Documentation
- [Product Specification](PROJECT_SPEC.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [Database Design](docs/DATABASE_DESIGN.md)
- [API Contract](docs/API_CONTRACT.md)
- [Workflows & Permissions](docs/WORKFLOWS.md)
- [UI Design System](docs/UI_DESIGN_SYSTEM.md)
- [Development Status](DEVELOPMENT_STATUS.md)

---

## Technology Stack
- **Frontend**: React `18.3`, Vite `6.x`, JavaScript (ESM), Tailwind CSS `3.4`, selective shadcn/ui primitives (Radix Dialog/Slot), Lucide React, Sonner, React Router `6.x`, TanStack Query `5.x`, Axios, React Hook Form + Zod.
- **Backend**: Node.js (`v26.12.0` Active LTS), Express.js `4.x` (ESM), Prisma ORM `6.19.3`, MySQL `8.0.45`, Helmet, CORS, cookie-parser, Zod, `bcryptjs`, `jsonwebtoken`, `express-rate-limit`, `multer@2.x`, `node-cron`.
- **Testing & API Tooling**: Vitest `2.1.x`, Supertest `7.x`, JSDOM `31.3` (frontend DOM regression tests), Postman collection & environment.

---

## Prerequisites
- **Node.js**: `v24` (Maintenance LTS) or **`v26` (Active LTS — recommended, verified on `v26.12.0`)**
- **npm**: `v10+` (verified on `11.20.0`)
- **MySQL**: MySQL Community Server `8.0.45` running locally on port `3306`
- **Git**: `2.x`

---

## Environment Setup & MySQL Configuration
1. **Create Dedicated Database** (`ca_firm_workspace`):
   ```sql
   CREATE DATABASE IF NOT EXISTS ca_firm_workspace
     CHARACTER SET utf8mb4
     COLLATE utf8mb4_unicode_ci;
   ```
2. **Create Environment Files** (never commit `.env` files to Git):
   ```powershell
   Copy-Item server\.env.example server\.env
   Copy-Item client\.env.example client\.env
   ```
3. **Configure `server/.env` & `client/.env`**:
   - **Required `server/.env` settings**:
     - `NODE_ENV=development` and `PORT=5000`
     - `DATABASE_URL="mysql://YOUR_USER:YOUR_PASSWORD@127.0.0.1:3306/ca_firm_workspace"`
     - `TEST_DATABASE_URL=""` *(optional isolated MySQL test DB URL with placeholders: `"mysql://YOUR_TEST_USER:YOUR_TEST_PASSWORD@127.0.0.1:3306/ca_firm_workspace_test"` — keep strictly separate from `ca_firm_workspace`)*
     - `CORS_ORIGIN="http://localhost:5173"` and `CLIENT_URL="http://localhost:5173"`
     - Generate strong, unique 64-character random secrets for `JWT_SECRET` and `COOKIE_SECRET` (for example with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).
   - **Cookie, Token, Password & Storage defaults in `server/src/config/env.js`**:
     - `JWT_ACCESS_EXPIRES_IN=15m`, `JWT_ISSUER=ca-firm-workspace`, `JWT_AUDIENCE=ca-firm-client`
     - `CSRF_COOKIE_NAME=ca_csrf_token`, `AUTH_COOKIE_NAME=ca_auth_token`, `REFRESH_COOKIE_NAME=ca_refresh_token`
     - `REFRESH_TOKEN_EXPIRES_IN_DAYS=7`, `BCRYPT_WORK_FACTOR=12`
     - `ACTIVATION_TOKEN_EXPIRES_HOURS=48`, `RESET_TOKEN_EXPIRES_MINUTES=30`
     - `STORAGE_DIR="./storage"`, `MAX_UPLOAD_SIZE_MB=15` *(reserved for Phase 4 document uploads)*
     - `ADMIN_INIT_NAME`, `ADMIN_INIT_EMAIL`, `ADMIN_INIT_PASSWORD` *(optional non-TTY bootstrap inputs for `init-admin`; leave blank in files)*
   - **Client `client/.env` settings**:
     - `VITE_API_BASE_URL=http://localhost:5000/api/v1`
     - `VITE_APP_NAME="CA Firm Workspace"`
   - **Email Delivery vs. Development Outbox (`SMTP` Currently Not Configured)**:
     - **SMTP is not configured** in the default environment (`EMAIL_PROVIDER=none`) and `nodemailer` is not installed in `server/package.json`. Activation invitations and password recovery links are instead captured in an in-memory, `ADMIN`-authenticated **Development Outbox** (`GET /api/v1/dev/outbox`, strictly disabled when `NODE_ENV=production`).
     - To enable real SMTP email delivery later, install `nodemailer` in `server/` (`npm --prefix server install nodemailer`) and configure `EMAIL_PROVIDER="smtp"`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `EMAIL_FROM` in `server/.env`.

---

## Installation & Prisma Migration Commands
> **Important**: Run Prisma CLI commands from inside the `server/` directory so Prisma loads `server/.env` automatically. On Windows, stop the running backend server before running `prisma generate` so `query_engine-windows.dll.node` is not locked.

```powershell
# 1. Install dependencies
npm --prefix server install
npm --prefix client install

# 2. Approve required build scripts (if prompted by npm 11 allowScripts policy)
npm --prefix server install-scripts approve @prisma/client @prisma/engines prisma esbuild
npm --prefix client install-scripts approve esbuild

# 3. Validate schema, generate Prisma client, and apply migrations from server/
cd server
npx prisma validate
npx prisma generate
npx prisma migrate deploy
npx prisma migrate status
cd ..
```

---

## Secure First-Admin Initialization
There is **no public registration** for Admin or Staff accounts. Initialize the very first `ADMIN` user once via the CLI script (`server/src/scripts/initAdmin.js`):

```powershell
# Interactive secure prompt (masks password input in terminal):
npm --prefix server run init-admin
```

- Enforces strong password policy (min `10` chars, max `72` UTF-8 bytes to prevent bcrypt silent truncation, uppercase, lowercase, number, and special character).
- Executes inside a `Serializable` transaction, refusing to run if an `ADMIN` already exists, and records an `INITIAL_ADMIN_CREATED` audit event.

### Local CLI Admin Password Recovery (When SMTP Is Disabled)
If an `ADMIN` forgets their password while `EMAIL_PROVIDER=none` (so reset links only go to the Admin-authenticated Development Outbox), recover access locally from a TTY terminal:

```powershell
# Interactive email + masked password entry:
npm --prefix server run recover-admin-password
```

- Validates and hashes the new password using the same `bcryptjs` policy (`10–72` UTF-8 bytes), preserves the existing `ADMIN` account (`id`, `role`, profile, related records), revokes all existing sessions and pending `PASSWORD_RESET` tokens, and records an `ADMIN_PASSWORD_RECOVERED_CLI` audit event without exposing secrets.

---

## Running the Application
```powershell
# Terminal 1 — Start Backend API (http://localhost:5000)
npm --prefix server run dev

# Terminal 2 — Start Frontend Dev Server (http://localhost:5173)
npm --prefix client run dev
```

---

## Implemented Features, Database Models & Role Permissions

### Completed Phases
- **Phase 0**: Environment Inspection & Project Planning (`PROJECT_SPEC.md`, `docs/*`, `DEVELOPMENT_STATUS.md`).
- **Phase 1**: Foundation & Database (Express + React/Vite scaffolding, health/readiness endpoints, 25-model Prisma schema + initial MySQL migration, Tailwind design tokens & UI primitives).
- **Phase 2A**: Authentication & Security (`initAdmin.js` + `recoverAdminPassword.js` CLIs, `bcryptjs` 72-byte safe hashing, short-lived `HttpOnly` JWT access + rotating refresh cookies with reuse detection, double-submit CSRF, IP + IP/email login rate limiting, audit logging, login UI & protected routes).
- **Phase 2B**: User Provisioning, Activation & Recovery (`ADMIN` provisioning of `STAFF`/`CLIENT`, `/activate`, `/forgot-password`, `/reset-password`, single-use hashed tokens, session revocation, Admin-only Development Outbox).
- **Phase 3A**: Client Management, Staff Assignment & Access Control (individual/business client CRUD, PAN/GSTIN/TAN/CIN/PIN validation, `Onboarding Date` `DD MMM YYYY` display & sorting, `ONBOARDING`/`ACTIVE`/`INACTIVE` lifecycle, `ClientUser` portal linking/unlinking, `StaffProfile` directory, `ClientAssignment` creation/reassignment/removal, `assertClientAccess` enforcement & role-scoped DTOs).
- **Phase 3B, Batch 1 (`Services & Checklist Templates`)**: Standardized firm `Service` catalog (`code` normalized uppercase, category/frequency, `requiresReceiptFile` flag, non-destructive activation/deactivation), generic & service-linked `ChecklistTemplate` management with single-active-default enforcement, ordered mandatory/optional `ChecklistItem` rules with whitelisted extension metadata (`pdf,jpg,jpeg,png,xlsx,xls,csv,docx,doc,txt`), `FOR UPDATE` row locking + `Serializable` `P2034` (`409`) concurrency protection, transactional audit logging, and Admin/Staff UI views (with debounced synchronized search/filter state & styled badges).
- **Phase 3B, Batch 2 (`Client-Service Enrollment`)**: Incremental migration (`20261217000000_add_client_service_status_and_checklist`) adding `ClientServiceStatus` (`ACTIVE`, `PAUSED`, `DISCONTINUED`) and nullable `checklistTemplateId`, client-wise & service-wise enrollments (`UNIQUE(clientId, serviceId)`), auto-suggested active default checklist + eligible alternative/generic/unattached selection, optional `RecurrenceRule` scheduling metadata (`MONTHLY`, `QUARTERLY`, `ANNUAL`; `ONE_TIME` without dummy rules; day `1–28` and `internalDueDayOffset <= statutoryDueDayOffset` preserving `lastGeneratedPeriodKey`/`lastRunAt`; automatic filing generation deferred to Phase 5 `node-cron`), effective-date operational eligibility (`OPERATIONAL`, `SCHEDULED`, `EXPIRED`, `BLOCKED_DEPENDENCY`), pause/resume/discontinue/explicit-reactivation reusing canonical records, `Client -> Service -> ChecklistTemplate -> ClientService` `FOR UPDATE` concurrency locking, Admin/Staff/Client UI views with `useInfiniteQuery` selectors, persistent debounced search toolbars + stale-query cancellation (`useCancelStaleQuery`), responsive two-row filter toolbars, transactional audit logging, and redacted `CLIENT` DTOs.
- **Phase 3B, Batch 3 (`Filing Management & State Machine`)** *(Complete & Published in `33ede2b`)*: Incremental migration (`20261217150000_add_filing_checklist_notes_and_strict_enrollment`) adding nullable `Filing.checklistTemplateId` (`ON DELETE SET NULL`), nullable `Filing.notes`, non-nullable `Filing.clientServiceId` (`ON DELETE RESTRICT`), and supporting indexes; manual filing creation bound to `OPERATIONAL` enrollments with canonical `filingPeriodKey` derivation (`YYYY-MM`, `FYyyyy-yy-QN`, `FYyyyy-yy`, `ONE_TIME`), deterministic `periodLabel`/`financialYear`, direct enrollment checklist inheritance (no auto-fallback when null), `internalDueDate <= statutoryDueDate` enforcement, duplicate & cross-frequency overlap prevention; role-scoped directory/client-wise listings with search, multi-filters (`status`, `priority`, `dueBucket`, `financialYear`, client/service/staff/reviewer), sorting, summary counts, and pagination; authoritative backend state machine (`filings.transitions.js`) supporting all 11 `FilingStatus` states, manual external `filedAt <= today UTC` confirmation, exact `previousActiveStatus` hold/resume, and operational reopen; strict state-specific metadata & role permissions; `Serializable` `FOR UPDATE` row locking + optimistic `expectedUpdatedAt`/`expectedCurrentStatus` conflict handling; immutable `FilingStatusHistory` & `AuditLog` persistence; strictly redacted `CLIENT` DTOs/history (`403` on confidential filters/sorts); and Admin/Staff/Client filing UI workspaces & Client Details integration.
- **Phase 3B, Batch 4 (`Task Management`)** *(Complete — Implementation, Automated/Live MySQL/Newman Testing, Manual Desktop Verification & Documentation Complete)*: Reuses the existing `Task` schema model (`tasks`, `TaskStatus`: `TODO`, `IN_PROGRESS`, `BLOCKED`, `DONE`, `CANCELLED`; `PriorityLevel`: `LOW`, `MEDIUM`, `HIGH`, `URGENT`) with **zero new database migrations**; supports both `FILING_LINKED` and `CLIENT_STANDALONE` tasks (deriving `clientId` from parent filing and rejecting mismatches); strict top-down `Serializable` lock hierarchy (`Client`/`StaffProfile`/`User`/`ClientAssignment`/`Filing` via `FOR SHARE` → `Task` via `FOR UPDATE`) with `P2034` and MySQL deadlock/lock-wait (`1213`/`1205`) handling (`409 CONCURRENT_TASK_CONFLICT`), `expectedUpdatedAt` / `expectedCurrentStatus` optimistic concurrency guards, transactional audit logs (`TASK_CREATED`, `TASK_UPDATED`, `TASK_ASSIGNED`, `TASK_STATUS_CHANGED`), and sanitized chronological `GET /api/v1/tasks/:id/history`; parent `INACTIVE` client and `COMPLETED`/`CANCELLED` parent filing restrictions (allowing only Admin cleanup transitions on leftover open tasks with explicit `reason`), `UNDER_CA_REVIEW`/`READY_TO_FILE`/`FILED` filing locks for `STAFF`, creator+assignee restriction on Staff cancellation, and Admin-only `CANCELLED -> TODO` reopening (automatically clearing an inactive/unassigned retained assignee with explicit toast, timeline callout, and `clearedIneligibleAssigneeId` audit record); DB-derived summary counts (`total`, `open`, `todo`, `inProgress`, `blocked`, `done`, `cancelled`, `overdue` strictly using UTC midnight `< todayUtcMidnight` on open statuses, and `completionPercentage = Math.round(done / (total - cancelled) * 100)`); full `/admin/tasks`, `/staff/tasks`, detail pages, `FilingTasksSection` (on `FilingDetailsPage.jsx`), and strict `CLIENT` denial (`403` on all 8 task API routes + zero internal task exposure on Client Portal). Task completion does **not** automatically alter parent filing status and does **not** enforce mandatory filing transition gates.
- **Next Development Slice**: **Phase 3B Batch 5 — Integration & Verification** (**Not Started**, awaiting explicit approval), followed by **Phases 4–8**.

### Role-Based Access & Frontend Routes
| Role | Permitted Routes | Backend-Enforced Capabilities |
|---|---|---|
| **`ADMIN`** | `/admin`, `/admin/clients`, `/admin/clients/:id`, `/admin/services`, `/admin/services/:serviceId/enrollments`, `/admin/checklists/:id`, `/admin/filings`, `/admin/filings/:filingId`, `/admin/tasks`, `/admin/tasks/:taskId`, `/admin/staff`, `/admin/users`, `/change-password`, `/system/diagnostics` | Full firm governance: user provisioning/status management, Dev Outbox access (dev only), full Client CRUD & portal user linking/unlinking, Staff profile edits & client assignments, full Service Catalog & Checklist Template/Item CRUD + atomic reordering, Client-Service enrollment & recurrence lifecycle, full Filing creation, metadata assignment/reassignment, CA approval/corrections, manual `filedAt` confirmation, completion, hold/cancel/reopen transitions, full Task CRUD/assignment/reassignment/lifecycle transitions/reopen/cleanup + activity history, and audit logs |
| **`STAFF`** | `/staff`, `/staff/clients`, `/staff/clients/:id`, `/staff/services`, `/staff/services/:serviceId/enrollments`, `/staff/checklists/:id`, `/staff/filings`, `/staff/filings/:filingId`, `/staff/tasks`, `/staff/tasks/:taskId`, `/change-password` | View own staff summary (`GET /api/v1/staff/:id`), view strictly assigned active/onboarding clients & enrollments (`403` on unassigned/inactive), read-only access to active services and eligible active checklists (`403` on `?isActive=false`/`ALL` or mutations), read assigned clients' filings & tasks (`MY_TASKS` default or accessible client tasks), create self-assigned filings & tasks on active assigned clients (blocked while filing is `UNDER_CA_REVIEW` / `READY_TO_FILE` / `FILED` / `COMPLETED` / `CANCELLED`), edit/transition tasks where currently assigned (`cancel` only when both creator and current assignee; `reopen` forbidden `403`), and edit/transition self-assigned filings within prep stages |
| **`CLIENT`** | `/client`, `/client/profile`, `/client/services`, `/client/filings`, `/client/filings/:filingId`, `/change-password` | View explicitly mapped active/onboarding client profiles, own enrolled services, and own filings/timeline via strictly redacted DTOs; zero internal task routes or task data (`403` across all `/tasks` routes and direct navigation denied/redirected cleanly); all mutations and confidential filter/sort params blocked with `403` |

### Database Models (`server/prisma/schema.prisma`)
- **Active in Phases 1–3B Batch 4 (17 models)**: `User`, `AuthSession`, `AuthRefreshToken`, `AccountToken`, `StaffProfile`, `Client`, `ClientUser`, `ClientAssignment`, `Service`, `ChecklistTemplate`, `ChecklistItem`, `ClientService`, `RecurrenceRule`, `Filing`, `FilingStatusHistory`, `Task`, `AuditLog`.
- **Schema-Ready for Phases 4–6 (8 models)**: `FilingAcknowledgement`, `DocumentRequest`, `RequestItem`, `Document`, `DocumentVersion`, `DocumentReview`, `Comment`, `Notification`.

---

## Implemented API Endpoints (Phases 1–3B Batch 3)
| Method | Path | Access | Description |
|---|---|---|---|
| `GET` | `/api/v1/health` | Public | Application liveness status |
| `GET` | `/api/v1/health/ready` (`/db`) | Public | Live MySQL readiness check (`SELECT 1`) |
| `GET` | `/api/v1/auth/csrf-token` | Public | Issues/refreshes `ca_csrf_token` cookie |
| `POST` | `/api/v1/auth/login` | Public + CSRF + Rate Limit | Authenticates `ACTIVE` user, creates `AuthSession` + `AuthRefreshToken`, sets `HttpOnly` cookies |
| `POST` | `/api/v1/auth/refresh` | Cookie + CSRF + Rate Limit | Atomic refresh-token rotation with reuse detection & session revocation |
| `POST` | `/api/v1/auth/logout` | Cookie + CSRF | Revokes current `AuthSession` and clears auth cookies |
| `POST` | `/api/v1/auth/logout-all` | Authenticated + CSRF | Revokes all active sessions for current user |
| `GET` | `/api/v1/auth/me` | Authenticated | Returns current user profile & role |
| `POST` / `PATCH` | `/api/v1/auth/change-password` | Authenticated + CSRF + Rate Limit | Verifies current password, updates hash, revokes all active sessions |
| `GET` | `/api/v1/auth/activate/validate` | Public | Validates activation token format, expiry, consumption, and eligibility |
| `POST` | `/api/v1/auth/activate` | Public + CSRF + Rate Limit | Sets password, consumes token atomically, activates `PENDING_ACTIVATION` user |
| `POST` | `/api/v1/auth/forgot-password` | Public + CSRF + Rate Limit | Issues hashed reset token for active users with generic non-enumerating response |
| `GET` | `/api/v1/auth/reset-password/validate` | Public | Validates password-reset token format, expiry, and consumption |
| `POST` | `/api/v1/auth/reset-password` | Public + CSRF + Rate Limit | Sets new password, consumes reset token atomically, revokes all user sessions |
| `GET` | `/api/v1/users` | `ADMIN` only | Paginated/filtered listing of firm users (`role`, `status`, `search`) |
| `POST` | `/api/v1/users` | `ADMIN` only + CSRF | Provisions `STAFF` (with `StaffProfile`) or `CLIENT` user (`PENDING_ACTIVATION`) + activation token |
| `GET` | `/api/v1/users/:id` | `ADMIN` only | Fetches user account details, activation metadata, and `staffProfile` |
| `PATCH` | `/api/v1/users/:id` | `ADMIN` only + CSRF | Updates permitted non-credential fields (`fullName`, `phone`, `staffProfile` for `STAFF`) |
| `PATCH` | `/api/v1/users/:id/status` | `ADMIN` only + CSRF | Updates non-Admin status (`ACTIVE`/`SUSPENDED`/`INACTIVE`) & revokes sessions on disable |
| `POST` | `/api/v1/users/:id/resend-activation` | `ADMIN` only + CSRF | Revokes prior unused activation tokens and issues a fresh activation link |
| `GET` | `/api/v1/clients` | `ADMIN` / `STAFF` / `CLIENT` | Role-scoped client listing with search, filters, sorting, pagination & genuine status counts |
| `POST` | `/api/v1/clients` | `ADMIN` only + CSRF | Creates individual/business client profile with PAN/GSTIN/TAN/CIN/PIN validation |
| `GET` | `/api/v1/clients/:id` | `ADMIN` / Assigned `STAFF` / Linked `CLIENT` | Role-scoped client details (hides `internalSummary`, `assignments`, `auditLogs` from `CLIENT`) |
| `PATCH` | `/api/v1/clients/:id` | `ADMIN` only + CSRF | Updates permitted client details with unique code/PAN/GSTIN verification |
| `PATCH` | `/api/v1/clients/:id/status` | `ADMIN` only + CSRF | Non-destructive lifecycle transition (`ONBOARDING`, `ACTIVE`, `INACTIVE`) |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/clients/:id/users*` | `ADMIN` (+ `GET` Assigned `STAFF`) | Lists eligible `CLIENT` accounts and links/updates/unlinks portal access atomically |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/v1/clients/:id/assignments*` | `ADMIN` (+ `GET` Assigned `STAFF`) | Assigns, updates, atomically reassigns, or deactivates active `STAFF` client assignments |
| `GET` / `PATCH` | `/api/v1/staff*` | `ADMIN` (`/:id` also `STAFF` self) | Lists staff directory with genuine active assignment counts & updates staff profile metadata |
| `GET` / `POST` / `PATCH` | `/api/v1/services*` | `ADMIN` (`GET` also active `STAFF`) | Manages firm service catalog (uppercase unique codes, filters, non-destructive deactivation) |
| `GET` / `POST` / `PATCH` | `/api/v1/checklists*` | `ADMIN` (`GET` also eligible `STAFF`) | Manages generic/service checklist templates and atomic single-default enforcement per service |
| `POST` / `PATCH` / `DELETE` / `PUT` | `/api/v1/checklists/:id/items*` | `ADMIN` only + CSRF | Adds, edits, removes, and atomically reorders (`PUT .../reorder`) checklist items |
| `GET` / `POST` | `/api/v1/clients/:clientId/services` | `ADMIN` (`GET` also assigned `STAFF` & linked `CLIENT`) | Lists client enrollments (redacted DTO for `CLIENT`) and creates new enrollments |
| `GET` | `/api/v1/services/:serviceId/enrollments` & `/api/v1/client-services` | `ADMIN` / Assigned `STAFF` | Service-wise & cross-client enrollment listing (`CLIENT` blocked `403`) |
| `GET` / `PATCH` | `/api/v1/client-services/:id` & `.../status` | `ADMIN` (`GET` also assigned `STAFF` & linked `CLIENT`) | Views single enrollment; updates checklist/dates/notes/recurrence; manages `ACTIVE`/`PAUSED`/`DISCONTINUED` lifecycle |
| `GET` / `POST` | `/api/v1/filings` & `/api/v1/clients/:clientId/filings` | `ADMIN` / Assigned `STAFF` / Linked `CLIENT` (`POST`: `ADMIN` / Assigned `STAFF`) | Role-scoped directory & client-wise filings with canonical periods, search, filters, sorting & summary counts; redacted DTO for `CLIENT` |
| `GET` / `PATCH` | `/api/v1/filings/:id` | `ADMIN` / Assigned `STAFF` / Linked `CLIENT` (`PATCH`: `ADMIN` / Responsible `STAFF`) | Views filing details (`availableTransitions` for internal roles only); updates permitted metadata with `expectedUpdatedAt` concurrency lock |
| `POST` | `/api/v1/filings/:id/transition` | `ADMIN` / Responsible Assigned `STAFF` | Executes state machine transitions (`expectedCurrentStatus`, `expectedUpdatedAt`, required reasons/confirmations, `filedAt <= today UTC`) + immutable history & audit |
| `GET` | `/api/v1/filings/:id/history` | `ADMIN` / Assigned `STAFF` / Linked `CLIENT` | Chronological `FilingStatusHistory` timeline (reason, metadata & `changedBy` redacted for `CLIENT`) |
| `GET` / `POST` | `/api/v1/tasks`, `/api/v1/filings/:filingId/tasks`, `/api/v1/clients/:clientId/tasks` | `ADMIN` / Assigned `STAFF` (`CLIENT` denied `403`) | Role-scoped directory, filing-scoped & client-scoped task listings (`counts`, `countsScope`, UTC overdue/completion metrics) and creation (`POST /api/v1/tasks` for standalone or filing-linked) |
| `GET` / `PATCH` | `/api/v1/tasks/:id` | `ADMIN` / Assigned `STAFF` (`PATCH`: `ADMIN` or Responsible `STAFF`) | Views internal task details (`availableTransitions` computed by backend); updates permitted metadata with mandatory `expectedUpdatedAt` concurrency lock (`title`, `description`, `priority`, `dueDate`, plus `ADMIN`-only `assignedToId`) |
| `POST` | `/api/v1/tasks/:id/transition` | `ADMIN` / Responsible Assigned `STAFF` | Executes validated task lifecycle transitions (`TODO` ↔ `IN_PROGRESS`, `BLOCKED`, `DONE`, `CANCELLED`; `ADMIN`-only `CANCELLED -> TODO` reopen & closed-parent cleanup) with `expectedCurrentStatus`, `expectedUpdatedAt` & required reasons |
| `GET` | `/api/v1/tasks/:id/history` | `ADMIN` / Assigned `STAFF` (`CLIENT` denied `403`) | Chronological sanitized audit trail (`TASK_CREATED`, `TASK_UPDATED`, `TASK_ASSIGNED`, `TASK_STATUS_CHANGED`) |
| `GET` / `DELETE` | `/api/v1/dev/outbox` | `ADMIN` only (Dev + `EMAIL_PROVIDER=none`) | Reads or clears development-only activation/recovery messages (disabled in production) |
| `GET` | `/api/v1/system/diagnostics` | `ADMIN` only | Protected liveness and DB readiness diagnostics |

---

## Postman Setup & Verification
1. Import `postman/ca-firm-api.postman_collection.json` and `postman/ca-firm-local.postman_environment.json`.
2. Select **CA Firm Workspace - Local** (`baseUrl = http://localhost:5000`) and populate `adminEmail`, `adminPassword`, and `newAdminPassword` locally inside Postman (never commit real credentials).
3. Run folders in order:
   - **01. System & Health**: API liveness and database readiness.
   - **02. Authentication & Security**: `Get CSRF Token` → negative checks → `Login (Admin)` → `Get Current User (/me)` → `Admin System Diagnostics (RBAC)` → `Refresh Token (Rotation)` → `Logout`.
   - **03. Account Provisioning & Recovery**: Admin login → list/create Staff & Client → duplicate/RBAC negative checks → fetch Dev Outbox token → validate/activate account → Staff RBAC check (`/api/v1/users` returns `403`) → forgot/reset password → enable/disable account status.
   - **04. Client Management & Staff Assignment** *(validates Phase 3A — Postman folder numbers represent collection sequence, not roadmap phase numbers)*: Populate `staffEmail`, `staffPassword`, `clientEmail`, `clientPassword`, and `provisionedClientId` → Admin creates GST & non-GST clients, updates/activates client, lists staff, assigns staff, tests duplicate rejection, links portal account → Staff verifies assigned access & `403` on unassigned client → Client verifies safe DTO without `internalSummary` & `403` cross-client → Admin cleans up assignment & mapping.
   - **05. Services & Checklist Templates** *(validates Phase 3B Batch 1)*: Admin creates normalized service, verifies duplicate code rejection (`409`), creates generic and service-default checklist templates, adds mandatory/optional items, verifies unsafe file extension rejection (`400`), reorders items atomically (`PUT`), updates/removes items, verifies Staff read-only access + inactive rejection (`403`), and verifies Client catalog block (`403`).
   - **06. Client-Service Enrollment** *(validates Phase 3B Batch 2 — **20/20 requests & 20/20 assertions passed via Newman CLI `v6.2.3`** against isolated `ca_firm_workspace_test`)*: Admin enrolls client in active service (auto-default checklist + monthly recurrence), verifies duplicate `(clientId, serviceId)` rejection (`409`), lists client-wise & service-wise enrollments, updates checklist/recurrence offsets & rejects invalid offset (`400`), pauses/resumes/discontinues/reactivates same canonical record, verifies Staff assigned read (`200`) & mutation block (`403`), and verifies Client receives redacted DTO & `403` on `/api/v1/client-services` and cross-client routes.
   - **07. Filing Management & State Machine** *(validates Phase 3B Batch 3 — **73/73 requests & 73/73 assertions passed via Newman CLI `v6.2.3`** against ephemeral Express + isolated `ca_firm_workspace_test`)*: Verifies unauthenticated `401` and missing CSRF `403` protection; manual filing creation, duplicate key & cross-frequency overlap rejection (`409`), period format & enrollment window bounds (`400`), deadline ordering & direct-status rejection; Admin & Staff retrieval/filters/counts; optimistic `expectedUpdatedAt` concurrency (`409`); Staff creation & responsibility isolation (`403` on non-responsible staff or Admin-only actions); complete lifecycle progression (`CREATED` → `AWAITING_DOCUMENTS` → `CORRECTION_REQUIRED` → `UNDER_CA_REVIEW` → `READY_TO_FILE` → `FILED` with non-future `filedAt` → `COMPLETED` terminal check); `ON_HOLD` / exact resume (`403` staff block on admin stages); `CANCELLED` / eligible reopen (`409` when enrollment paused); chronological `FilingStatusHistory`; and `CLIENT` DTO/history redaction + forbidden filter blocks (`403`).
   - **08. Task Management** *(validates Phase 3B Batch 4 — **30/30 requests & 30/30 assertions passed via Newman CLI `v6.2.3`** against ephemeral Express + isolated `ca_firm_workspace_test`)*: Verifies unauthenticated `401` and missing CSRF `403` protection; filing-linked & standalone task creation (`201`), `FILING_CLIENT_MISMATCH` (`400`), `INVALID_STAFF_ASSIGNMENT` (`409`), directory / `FILING_SCOPE` / `CLIENT_SCOPE` counts retrieval; direct status `PATCH` rejection (`400`), `STALE_TASK_CONFLICT` (`409`), priority/reassignment update; full lifecycle (`TODO` -> `IN_PROGRESS` -> `BLOCKED` -> `IN_PROGRESS` -> `DONE`), missing-reason `BLOCKED` rejection (`400`), direct `BLOCKED -> DONE` rejection (`409`); Staff self-assigned creation, creator+assignee cancel (`200`), Staff reopen denial (`403`), Admin reopen (`200`), chronological sanitized `/history`, and `CLIENT` `403` privacy isolation across `/tasks` and `/filings/:id/tasks`.

---

## Verification Summary (Manual & Automated)

### Manually Verified & Automated API Acceptance Scenarios (Phases 2A–3B Batch 4)
The following user flows have been verified against the Express + React + MySQL stack:
- Authentication and double-submit CSRF protection (`login`, `me`, `refresh`, `logout`)
- Role-based access control across `ADMIN`, `STAFF`, and `CLIENT`
- Admin user provisioning (`STAFF` / `CLIENT`) and token-based account activation (`/activate`)
- Login rate limiting (`429 LOGIN_THROTTLED` after `8` failed attempts) and recovery after cooldown
- Password recovery (`/forgot-password`, `/reset-password`) via Development Outbox and reset token reuse rejection
- Staff account suspension (`SUSPENDED`) and reactivation (`ACTIVE`)
- User enumeration prevention on login and forgot-password endpoints
- Session revocation across active sessions after password reset
- Client CRUD, search, filtering, onboarding date (`DD MMM YYYY`) display/sorting, and pagination
- Staff assignment, duplicate assignment prevention, and assignment removal
- Client portal account linking (`ClientUser`) and unlinking
- Assignment-based client access restrictions and immediate access revocation
- Phase 3B Batch 1 Services & Checklist Templates: Postman folder `05` scenarios and manual browser verification across Admin/Staff service catalog, search/filter synchronization & clearing, badge display, default checklist switching, and ordered item management
- Phase 3B Batch 2 Client-Service Enrollment: Manual browser functional enrollment workflows (creation, editing, pause/resume/discontinue/reactivation, default & alternative checklists, recurrence settings, role-based access enforcement), continuous search behavior across Admin, Staff, Client Portal (`/client/services`), and enrollment modal selectors (`ITR`, `Rahul Verma`, backspace, clear, filters), plus **Client Portal desktop layout** verification (`Clear Filters` and sorting controls aligned cleanly).
- Phase 3B Batch 3 Filing Management & State Machine: Manual desktop verification across `ADMIN`, `STAFF`, and `CLIENT` roles (filing creation across monthly/quarterly/annual/one-time periods, search/filtering/sorting/counts, client profile integration, metadata edits, hold/resume, cancel/reopen, correction cycles, manual `filedAt` recording & `COMPLETED` read-only transition, staff responsibility isolation, Client Portal redaction, and role route guards), `Defect 01` Assigned Staff dropdown fix, and **all `7/7` final manual desktop UI checks passed** (wrapped action buttons, zero page horizontal scroll, Admin/Staff table `View Details` visibility, Client Portal table spacing, direct confirmation wording, and updated dashboard copy).
- **Phase 3B Batch 4 Task Management (22/22 Manual Desktop Verification Steps Completed by Project Owner)**:
  - **Admin**: Standalone and filing-linked task creation, eligible staff assignment, search/filtering, priority & metadata updates, `To Do` -> `In Progress` -> `Blocked` -> `In Progress` -> `Done` lifecycle, terminal `Done` behavior, automatic filing task progress reaching `100%`, standalone cancellation & reopening, and task activity history (reasons, actors, timestamps).
  - **Staff**: Default `My Tasks` scope, `All Accessible Tasks` scope & search, self-assigned standalone task creation, starting & completing an Admin-assigned task, cancelling a self-created task, absence of reopening permission, and blocked task creation when parent filing is `Under CA Review`.
  - **Client**: No Tasks navigation link, zero internal task details/progress/staff assignments/audit trails on Client Portal filing details, and denied/safely redirected access on direct URL navigation to `/admin/tasks`, `/staff/tasks`, and internal Task Details routes.
- **Automated API Collection Runs (Newman CLI `v6.2.3` against `ca_firm_workspace_test`)**: Folder `06` (**20/20**), Folder `07` (**73/73**), and Folder `08` (**30/30**) requests/assertions passed with zero failures/skips and full temporary fixture cleanup (`0` rows remaining). Executed via Newman CLI rather than Postman Desktop GUI; tablet and mobile visual checks remain out of scope.

### Isolated MySQL Test Database Setup & Live Concurrency Verification
For real-MySQL concurrency & transaction rollback tests without touching `ca_firm_workspace`:
1. Provision an isolated schema (`ca_firm_workspace_test`) and dedicated least-privilege MySQL user (for example `YOUR_TEST_USER@localhost` granted only on `ca_firm_workspace_test.*`).
2. Set `TEST_DATABASE_URL` in `server/.env` (excluded from Git via `.gitignore`):
   ```env
   TEST_DATABASE_URL="mysql://YOUR_TEST_USER:YOUR_TEST_PASSWORD@127.0.0.1:3306/ca_firm_workspace_test"
   ```
3. Apply migrations once against the isolated test DB using a process-scoped override (never run destructive commands on `ca_firm_workspace`):
   ```powershell
   cd server
   $env:DATABASE_URL="mysql://YOUR_TEST_USER:YOUR_TEST_PASSWORD@127.0.0.1:3306/ca_firm_workspace_test"
   npx prisma migrate deploy
   Remove-Item Env:DATABASE_URL
   cd ..
   ```
4. Execute the reusable live MySQL test suite (automatically enforces `SELECT DATABASE() = 'ca_firm_workspace_test'` & dedicated user before writing, runs against an ephemeral loopback HTTP server, and cleans up only temporary test fixtures):
   ```powershell
   npm --prefix server run test:mysql
   ```
- **Live MySQL Concurrency Coverage Verified (`28/28` tests passed across `5` files)**:
  - **Batch 1 (`5/5` passed)**: `28` concurrent race operations across duplicate service creation (`5/5` `[201, 409]`), 2-way (`5/5`) & 3-way (`1/1`) default checklist assignment (`activeDefaults = 1`), and item mutations (`Reorder vs. Reorder`, `Add vs. Add`, `Reorder vs. Add`, `Reorder vs. Remove`, `Update vs. Remove` — zero `500`s, contiguous `0..n-1` positions), plus `3/3` rollback checks.
  - **Batch 2 (`5/5` passed)**: Concurrent duplicate enrollment creation (`5/5` `[201, 409]` on `client_services_clientId_serviceId_key`), concurrent edit vs. pause/discontinue (`5/5` preserving `isActive === (status === 'ACTIVE')` and disabled recurrence), concurrent service/checklist deactivation vs. enrollment (`4/4` never linking `ACTIVE` to inactive dependencies), discontinued reactivation reusing canonical row while preserving `lastGeneratedPeriodKey`, and mid-transaction `P2034` audit rollback check (`auditCountDelta = 0`).
  - **Batch 3 (`12/12` passed across `2` files)**: Concurrent identical period creation races (`[201, 409]`), concurrent cross-frequency overlapping period races, concurrent enrollment pause/deactivation vs. filing creation races, `FOR UPDATE` optimistic locking (`expectedUpdatedAt` & `expectedCurrentStatus`), concurrent transition races (`P2034` / `STALE_STATUS_CONFLICT` / `STALE_FILING_CONFLICT`), active staff/reviewer invalidation guards, reopen overlap/eligibility locks, and `auditCountDelta = 0` rollback checks.
  - **Batch 4 (`6/6` passed in `tasks.mysql.test.js`)**: Concurrent task assignment vs. `SUSPENDED` staff deactivation, concurrent transition race (`[200, 409]`) + live MySQL reopen auto-clearing a newly suspended assignee, concurrent client assignment revocation vs. transition, concurrent parent filing `CANCELLED` transition vs. task creation (`PARENT_FILING_CANCELLED` / `CONCURRENT_TASK_CONFLICT`), optimistic `expectedUpdatedAt` / `expectedCurrentStatus` conflict enforcement, and `P2034` mid-transaction rollback verification (`auditCountDelta = 0`).

### Automated Test & Build Commands (`199/199` Combined Automated Verification Checks Passed)
```powershell
# Run backend unit & stateful mocked-Prisma integration tests (20/20 files, 94/94 passing; excludes tests/mysql/**)
npm --prefix server test

# Run isolated live MySQL concurrency & transaction tests (5/5 files, 28/28 passing against ca_firm_workspace_test: 5 Batch 1 + 5 Batch 2 + 12 Batch 3 + 6 Batch 4)
npm --prefix server run test:mysql

# Run frontend unit, SSR & JSDOM interaction/focus/layout regression tests (8/8 files, 47/47 passing under mocked API clients)
npm --prefix client test

# Build frontend production bundle (1,841 modules compiled cleanly)
npm --prefix client run build

# Automated Newman API acceptance against ca_firm_workspace_test:
# - Folder 06: 20/20 passed | Folder 07: 73/73 passed | Folder 08: 30/30 passed
```

---

## Current Limitations & Carry-Forward Backlog (Phase 3B Batch 4 Boundary)
- **External Filing Submission & Demonstration Data Disclaimer**: Recorded filing submission dates (`filedAt`) are entered manually by the CA firm for internal tracking and do **not** represent verified electronic submissions to government tax/ROC portals (live government portal integration is permanently excluded). Existing demonstration records verified in `ca_firm_workspace` (`3` filings — `2026-12` `COMPLETED`, `2027-01` `UNDER_CA_REVIEW`, and `2027-02` `CREATED` — plus `3` demonstration tasks and `368` audit logs) represent manual verification activity rather than real statutory submissions.
- **Features Deferred Beyond Phase 3B Batch 4**: Cross-batch integration & verification (`Phase 3B Batch 5`), mandatory task-based filing transition gates, automatic task generation or automatic filing transitions (task completion does not change filing status automatically), task reminders/notifications, document request/collection/upload/verification workflows (`Phase 4`), filing acknowledgement receipt uploads & `node-cron` automatic recurring filing generation + automated deadline reminders (`Phase 5`), readiness score (`readinessScore`) & delay risk (`delayRisk`) analytics (`Phase 6`), revised-return workflows from `FILED` status (intentionally disallowed), and tablet/mobile visual acceptance testing (out of scope).
- **API Acceptance Execution Scope (Phase 3B Batches 2–4)**: Postman folders `06` (`20/20`), `07` (`73/73`), and `08` (`30/30`) passed via **Newman CLI (`v6.2.3`)** against an ephemeral Express server backed by isolated `ca_firm_workspace_test` (with full cleanup afterward); standalone manual Postman Desktop GUI runs against `ca_firm_workspace` were not run separately.
- **Responsive Viewport Scope (Desktop Primary — Tablet/Mobile Out of Scope)**: Desktop browser usage is the confirmed primary acceptance scope (Batch 2, Batch 3 & Batch 4 desktop workflows verified). Responsive layouts are implemented in code, while manual visual verification at tablet and mobile viewport widths has not been performed and is classified as **out of scope** for current acceptance rather than pending or a release blocker.
- **Email Delivery (SMTP Not Configured)**: `EMAIL_PROVIDER=none` is active by default and `nodemailer` is not installed. Activation and recovery links are routed to the Admin-only Development Outbox (`/api/v1/dev/outbox`, disabled in production) rather than delivered over email.
- **No Claim of Comprehensive Security Audit**: Phases 2A–3A and Phase 3B Batches 1–4 have passed targeted manual/mocked/live-MySQL/Newman tests, but earlier phases' live MySQL integration coverage (`auth`, `provisioning`, `clients`), isolated concurrent refresh-race live execution, headless browser E2E suites, and final Phase 8 security/production readiness hardening remain pending.
- **Automated Test Scope Distinction**: Backend `npm --prefix server test` (`94/94`) runs against stateful in-memory Prisma mocks (keeping `ca_firm_workspace` intact), while `npm --prefix server run test:mysql` (`28/28`) exercises real MySQL + InnoDB on `ca_firm_workspace_test` (with rollback checks intentionally injecting mid-transaction failures to trigger real MySQL rollbacks). Frontend `npm --prefix client test` (`47/47`) combines SSR rendering, hook/abort tests, and JSDOM DOM interaction/focus/layout regression tests under mocked API clients — not real Chromium E2E layout tests against a live API server. Newman Folder `08` (`30/30`) ran via ephemeral Express against `ca_firm_workspace_test`.
- **Prisma Migration History Note**: Batch 4 uses the existing `Task` model with **no new database migration**. All `6` existing migrations are applied cleanly (`finished_at != null` on both `ca_firm_workspace` and `ca_firm_workspace_test`); `_prisma_migrations` on `ca_firm_workspace` retains an earlier rolled-back historical row for `20261215131155_add_account_token_revocation` (`7` total table rows, `6` applied), so always use `npx prisma migrate diff` + `npx prisma migrate deploy` rather than `prisma migrate dev` / `reset`.
- **Commit History & Release Milestone**: Commit `c380124` delivered **Phase 3A** (`Client Management, Staff Assignment & Access Control`) under a `"Complete Phase 4..."` commit message; commit `33ede2b` delivered **Phase 3B Batch 3** (`Filing Management & State Machine`) on `main` (Git history preserved unaltered). **Phase 3B Batch 4** closes with complete implementation, `199/199` combined automated tests/assertions, `22/22` manual desktop steps, synchronized documentation, and GitHub publication.
- **Carry-Forward Advisories & Production Notes**: `zod@3.25.76` and `react-router-dom@6.30.6` advisories are mitigated at the application layer (`100kb` JSON payload cap, strict Zod bounds, exact post-login destination allowlist) and await optional approved major upgrades. `express-rate-limit` currently runs in-memory. See [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md#L71-L99) for details.
