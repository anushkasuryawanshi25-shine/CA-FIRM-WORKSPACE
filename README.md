# CA Nexus — Digital Document and Filing Tracking System for CA Firms

**CA Nexus (*One Platform. Connected Practice*)** is a centralized, secure operations workspace for Chartered Accountancy (CA) firms to manage clients, staff assignments, document collection and verification, filing lifecycles, statutory deadlines, recurring compliance schedules, notifications, analytics, and audit trails.

> **Current Stage**: **Phase 4 COMPLETED (`Phases 4A–4D` Complete)** with **`2026-12-27` UI/UX & One-Click Windows Local Launcher Refinements** — Backend **`119/119`** (`25` files) and Frontend JSDOM **`76/76`** (`11` files) verified today, Vite production build **`1,882` modules** passed; Isolated Live MySQL **`42/42`** (`8` files) and Newman API assertions **`316/316`** (`01–11`) verified at Phase 4BCD closure (zero backend/schema changes since closure). Next Phase: **Phase 5 — Automation, Calendar & Communication (`NOT STARTED`)**. *(The one-click Windows launcher automates local startup and browser opening only; it does not deploy or host the application online.)*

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
     - `STORAGE_DIR="./storage"`, `MAX_UPLOAD_SIZE_MB=15` *(active for private disk document uploads, SHA-256 verification, and streaming downloads)*
     - `ADMIN_INIT_NAME`, `ADMIN_INIT_EMAIL`, `ADMIN_INIT_PASSWORD` *(optional non-TTY bootstrap inputs for `init-admin`; leave blank in files)*
   - **Client `client/.env` settings**:
     - `VITE_API_BASE_URL=http://localhost:5000/api/v1`
     - `VITE_APP_NAME="CA Firm Workspace"` *(retained env key; UI brand identity renders **CA Nexus** — *"One Platform. Connected Practice"* via `client/src/config/branding.js` and `client/index.html`)*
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

### Option 1: One-Click Windows Local Launcher *(Recommended for Windows Local Development)*
> **Scope Clarification**: `Start_CA_Nexus.bat`, `Stop_CA_Nexus.bat`, and `scripts/launcher/ca-nexus-launcher.mjs` automate **local development startup and browser launch on Windows only** — they do **not** deploy, containerize, or expose the application online.

1. **Prerequisites**: Ensure Node.js, npm, installed `server/node_modules` and `client/node_modules`, configured `server/.env` and `client/.env`, and a running local MySQL service matching `DATABASE_URL` (default `127.0.0.1:3306`) are present.
2. **Launch from File Explorer or Shortcut**:
   - Double-click **`Start_CA_Nexus.bat`** in the project root directory (or right-click `Start_CA_Nexus.bat` → **Show more options / Send to → Desktop (create shortcut)** for a one-click Desktop shortcut; you can optionally create a shortcut to `Stop_CA_Nexus.bat` as well).
   - The launcher executes 5 automated steps (`[1/5]`–`[5/5]`):
     - `[1/5]` Verifies Node.js, npm, workspace directories, `node_modules`, `server/.env`, and `client/.env`.
     - `[2/5]` Probes local MySQL TCP reachability (`DATABASE_URL` host/port checked without printing credentials).
     - `[3/5]` Checks configured backend (`5000`) and frontend (`5173`) ports: reuses already-healthy CA Nexus instances if active, fails safely if occupied by unrelated processes, or launches detached background processes writing logs to `logs/backend.log`, `logs/frontend.log`, and tracked PID state to `logs/ca-nexus-pids.json` (excluded from Git via `.gitignore`).
     - `[4/5]` Polls `/api/v1/health/ready` (`HTTP 200` + `database: "connected"`) and Vite frontend readiness (`http://localhost:5173`).
     - `[5/5]` Opens the application automatically in your default Windows browser (`http://localhost:5173`).
3. **Safe Shutdown**:
   - Double-click **`Stop_CA_Nexus.bat`** in the project root to stop only the tracked CA Nexus backend/frontend process trees cleanly while leaving MySQL and unrelated Node.js processes running.
4. **Common Launcher Troubleshooting**:
   - **MySQL connection refused**: Start the Windows `MySQL80` service (`services.msc` or `net start MySQL80` as Administrator) and re-run `Start_CA_Nexus.bat`.
   - **Missing dependencies or `.env` files**: Run `npm --prefix server install` / `npm --prefix client install` and copy `.env.example` files as documented above.
   - **Port already in use by another app**: Stop the conflicting process on `5000` or `5173` (or run `Stop_CA_Nexus.bat` if a previous launcher run stopped abnormally), then inspect `logs/backend.log` or `logs/frontend.log` if startup fails.

### Option 2: Manual Terminal Startup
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
- **Phase 3B, Batch 5 (`Integration & Verification`)** *(Complete & Verified)*: Hardened cross-module transactional concurrency and lock hierarchy (`Client -> Service -> ChecklistTemplate -> ClientService -> sorted Users -> sorted StaffProfiles -> ClientAssignments -> Filing -> Task`, with `server/src/utils/prismaErrors.js` strictly matching `P2034` and MySQL `1213`/`1205` lock errors without masking unrelated `P2010` SQL errors); added `checklistTemplateId` drift verification in `createFiling`; implemented Admin-only `CANCELLED -> CREATED` filing reopen recovery automatically clearing ineligible retained `assignedStaffId`/`reviewerAdminId` while preserving eligible assignees and logging history/audit metadata (`clearedAssignedStaffId`, `clearedReviewerAdminId`); added uniform `403 FORBIDDEN` existence hiding across non-`ADMIN` endpoints; scoped `STAFF` service `activeEnrollmentsCount` (omitting totals) and filtered `INACTIVE` client assignments on `getStaffById`; enabled deactivated-service checklist metadata edits (`200`); exposed `hasPassword` on user DTOs with passwordless `PENDING_ACTIVATION` restore (**Restore Pending**) & `ACTIVE` guard (`400 PENDING_ACTIVATION_REQUIRED`); mounted `ClientTasksSection` (`ClientDetailsPage.jsx`) and non-blocking `FilingTaskAdvisory` banners (preserving strictly independent filing/task lifecycles); added centralized cross-module query invalidation (`client/src/api/invalidation.js`); fixed `TaskToolbar` `Clear Filters`, normalized `apiClient` stale-conflict error extraction, `STAFF` `/services` active filter, `ONBOARDING` filing creation eligibility, `INACTIVE` client disables/notices, clickable client/service navigation links, multi-client `ClientPortalFilingsPage` Organization selector/column, and minimal `ClientShell` mobile menu toggle; added Newman Folder `09. Phase 3B End-to-End Integration` (`35/35`) and resolved the pre-existing Folder `04` `const data` Newman notice (`19/19`).
- **Phase 4A (`Document Requests & Requirements`)** *(Complete & Verified)*: Incremental migration (`20261218000000_add_document_request_ownership_and_item_snapshots`) adding `DocumentRequest.{assignedStaffId, checklistTemplateId, cancelledAt}` and `RequestItem.{acceptedFormats, maxFileSizeMb, dueDate}` plus indexes; `STAFF`-authored General Client & self-assigned Filing-Specific document requests (`1–50` items, at least `1` mandatory, `item.dueDate <= parent dueDate`, normalized whitelisted formats, `maxFileSizeMb <= 15`, ordered `sortOrder 0..n-1`); checklist-derived snapshots preserving immutable specs (`checklistItemId`, preventing duplicate active `checklistItemId` items per filing `409 DUPLICATE_FILING_CHECKLIST_ITEMS`); authoritative filing responsibility sync across assignment, unassignment, and `CANCELLED -> CREATED` reopen (`FILING_REASSIGNMENT`, `FILING_UNASSIGNMENT`, `FILING_REOPEN_AUTO_CLEAR`); controlled Admin `FILING_SYNC_RECOVERY` (**Sync to Filing Assignee**) & General request reassignment (`ADMIN` denied routine creation/edits `403`, exceptional cancel only on `INACTIVE` client, closed filing, or zero eligible staff); active non-terminal (`OPEN`, `PARTIALLY_SUBMITTED`, `UNDER_REVIEW`) directory & contextual requirement counts excluding `CANCELLED`/`COMPLETED` requests (**Active Requirements** card & badge); sanitized audit history; strict `CLIENT` DTO/portal redaction; Admin/Staff/Client Portal UI & Client/Filing sections; checklist loading (`data.templates`, empty template exclusion, distinct loading/error/empty states); and Newman Folder `10` (`49/49`).
- **Phase 4BCD (`Document Uploads, Verification, Vault & Integration`)** *(Complete & Verified)*: Incremental migration (`20261218100000_add_document_lifecycle_constraints_and_timestamps`) adding `DocumentRequest.{completedAt, completedById, waiverDetails}`, `Document.UNIQUE(requestItemId)`, and `DocumentReview.(documentVersionId, reviewedAt)` index; pre-upload Multer authorization middleware & temp cleanup handlers; 4-layer file validation (`server/src/services/fileValidation.service.js`: extension whitelist across `pdf/jpg/jpeg/png/xlsx/xls/csv/docx/doc/txt`, executable/macro/SVG/HTML/archive blocking, compatible MIME check, magic-byte & OOXML archive bomb/active-entry bounds, `scanStagedFileHook()` explicitly reporting `NOT_SCANNED_AV_NOT_CONFIGURED`); atomic private UUID promotion (`server/src/services/storage.service.js`) under `STORAGE_DIR` (`tmp/`, `documents/`, `acknowledgements/` never statically served); SHA-256 duplicate flagging (`isDuplicateHash`, `duplicateOfVersionId`); item fulfillment & correction resubmission (`REQUESTED -> SUBMITTED`, `CORRECTION_REQUIRED -> RESUBMITTED`) supporting linked `CLIENT` uploads and responsible `STAFF` `STAFF_OFFLINE_UPLOAD`; responsible `STAFF`-only verification (`UNDER_REVIEW`, `ACCEPTED`, `CORRECTION_REQUIRED` with `remarks >= 5` chars) preserving immutable `DocumentVersion` history (`1..N`, single `isCurrent`); auto-recomputed parent request status (`OPEN` / `PARTIALLY_SUBMITTED` / `UNDER_REVIEW` / `AUTO` `COMPLETED`) plus explicit `STAFF` closure waiving optional/non-mandatory items (`EXPLICIT_STAFF` `POST .../complete`); standalone Document Vault (`POST /documents`, `POST /documents/:id/versions`) with redacted `CLIENT` DTOs; role-scoped workspace `/api/v1/documents/summary`, non-blocking `computeFilingDocumentAdvisory` warnings (`FilingDocumentAdvisory` on `FilingDetailsPage` & `FilingTransitionDialog`), rate-limited streaming downloads (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`), Admin/Staff/Client Portal vault & review UIs (`/admin/documents*`, `/staff/documents*`, `/client/documents*`), and Newman Folder `11` (`37/37`).
- **Post-Phase 4 UI/UX & Windows Local Launcher Refinements (`2026-12-27`)**:
  - **CA Nexus Brand Identity**: Standardized `"CA Nexus"` branding and `"One Platform. Connected Practice"` tagline across `client/src/config/branding.js`, `BrandMark.jsx`, `client/index.html`, auth pages (`LoginPage`, `ActivateAccountPage`, `ForgotPasswordPage`, `ResetPasswordPage`, `SessionInitScreen`), and workspace sidebars.
  - **Redesigned Split-Screen Login Page**: Stationary desktop branding panel (`LoginPage.jsx` `55fr / 45fr` split, dark-navy gradient + dot-grid background) featuring the crisp `LoginEcosystemIllustration.jsx` diagram (`Client Management`, `Document Management`, `Filing Management`, `Security & Audit` connected around central `CA Nexus`), implemented 2x2 capability highlights, and independently centered scrollable sign-in panel.
  - **Unified Fixed-Sidebar Workspaces (`ADMIN`, `STAFF`, `CLIENT`)**: Consolidated all three roles onto `WorkspaceShell.jsx` (`ClientShell.jsx` now delegates to `WorkspaceShell`) with a fixed `#111827` `276px` sidebar, independent nav and `<main>` scrolling (`h-screen overflow-hidden`), clean top workspace bar (role icon + workspace/section title on left; user initials avatar, name, single role badge, and Sign Out button on right), and decluttered compact `DashboardHeader.jsx` (`"Workspace Overview"` eyebrow, indigo accent bar, redundant dashboard route links removed, `Revoke All Sessions` moved inside `Session & Security Controls`).
  - **Typography, Contrast & Form Alignments**: Unified `Inter` typography, explicit light/dark surface CSS variables (`#F8FAFC` canvas, `#FFFFFF` cards, `#111827` dark sidebars, `#475569` WCAG AA light-surface secondary text, `#CBD5E1` visible borders), sharper badge/table/dialog styling, and vertically aligned search icons & metric cards across Admin, Staff, and Client Portal views.
  - **One-Click Windows Launcher**: Added `Start_CA_Nexus.bat`, `Stop_CA_Nexus.bat`, and `scripts/launcher/ca-nexus-launcher.mjs` for automated local Windows startup, prerequisite/MySQL readiness checks, log capture under `logs/`, browser launch, and safe process-tree shutdown (local development convenience only; no backend API, RBAC, or schema changes).
- **Next Development Phase**: **Phase 5 — Automation, Calendar & Communication** (`node-cron` recurring filing generator, `FilingAcknowledgement` gate, FullCalendar compliance calendar, `Comment` threads, persistent `Notification` center), followed by **Phases 6–8**.

### Role-Based Access & Frontend Routes
| Role | Permitted Routes | Backend-Enforced Capabilities |
|---|---|---|
| **`ADMIN`** | `/admin`, `/admin/clients`, `/admin/clients/:id`, `/admin/services`, `/admin/services/:serviceId/enrollments`, `/admin/checklists/:id`, `/admin/filings`, `/admin/filings/:filingId`, `/admin/tasks`, `/admin/tasks/:taskId`, `/admin/document-requests`, `/admin/document-requests/:requestId`, `/admin/documents`, `/admin/documents/:documentId`, `/admin/staff`, `/admin/users`, `/change-password`, `/system/diagnostics` | Full firm governance: user provisioning/status management, Dev Outbox access (dev only), full Client CRUD & portal user linking/unlinking, Staff profile edits & client assignments, full Service Catalog & Checklist Template/Item CRUD + atomic reordering, Client-Service enrollment & recurrence lifecycle, full Filing & Task management, **read-only Document Request monitoring**, General request reassignment (`PATCH .../reassign`), controlled `FILING_SYNC_RECOVERY`, exceptional cancel, **firm-wide Document Vault read & streaming downloads** (routine item uploads, reviews, standalone uploads & routine request closures blocked `403`) |
| **`STAFF`** | `/staff`, `/staff/clients`, `/staff/clients/:id`, `/staff/services`, `/staff/services/:serviceId/enrollments`, `/staff/checklists/:id`, `/staff/filings`, `/staff/filings/:filingId`, `/staff/tasks`, `/staff/tasks/:taskId`, `/staff/document-requests`, `/staff/document-requests/:requestId`, `/staff/documents`, `/staff/documents/:documentId`, `/change-password` | View own staff summary (`GET /api/v1/staff/:id`), view strictly assigned active/onboarding clients & enrollments (`403` on unassigned/inactive), read-only access to active services and eligible active checklists (`403` on `?isActive=false`/`ALL` or mutations), create & manage `OPEN` General or self-assigned Filing-Specific requests on active assigned clients, **perform `STAFF_OFFLINE_UPLOAD`, `POST /request-items/:itemId/review` (`UNDER_REVIEW`/`ACCEPTED`/`CORRECTION_REQUIRED`), explicit collection completion with optional-item waiver (`POST .../complete`), standalone vault uploads/versions, and document downloads for responsible/assigned clients** (non-responsible assigned staff stay read-only), manage tasks & self-assigned filings in prep stages |
| **`CLIENT`** | `/client`, `/client/profile`, `/client/services`, `/client/filings`, `/client/filings/:filingId`, `/client/document-requests`, `/client/document-requests/:requestId`, `/client/documents`, `/client/documents/:documentId`, `/change-password` | View explicitly mapped active/onboarding client profiles, own enrolled services, own filings/timeline, **own redacted Document Requests, upload/resubmit files on `REQUESTED`/`CORRECTION_REQUIRED` items, inspect redacted `Document` Vault details & version history, and securely download own uploaded/accepted files** (`assignedStaff*`, `checklistTemplate*`, `checklistItem*`, `createdBy*`, `uploadedBy*`, `reviewedBy*`, `storageKey`, `sha256Hash`, and `/history` redacted/blocked `403`; review/offline/standalone mutations blocked `403`) |

### Database Models (`server/prisma/schema.prisma`)
- **Active through Phase 4BCD (22 models)**: `User`, `AuthSession`, `AuthRefreshToken`, `AccountToken`, `StaffProfile`, `Client`, `ClientUser`, `ClientAssignment`, `Service`, `ChecklistTemplate`, `ChecklistItem`, `ClientService`, `RecurrenceRule`, `Filing`, `FilingStatusHistory`, `Task`, `DocumentRequest`, `RequestItem`, `Document`, `DocumentVersion`, `DocumentReview`, `AuditLog`.
- **Schema-Ready for Phases 5–6 (3 models)**: `FilingAcknowledgement`, `Comment`, `Notification`.

---

## Implemented API Endpoints (Phases 1–4A Complete)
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
| `GET` / `POST` / `PATCH` | `/api/v1/services*` | `ADMIN` (`GET` also active `STAFF`) | Manages firm service catalog; `STAFF` sees scoped `activeEnrollmentsCount` for assigned non-inactive clients (`totalEnrollmentsCount` / `filingsCount` omitted; `403` on inactive/missing) |
| `GET` / `POST` / `PATCH` | `/api/v1/checklists*` | `ADMIN` (`GET` also eligible `STAFF`) | Manages generic/service checklists, single-default enforcement, deactivated-service metadata edits (`200`), and `403` non-`ADMIN` existence hiding |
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
| `GET` / `POST` | `/api/v1/document-requests`, `/api/v1/clients/:clientId/document-requests`, `/api/v1/filings/:filingId/document-requests` | `GET`: `ADMIN` / Assigned `STAFF` / Linked `CLIENT`; `POST`: Assigned `STAFF` only + CSRF | Role-scoped listings with active non-terminal requirement counts (`OPEN`, `PARTIALLY_SUBMITTED`, `UNDER_REVIEW` only — excluding `CANCELLED`/`COMPLETED`), filters, and redacted `CLIENT` DTOs; `STAFF` creates General Client or self-assigned Filing-Specific requests (`1–50` items, checklist snapshot provenance & per-filing duplicate guard) |
| `GET` / `PATCH` | `/api/v1/document-requests/:id` | `GET`: `ADMIN` / Assigned `STAFF` / Linked `CLIENT`; `PATCH`: Responsible `STAFF` + CSRF | Role-scoped details with ordered requirements, permissions & `itemsSummary`; responsible `STAFF` updates `OPEN` request metadata (`title`, `instructions`, `dueDate`) with `expectedUpdatedAt` lock (`ADMIN` denied `403`) |
| `POST` / `PATCH` / `DELETE` / `PUT` | `/api/v1/document-requests/:id/items*` (`.../items/reorder`) | Responsible `STAFF` only + CSRF | Adds, updates, removes (preserving >=1 item & >=1 mandatory), and atomically reorders requirement items on `OPEN` requests with normalized extensions & `maxFileSizeMb <= 15` |
| `POST` / `PATCH` / `GET` | `/api/v1/document-requests/:id/cancel`, `.../complete`, `.../reassign`, `.../history` | `complete`: Responsible `STAFF`; `cancel`: Responsible `STAFF` or Exceptional `ADMIN`; `reassign`: `ADMIN`; `history`: `ADMIN` / Assigned `STAFF` | Explicitly completes active collection waiving remaining non-mandatory items (`EXPLICIT_STAFF` when no items are under review / pending mandatory review); cancels `OPEN` request with reason (no routine Admin cancel); reassigns General requests or `FILING_SYNC_RECOVERY` drifted requests; returns sanitized audit history (`CLIENT` blocked `403` on `/history`) |
| `POST` | `/api/v1/request-items/:itemId/upload` & `/api/v1/request-items/:itemId/review` | `upload`: Linked `CLIENT` (`CLIENT_PORTAL`) or Responsible `STAFF` (`STAFF_OFFLINE_UPLOAD`) + CSRF + Upload Rate Limit; `review`: Responsible `STAFF` + CSRF | Fulfills/resubmits a requirement item (`REQUESTED -> SUBMITTED`, `CORRECTION_REQUIRED -> RESUBMITTED`) with 4-layer file validation, private UUID storage & SHA-256 duplicate flagging; verifies active version (`UNDER_REVIEW`, `ACCEPTED`, `CORRECTION_REQUIRED` with `remarks >= 5`) while preserving immutable `DocumentVersion` history (`ADMIN` blocked `403`) |
| `GET` / `POST` | `/api/v1/documents`, `/api/v1/documents/summary`, `/api/v1/clients/:clientId/documents`, `/api/v1/filings/:filingId/documents` | `GET`: `ADMIN` / Assigned `STAFF` / Linked `CLIENT`; `POST`: Assigned `STAFF` + CSRF + Upload Rate Limit | Role-scoped Document Vault listings (`search`, `sourceType`, `scope`, `category`, `reviewStatus`, `duplicateOnly`, `sortBy`), role-scoped workspace summary KPIs, client/filing vault views, and standalone `STAFF` vault uploads (`ADMIN`/`CLIENT` denied `403` on `POST`) |
| `GET` / `POST` | `/api/v1/documents/:id`, `/api/v1/documents/:id/versions`, `/api/v1/documents/:id/download`, `/api/v1/documents/:id/versions/:versionId/download` | `GET`: `ADMIN` / Assigned `STAFF` / Linked `CLIENT` (+ Download Rate Limit on binary downloads); `POST .../versions`: Responsible/Assigned `STAFF` + CSRF | Views single document detail (`versions[]` + review history redacted for `CLIENT`), appends sequential standalone versions (`expectedCurrentVersionNumber` lock; rejects request-linked `/versions` bypass `409`), and streams authorized active or historical file bytes (`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`) |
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
   - **04. Client Management & Staff Assignment** *(validates Phase 3A — **`19/19` authoritative `pm.test` assertions passed across `18` collection items / `22` HTTP calls incl. `4` `pm.sendRequest` CSRF pre-requests via Newman CLI `v6.2.3`**)*: Admin creates GST & non-GST clients, updates/activates client, lists staff, assigns staff, tests duplicate rejection, links portal account → Staff verifies assigned access & `403` on unassigned client → Client verifies safe DTO without `internalSummary` & `403` cross-client → Admin cleans up assignment & mapping.
   - **05. Services & Checklist Templates** *(validates Phase 3B Batch 1 — **24/24 assertions passed via Newman CLI `v6.2.3`**)*: Admin creates normalized service, verifies duplicate code rejection (`409`), creates generic and service-default checklist templates, adds mandatory/optional items, verifies unsafe file extension rejection (`400`), reorders items atomically (`PUT`), updates/removes items, verifies Staff read-only access + inactive rejection (`403`), and verifies Client catalog block (`403`).
   - **06. Client-Service Enrollment** *(validates Phase 3B Batch 2 — **20/20 requests & 20/20 assertions passed via Newman CLI `v6.2.3`** against isolated `ca_firm_workspace_test`)*: Admin enrolls client in active service (auto-default checklist + monthly recurrence), verifies duplicate `(clientId, serviceId)` rejection (`409`), lists client-wise & service-wise enrollments, updates checklist/recurrence offsets & rejects invalid offset (`400`), pauses/resumes/discontinues/reactivates same canonical record, verifies Staff assigned read (`200`) & mutation block (`403`), and verifies Client receives redacted DTO & `403` on `/api/v1/client-services` and cross-client routes.
   - **07. Filing Management & State Machine** *(validates Phase 3B Batch 3 — **73/73 requests & 73/73 assertions passed via Newman CLI `v6.2.3`** against ephemeral Express + isolated `ca_firm_workspace_test`)*: Verifies unauthenticated `401` and missing CSRF `403` protection; manual filing creation, duplicate key & cross-frequency overlap rejection (`409`), period format & enrollment window bounds (`400`), deadline ordering & direct-status rejection; Admin & Staff retrieval/filters/counts; optimistic `expectedUpdatedAt` concurrency (`409`); Staff creation & responsibility isolation (`403` on non-responsible staff or Admin-only actions); complete lifecycle progression (`CREATED` → `AWAITING_DOCUMENTS` → `CORRECTION_REQUIRED` → `UNDER_CA_REVIEW` → `READY_TO_FILE` → `FILED` with non-future `filedAt` → `COMPLETED` terminal check); `ON_HOLD` / exact resume (`403` staff block on admin stages); `CANCELLED` / eligible reopen (`409` when enrollment paused); chronological `FilingStatusHistory`; and `CLIENT` DTO/history redaction + forbidden filter blocks (`403`).
   - **08. Task Management** *(validates Phase 3B Batch 4 — **30/30 requests & 30/30 assertions passed via Newman CLI `v6.2.3`** against ephemeral Express + isolated `ca_firm_workspace_test`)*: Verifies unauthenticated `401` and missing CSRF `403` protection; filing-linked & standalone task creation (`201`), `FILING_CLIENT_MISMATCH` (`400`), `INVALID_STAFF_ASSIGNMENT` (`409`), directory / `FILING_SCOPE` / `CLIENT_SCOPE` counts retrieval; direct status `PATCH` rejection (`400`), `STALE_TASK_CONFLICT` (`409`), priority/reassignment update; full lifecycle (`TODO` -> `IN_PROGRESS` -> `BLOCKED` -> `IN_PROGRESS` -> `DONE`), missing-reason `BLOCKED` rejection (`400`), direct `BLOCKED -> DONE` rejection (`409`); Staff self-assigned creation, creator+assignee cancel (`200`), Staff reopen denial (`403`), Admin reopen (`200`), chronological sanitized `/history`, and `CLIENT` `403` privacy isolation across `/tasks` and `/filings/:id/tasks`.
   - **09. Phase 3B End-to-End Integration** *(validates Phase 3B Batch 5 — **35/35 requests & 35/35 assertions passed via Newman CLI `v6.2.3`** against ephemeral Express + isolated `ca_firm_workspace_test`)*: Validates cross-module onboarding -> service -> default checklist -> `ONBOARDING` client enrollment -> filing -> task progression -> filing cancellation -> assignment revocation -> Admin reopen auto-clearing ineligible assignee -> Client Portal privacy & task denial -> deactivated service checklist metadata edit (`200`) -> passwordless suspended **Restore Pending** workflow -> `INACTIVE` client task blocking (`409`).
   - **10. Document Requests & Requirements** *(validates Phase 4A — **49/49 requests & 49/49 assertions passed via Newman CLI `v6.2.3`** against ephemeral Express + isolated `ca_firm_workspace_test`)*: Validates `ADMIN` routine creation/mutation `403` isolation; `STAFF` General & Filing-Specific request creation with checklist snapshots (`Sales Register Export` etc.), due-date bounds (`400`), duplicate per-filing checklist item protection (`409 DUPLICATE_FILING_CHECKLIST_ITEMS`), item add/edit/reorder/delete invariants (`400`/`409`), stale `expectedUpdatedAt` concurrency rejection (`409`), `STAFF` read-only vs unassigned `403` existence hiding, `CLIENT` DTO/history redaction & active requirement counts, automatic filing reassignment/unassignment/restore ownership sync, General request Admin reassignment (`200`), filing-specific manual reassign block (`409 FILING_OWNERSHIP_AUTHORITATIVE`), Staff cancellation (`200`), cancelled edit freeze (`409 DOCUMENT_REQUEST_CANCELLED`), and Admin exceptional cancel on archived `INACTIVE` client (`200`).
   - **11. Document Uploads, Verification & Vault** *(validates Phase 4BCD — **37/37 requests & 37/37 assertions passed via Newman CLI `v6.2.3`** against ephemeral Express + isolated `ca_firm_workspace_test` & isolated temp storage)*: Validates unauthenticated `401`, missing CSRF `403`, executable/spoofed magic-byte upload rejection (`400`), oversized file rejection (`400`), wrong-extension rejection against item `acceptedFormats` (`400`), `ADMIN` upload/review/completion isolation (`403`), `CLIENT_PORTAL` item upload (`201`, v1 `SUBMITTED`), SHA-256 identical-content duplicate flagging (`isDuplicateHash`), `UNDER_REVIEW` review lock & optimistic `expectedVersionId` checks, `CORRECTION_REQUIRED` rejection (`remarks >= 5` chars) + `CLIENT` redacted vault view & rejection reason visibility, `RESUBMITTED` v2 upload (`201`), `STAFF` `ACCEPTED` approval (`200`), `STAFF_OFFLINE_UPLOAD` + approval (`201`/`200`), explicit `POST .../complete` waiving remaining optional item (`200`, `waiverDetails`), immutable historical v1 streaming download (`200`, `Content-Disposition: attachment`, `nosniff`), standalone `/versions` bypass rejection on request-linked documents (`409`), standalone Staff vault create + `v2` sequential upload, `sourceType=STANDALONE` vault filtering, and `/api/v1/documents/summary` role KPIs (`200`).

---

## Verification Summary (Manual & Automated)

### Manually Verified & Automated API Acceptance Scenarios (Phases 2A–4BCD)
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
- **Phase 3B Batch 5 Cross-Module Acceptance (Owner-Confirmed Desktop Checks + Automated Substitutions)**:
  - **Confirmed Manually by Project Owner**:
    1. Admin `Internal Client Tasks` section (`ClientDetailsPage.jsx`) displays all `3` existing tasks, accurate counts, `100%` completion excluding cancelled tasks, and clickable client navigation links.
    2. `STAFF` filing service filter dropdown loads successfully (`isActive=true`, zero `403` errors) and Task Directory `Clear Filters` restores default filters and task list cleanly.
    3. Client Portal privacy isolation, filing details, and minimal mobile menu toggle (`ClientShell.jsx`) operate cleanly.
  - **Accepted via Automated Coverage (Not Manually Executed)**: Cancelled filing reopen auto-clear recovery, non-blocking `FilingTaskAdvisory` banner during transitions, passwordless suspended `Restore Pending` flow, and multi-client portal Organization filtering.
- **Phase 4A Document Requests & Requirements (Owner-Confirmed Desktop Acceptance + Automated Substitutions)**:
  - **Confirmed Manually by Project Owner**: General client document request creation; mandatory & optional requirements; requirement editing & deadline configuration; request cancellation; Staff document request directory & details; Filing-specific document request creation (`GSTR_3B_M — February 2027`); checklist template selection (`GSTR-3B Monthly Standard Pack`) & snapshot provenance (`Sales Register Export`); Admin monitoring & summary counts (**Active Requirements** excluding cancelled requests); Client Portal request visibility & privacy; Admin reassignment dialog eligibility & disabled submit when no alternative eligible staff exists.
  - **Accepted via Automated Coverage (Not Manually Executed to Preserve Demo Assignments)**: Responsibility reassignment & automatic filing responsibility transfer/sync (`FILING_REASSIGNMENT`, `FILING_UNASSIGNMENT`, `FILING_REOPEN_AUTO_CLEAR`, `FILING_SYNC_RECOVERY`), ineligible staff reassignment rejection, and multi-staff conflict concurrency are verified via backend integration, live MySQL (`document-requests.mysql.test.js`), frontend JSDOM (`phase4a-document-requests.test.jsx`), and Newman Folder `10`.
- **Phase 4BCD Document Uploads, Verification, Vault & Cross-Module Integration (Owner-Confirmed Desktop Acceptance + Automated Substitutions)**:
  - **Confirmed Manually by Project Owner**:
    1. **Client Document Collection Lifecycle**: PAN Card upload (`v1`) → Staff `CORRECTION_REQUIRED` review with visible rejection instructions → Client `v2` resubmission (`RESUBMITTED`) → `ACCEPTED`; COI & Address Proof upload + acceptance (`3/3` mandatory `100%` ready); explicit Staff `Complete & Waive Remaining Optional Items` (`EXPLICIT_STAFF` closure leaving optional `GST Registration Certificate` unuploaded/waived cleanly).
    2. **Filing-Specific Document Collection & Decoupled Filing State**: Sales Register CSV (`CLIENT_PORTAL`), Purchase Register XLSX (`CLIENT_PORTAL`), and GSTR-2B (`STAFF_OFFLINE_UPLOAD`) uploaded, verified, and accepted → automatic (`AUTO`) collection completion to `COMPLETED` while parent compliance Filing stays safely decoupled in `CREATED` with advisory updated.
    3. **Standalone Document Vault, Multi-Role Redaction & Downloads**: Staff standalone `Signed Board Resolution` upload (`v1` → `v2` sequential versioning), Admin firm-wide Document Vault read & download access, and Client Portal vault/detail views with redacted uploader/reviewer identities and working streaming downloads.
  - **Accepted via Automated Coverage**: Executable/spoofed magic-byte rejection, SHA-256 duplicate content flagging (`isDuplicateHash`), standalone version concurrency locks (`expectedCurrentVersionNumber`), live MySQL upload/review/cancel/reassignment/inactive races (`documents-lifecycle.mysql.test.js`), storage orphan/integrity reconciliation, client-side `sha256Hash` & internal closure note redaction, and cross-session UI cache/Refresh refetch guarantees.
- **Automated API Collection Runs (Newman CLI `v6.2.3` against `ca_firm_workspace_test`)**: All folders **`01–11`** verified (reconciled **`316/316` collection assertions** across **`312` collection items / `320` executed HTTP requests** [`319/319` total runner assertions including `3` Folder `03` harness re-login steps] with `0` failures and `0` leftover fixtures: `01` `2 req / 4 col`, `02` `10 req / 10 col`, `03` `18 req / 15 col + 3 harness`, `04` `18 items [22 HTTP] / 19 col` [prior compat `collectionAssertions: 23` double-counted `4` `pm.sendRequest` items], `05` `24 req / 24 col`, `06` `20 req / 20 col`, `07` `73 req / 73 col`, `08` `30 req / 30 col`, `09` `35 req / 35 col`, `10` `49 req / 49 col`, `11` `37 req / 37 col`). Executed via Newman CLI rather than Postman Desktop GUI; comprehensive responsive design QA remains deferred to Phase 7.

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
- **Live MySQL Concurrency Coverage Verified (`42/42` tests passed across `8` files)**:
  - **Batch 1–5 (`30/30` passed across `6` files)** + **Phase 4A (`6/6` passed in `document-requests.mysql.test.js`)** + **Phase 4BCD (`6/6` passed in `documents-lifecycle.mysql.test.js`)**: Covers all Phase 3B–4A scenarios plus concurrent duplicate initial item uploads preventing duplicate logical `Document` rows with zero orphan temp/final files, concurrent `ACCEPTED` vs `CORRECTION_REQUIRED` review races & sequential resubmissions, concurrent staff suspension/reassignment/client deactivation/cancellation while preserving uploaded versions, concurrent standalone version collisions (`expectedCurrentVersionNumber`) guaranteeing contiguous `1..N` versions, stale review conflict rejection & concurrent completion races, and live cancellation/item edit/archival/`ON_HOLD` races against uploads (`0` leftover rows).

### Automated Test & Build Commands (`195/195` Re-Verified Today; `42/42` MySQL & `316/316` Newman Verified at Phase 4BCD Closure)
```powershell
# Run backend unit & stateful mocked-Prisma integration tests (25/25 files, 119/119 passing; excludes tests/mysql/**)
npm --prefix server test

# Run isolated live MySQL concurrency & transaction tests (8/8 files, 42/42 passing at Phase 4BCD closure on ca_firm_workspace_test)
npm --prefix server run test:mysql

# Run frontend unit, SSR & JSDOM interaction/focus/layout/integration regression tests (11/11 files, 76/76 passing)
npm --prefix client test

# Build frontend production bundle (1,882 modules compiled cleanly)
npm --prefix client run build

# Automated Newman API acceptance against ca_firm_workspace_test (Folders 01–11: 316/316 collection assertions verified at Phase 4BCD closure)
```

---

## Current Limitations & Carry-Forward Backlog (Phase 4BCD Closure Boundary)
- **External Filing Submission & Demonstration Data Disclaimer**: Recorded filing submission dates (`filedAt`) are entered manually by the CA firm for internal tracking and do **not** represent verified electronic submissions to government tax/ROC portals (live government portal integration is permanently excluded). Verified demonstration records preserved in `ca_firm_workspace` (`6` users, `2` staff profiles, `4` clients, `2` services, `2` enrollments, `3` filings — `2026-12` `COMPLETED`, `2027-01` `UNDER_CA_REVIEW`, and `2027-02` `CREATED` — plus `3` tasks, `3` document requests [`1` `CANCELLED`, `2` `COMPLETED` via `EXPLICIT_STAFF` waiver & `AUTO`], `8` request items [`6` `ACCEPTED`, `2` historical `REQUESTED`], `7` logical documents, `9` immutable document versions, `7` document reviews, `433` audit logs, `0` storage orphans/corruptions, and `8` applied migrations) represent owner-verified manual acceptance data.
- **Features & Security Controls Deferred Beyond Phase 4**: Filing acknowledgement receipt uploads/gates (`FilingAcknowledgement`), `node-cron` recurring filings, FullCalendar deadlines, contextual `Comment` threads, and persistent `Notification` center (**Phase 5 — Next Phase**); `readinessScore`, `delayRisk`, bottleneck analytics & exports (**Phase 6**); comprehensive responsive visual refinement & accessibility audit (**Phase 7**); and external AV/ClamAV scanner integration (`scanStagedFileHook()` currently logs `NOT_SCANNED_AV_NOT_CONFIGURED`), headless Chromium E2E suites, and full security hardening (**Phase 8**). Filing, Task, and DocumentRequest lifecycles remain decoupled with non-blocking advisories rather than mandatory stage blockers.
- **API Acceptance Execution Scope**: Postman folders `01–11` (`312` collection items / `320` executed HTTP calls, reconciled **`316/316`** collection assertions; **`319`** total runner assertions including `3` Folder `03` harness checks) passed via **Newman CLI (`v6.2.3`)** against ephemeral Express backed by isolated `ca_firm_workspace_test` and isolated temp storage (with full cleanup afterward); standalone Postman Desktop GUI runs against `ca_firm_workspace` were not repeated across all folders.
- **Responsive Viewport Scope (Desktop Primary — Responsive Testing Deferred to Phase 7)**: Desktop browser usage is the confirmed primary acceptance scope. Minimal mobile nav support was added in `ClientShell.jsx`, while comprehensive tablet/mobile visual responsiveness QA remains deferred to **Phase 7**.
- **Concurrency & Deadlock Disclaimer**: Deterministic top-down `Serializable` lock ordering and `isTransientMysqlLockError` (`409` handling) reduce cross-module lock-order deadlocks and handle contention gracefully; retryable InnoDB lock conflicts (`409`) can still occur under heavy concurrent writes.
- **Email Delivery & Antivirus Scan Status**: `EMAIL_PROVIDER=none` is active by default (`nodemailer` not installed; links go to `/api/v1/dev/outbox` in development, disabled in production). Local uploaded files undergo extension, MIME compatibility, magic-byte/ZIP-structure checks, and SHA-256 verification, while `scanStagedFileHook()` honestly records `NOT_SCANNED_AV_NOT_CONFIGURED` until external AV integration in Phase 8.
- **No Claim of Comprehensive Security Audit**: Phases 1–4BCD passed targeted manual, mocked, live-MySQL, and Newman checks; Phase 2A–3A live MySQL integration expansion, isolated concurrent refresh-race execution, headless Playwright/Cypress E2E suites, external AV integration, and Phase 8 full security hardening remain ahead.
- **Automated Test Scope Distinction**: Backend `npm --prefix server test` (`119/119`) runs against stateful in-memory Prisma mocks (keeping `ca_firm_workspace` intact), while `npm --prefix server run test:mysql` (`42/42`) exercises real MySQL + InnoDB on `ca_firm_workspace_test`. Frontend `npm --prefix client test` (`74/74`) combines SSR rendering, hook/abort/invalidation tests, and JSDOM regression tests under mocked API clients — not real Chromium E2E tests against a live server.
- **Prisma Migration History Note**: All **`8`** existing migrations remain cleanly applied across both `ca_firm_workspace` and `ca_firm_workspace_test` (`20261218100000_add_document_lifecycle_constraints_and_timestamps` added in Phase 4BCD). `_prisma_migrations` on `ca_firm_workspace` retains an earlier rolled-back historical row (`9` total rows, `8` applied), so always use `npx prisma migrate diff` + `npx prisma migrate deploy` rather than `prisma migrate reset`.
- **Commit History & Release Milestone**: Commit `c380124` delivered **Phase 3A** (`Client Management, Staff Assignment & Access Control`); commit `33ede2b` delivered **Phase 3B Batch 3**; commit `f55ad64` delivered **Phase 3B Batch 4**; commit `6593268` closed **Phase 3B**; commit `ad9104e` closed **Phase 4A**; **Phase 4 (`4A`, `4B`, `4C`, `4D` — `COMPLETED`)** closes cleanly in `feat: complete Phase 4BCD document lifecycle management and integration` with `551/551` distinct automated checks (`554` with Folder `03` harness), preserved demonstration data, zero storage orphans, confirmed desktop acceptance, and synchronized documentation — leaving **Phase 5 (`NOT STARTED`)** as the next development phase.
- **Carry-Forward Advisories & Production Notes**: `zod@3.25.76` and `react-router-dom@6.30.6` advisories are mitigated at the application layer (`100kb` JSON payload cap, strict Zod bounds, exact post-login destination allowlist) and await optional approved major upgrades. `express-rate-limit` currently runs in-memory (covering auth plus `60 req/15m` document uploads and `180 req/15m` document downloads outside `test` mode). See [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md#L71-L120) for details.
