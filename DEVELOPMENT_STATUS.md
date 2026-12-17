# Development Status (`DEVELOPMENT_STATUS.md`)

**Project**: Digital Document and Filing Tracking System for CA Firms
**Last Updated**: 2026-12-17
**Current Stage**: **Phase 3B Batch 2 Complete (Automated, Live MySQL, Newman API `20/20` & Manual Functional/Search/Client Portal Desktop Verified; Desktop Acceptance Scope Confirmed)** | **Next Slice**: **Phase 3B Batch 3** (`Filing Management & State Machine` — **Not Started**, Awaiting Approval)

---

## 1. Phase Tracker (Approved Master Sequence)

| Phase | Name | Status | Summary |
|---|---|---|---|
| **0** | Environment Inspection & Project Planning | **Done** | Inspected workspace/tools; authored `PROJECT_SPEC.md`, `docs/*`, and `DEVELOPMENT_STATUS.md` |
| **1** | Foundation & Database | **Done** | Scaffolded `client/` & `server/`, layered Express app, live health & MySQL readiness endpoints, 25-model (24 logical entities) Prisma schema + applied SQL migration (`20261215000000_init`), Tailwind tokens & UI primitives, Postman folder `01`, Vitest + Supertest tests |
| **2A** | Authentication & Security | **Done (Manually Verified)** | Incremental `auth_refresh_tokens` migration, `initAdmin.js` + `recoverAdminPassword.js` CLIs, `bcryptjs` 72-byte safe password policy, short-lived JWT access + rotating `HttpOnly` refresh cookies with reuse detection, double-submit CSRF, IP + IP/email rate limiting + cooldown verified, audit logging, login UI, protected/role-guarded routes, change-password flow, Postman folder `02` |
| **2B** | User Provisioning, Activation & Recovery | **Done (Manually Verified)** | Schema/migration (`add_account_token_revocation`), Admin user provisioning (`STAFF`/`CLIENT`), `/activate`, `/forgot-password`, `/reset-password` + token reuse rejection, user enumeration prevention, staff suspension/reactivation, session revocation after reset, dev-only outbox (SMTP unconfigured), automated tests, Postman folder `03` |
| **3A** | Client Management, Staff Assignment & Access Control | **Done (Manually Verified)** | `Client.contactPerson`/`onboardingDate` + index migration (`20261216004000_add_client_contact_onboarding_fields`), Client CRUD, Onboarding Date (`DD MMM YYYY`) column & sort directions, search/filter/pagination, `ClientUser` portal linking/unlinking, `StaffProfile` directory, `ClientAssignment` workflows & atomic reassignment, `assertClientAccess` RBAC & safe DTOs, Admin/Staff/Client UI pages, automated tests, Postman folder `04` (committed in `c380124`) |
| **3B** | Services, Checklists, Filings & Tasks | **In Progress (Batches 1 & 2 Tested; Batch 3 Not Started)** | Batch 1 (`Services & Checklist Templates`) complete & verified (`62/62` mocked + `5/5` MySQL + Postman `05`); Batch 2 (`Client-Service Enrollment`) implemented & verified (migration `20261217000000`, `69/69` backend + `31/31` frontend unit/SSR/JSDOM + `10/10` live MySQL = `110/110` tests, **Newman folder `06` `20/20` requests/assertions**, search & responsive toolbar fixes, manual functional/search/RBAC/Client Portal desktop verified; tablet/mobile visual checks out of scope for Batch 2 acceptance); **Batch 3 (`Filings`) Not Started** |
| **4** | Document Lifecycle | **Pending** | Multer private storage, SHA-256 duplicate detection, request checklists, uploads, reviews, versioning |
| **5** | Automation, Calendar & Communication | **Pending** | `node-cron` recurring filings, FullCalendar, contextual comments/notes, persistent notifications, evidence gate |
| **6** | Intelligence, Dashboards & Reporting | **Pending** | Readiness score, delay risk, bottleneck analytics, assignment suggestions, Recharts dashboards, CSV/JSON exports |
| **7** | UI/UX Refinement | **Pending** | Design token audit, Manrope/Inter polish, Client Portal simplification, responsive & a11y pass |
| **8** | Testing & Finalization | **Pending** | Full Vitest/Supertest suite, E2E/Postman verification, final security & production readiness sign-off |

> **Roadmap & Commit Notes**:
> - No **Phase 2C** exists in the approved roadmap (`PROJECT_SPEC.md` Phases 2–3 map to implementation subphases `2A`, `2B`, `3A`, and `3B`).
> - Postman collection folders (`01`..`06`) use sequential API workflow numbers, not roadmap phase numbers (folder `04` tests **Phase 3A**; folder `05` tests **Phase 3B Batch 1**; folder `06` tests **Phase 3B Batch 2**).
> - Git commit `c380124` (`"Complete Phase 4: Client management, staff assignment and access control"`) actually committed **Phase 3A** work; commit history is intentionally preserved unaltered.

---

## 2. Phase 2A Deliverables Completed
- **Schema & Incremental Migration**:
  - Added `lastUsedAt` and `revocationReason` to `AuthSession`, and added `AuthRefreshToken` (`auth_refresh_tokens`) in `server/prisma/schema.prisma`.
  - Applied incremental migration `20261215101757_add_refresh_tokens_and_session_tracking` cleanly to `ca_firm_workspace`.
- **CLI Admin Bootstrap**: `server/src/scripts/initAdmin.js` (`npm --prefix server run init-admin`) creating the single initial `ADMIN` inside a `Serializable` transaction with masked interactive password entry or runtime env variables and `INITIAL_ADMIN_CREATED` audit logging.
- **Backend Auth & Security Layer**:
  - `server/src/utils/password.js`: Complexity rules + explicit rejection of passwords `> 72` UTF-8 bytes without silent truncation.
  - `server/src/utils/tokens.js`: Short-lived `HS256` access JWTs (`iss`, `aud`, `exp`, `{ sub, role, sid, jti, type }`) + 48-byte random refresh tokens + `sha256Hex` + `timingSafeEqualStrings`.
  - `server/src/modules/audit/audit.service.js`: Recursive metadata sanitization + immutable `audit_logs` persistence.
  - `server/src/middleware/{auth,authorize,csrf,rateLimit}.middleware.js` + `errorHandler.js` (`413 PAYLOAD_TOO_LARGE` for `>100kb` JSON bodies).
  - `server/src/modules/auth/*`: `csrf-token`, `login`, `refresh` (atomic single-use rotation + reuse revocation), `logout`, `logout-all`, `me`, `change-password` (`POST` & `PATCH`), plus `ADMIN`-only `GET /api/v1/system/diagnostics`.
- **Frontend Auth & UI**:
  - `client/src/lib/redirects.js`: Exact per-role post-login destination allowlist (prevents open redirects).
  - `client/src/api/client.js`: Automatic CSRF fetch/injection + single-flight `refreshPromise` mutex preventing concurrent refresh races or infinite loops.
  - `client/src/features/auth/{AuthContext,LoginPage,ChangePasswordPage,UnauthorizedPage}.jsx`, `client/src/routes/AuthGuards.jsx`, `client/src/layouts/{WorkspaceShell,ClientShell}.jsx`, `client/src/features/workspace/WorkspaceHomePage.jsx`, and protected `SystemStatusPage.jsx`.
- **Postman**: Extended `postman/ca-firm-api.postman_collection.json` (`02. Authentication & Security` folder) and `postman/ca-firm-local.postman_environment.json`.

---

## 3. Phase 2A Verification Results (2026-12-15)
- **Prisma Schema & Migrations (from `server/`)**:
  - `npx prisma validate` → **Passed**.
  - `npx prisma migrate status` → **Passed** (`2 migrations found in prisma/migrations`, `Database schema is up to date!`).
- **Automated Tests (`npm --prefix server test`)**: **Passed — 6 files, 25/25 tests passed** (`9.64s`):
  - `tests/unit/validate.test.js`: `2/2`
  - `tests/unit/redirects.test.js`: `2/2`
  - `tests/unit/password-and-tokens.test.js`: `2/2`
  - `tests/unit/initAdmin.test.js`: `4/4` (mocked Prisma `$transaction`)
  - `tests/integration/health.test.js`: `5/5` (mocked `$queryRaw`)
  - `tests/integration/auth.test.js`: `10/10` (Supertest HTTP integration against stateful in-memory Prisma store — never mutates `ca_firm_workspace`)
- **Frontend Production Build (`npm --prefix client run build`)**: **Passed** (`vite v6.4.6`, `1781` modules, `dist/` built in `20.06s`; chunk size note on `511.22 kB` JS bundle).
- **Live Backend & DB Probes (`ca_firm_workspace`)**:
  - `GET /api/v1/health` → `200`
  - `GET /api/v1/health/ready` → `200` (`database: "connected"`, `latencyMs: 30`)
  - `GET /api/v1/auth/csrf-token` → `200`
  - `GET /api/v1/auth/me` (unauthenticated) → `401 UNAUTHENTICATED`

---

## 4. Carry-Forward Backlog, Technical Debt & Remaining Acceptance Checks
*(Preserved across phases; items are not removed until genuinely executed and verified.)*

### 4.1 Verified Manual Scenarios vs. Remaining Checks
- **Completed Manual API (Postman) & Frontend Verification (Reported Verified)**:
  - Authentication & CSRF protection; role-based access control (`ADMIN`, `STAFF`, `CLIENT`).
  - Account provisioning & activation (`/activate`); login rate limiting (`429 LOGIN_THROTTLED`) and cooldown recovery.
  - Password recovery (`/forgot-password`, `/reset-password`) via Development Outbox, reset token reuse rejection, user enumeration prevention, and post-reset session revocation.
  - Staff suspension and reactivation; Client CRUD, search, filtering, pagination; Staff assignment/removal; Client portal linking/unlinking; assignment-based access restrictions.
  - Phase 3B Batch 1 Services & Checklist Templates: Postman folder `05` scenarios and manual browser workflows.
  - Phase 3B Batch 2 Client-Service Enrollment: Manual browser functional enrollment workflows, continuous search bar verification across Admin, Staff, Client Portal, and enrollment modal selectors (`ITR`, `Rahul Verma`, backspace, clear, filters), role-based access enforcement, and **Client Portal `/client/services` desktop layout**; **automated API collection acceptance** via **Newman CLI (`v6.2.3`)** executing all `20/20` requests (`20/20` assertions passed) in folder `06. Client-Service Enrollment` against isolated `ca_firm_workspace_test`.
- **Remaining Unverified Checks (Do Not Claim Full Coverage Yet)**:
  - **Out of Scope for Batch 2 Acceptance — Tablet & Mobile Real-Browser Visual Checks**: Desktop browser usage is the confirmed primary acceptance scope (Client Portal desktop layout manually verified). Responsive layouts are implemented across Batch 2 filter toolbars (and JSDOM tests verify DOM class separation and interaction behavior), while manual visual verification at tablet and mobile widths has not been performed and is classified as **out of scope** for Batch 2 acceptance rather than pending or a release blocker.
  - **Postman Folder `06` Execution Mode Note**: Folder `06` (`20` requests, `20` assertions) was verified via **Newman CLI (`v6.2.3`)** against an ephemeral server + isolated `ca_firm_workspace_test` (with full fixture cleanup) rather than manual clicks in Postman Desktop GUI against `ca_firm_workspace`.
  - Live concurrent refresh-token reuse race execution against running server + MySQL (`verify-concurrent-refresh.mjs` prepared outside repo for standalone run).
  - Live MySQL automated test suites for Phases 2A–3A (`auth`, `provisioning-and-recovery`, `clients-and-staff` remain mocked against in-memory Prisma, whereas `ca_firm_workspace_test` + `TEST_DATABASE_URL` is provisioned and verified for Phase 3B Batches 1 & 2).
  - Full headless browser E2E suite (Playwright/Cypress) and Phase 8 comprehensive security audit & production readiness verification.

### 4.2 Technical Debt & Production-Readiness Backlog
- **Production SMTP Email Delivery**: `EMAIL_PROVIDER=none` uses the in-memory, dev-only `/api/v1/dev/outbox` (lost on restart, disabled in production). `nodemailer` must be installed and configured (`EMAIL_PROVIDER=smtp`) before production use.
- **Mocked Phase 2A–3A Integration Coverage vs. Isolated MySQL DB (`TEST_DATABASE_URL`)**: `TEST_DATABASE_URL` is configured in `server/.env` targeting `ca_firm_workspace_test` with a dedicated least-privilege MySQL test user; Phase 3B Batches 1 & 2 use this live database via `npm --prefix server run test:mysql`, while legacy Phase 2A–3A integration suites (`auth.test.js`, `provisioning-and-recovery.test.js`, `clients-and-staff.test.js`) still run against stateful in-memory Prisma mocks under `npm --prefix server test`.
- **Historical Prisma Migration Checksum Warning**: In `_prisma_migrations` on `ca_firm_workspace`, `20261215131155_add_account_token_revocation` contains a historical rolled-back row (`59b60914...`) prior to its active matching applied row (`4d7f49b2...`). `prisma migrate dev` flags that historical row and suggests resetting the DB. **Mandatory procedure**: never run `prisma migrate reset` or `--force-reset`; generate future migrations via `npx prisma migrate diff --from-schema-datasource ... --to-schema-datamodel ... --script`, inspect SQL, and apply with `npx prisma migrate deploy`.
- **In-Memory Rate Limiter**: `express-rate-limit` stores counters in single-process memory; production multi-instance deployment requires a shared store (e.g., Redis).
- **Carry-Forward Dependency Advisories**: `zod@3.25.76` (`GHSA-mrhx-c7xc-m3w5`) and `react-router-dom@6.30.6` (`GHSA-x8j4-g9rr-8j87`, `GHSA-wrjc-x8rr-h8h6`, `GHSA-7m2v-44vx-v55w`, `GHSA-337j-9hxr-rhxg`) remain on current major versions with app-layer mitigations (`100kb` JSON limit, bounded Zod schemas, exact redirect allowlist) until approved major upgrades.
- **Full Browser E2E Testing**: Frontend Vitest checks (`31/31` passing across `6` files) combine SSR `renderToStaticMarkup`, state-reducer, `QueryClient` `AbortSignal`, and **JSDOM (`jsdom@31.3.0`)** DOM interaction/focus regression tests (`batch2-search-dom.test.jsx`) under mocked API modules — not full headless Chromium browser E2E tests rendering CSS layout against the live Express/MySQL server.
- **Remaining Documentation & Schema Parity Notes**: Several `server/src/modules/*` folders and `server/prisma/seed.js` represent planned Phase 3B Batches 3–5 and Phase 4–8 targets rather than active runtime implementations; `schema.prisma` defines 25 models upfront (14 active through Phase 3B Batch 2, 11 schema-ready for Phases 3B Batches 3–4 & Phases 4–6).
- **Final Security & Production Readiness Verification**: Full Phase 8 security audit, production build check, and deployment hardening remain pending.

---

## 5. Phase 2A Post-Login Blank Screen Fix (2026-12-15)
- **Reported Issue**: After successful Admin login and redirect to `/admin`, the UI rendered a blank page with `Uncaught Error: Slot failed to slot onto its children. Expected a single React element child or 'Slottable'.` at `Button.jsx`, `WorkspaceHomePage.jsx`, and `WorkspaceShell.jsx`.
- **Root Cause**: In `client/src/components/ui/Button.jsx`, when `asChild={true}`, `<Slot>` received two JSX children: `{loading && <Loader2 ... />}` (evaluating to `false`) followed by `{children}` (`<Link ... />`). `@radix-ui/react-slot` requires either a single React element child or wrapping the slotted target element in `<Slottable>`.
- **Fix Applied**:
  - Updated `client/src/components/ui/Button.jsx` to split the `asChild` branch using `<Slot>` + `<Slottable>{children}</Slottable>` (with `aria-disabled` / `aria-busy` instead of invalid `disabled` attribute on non-button elements) while preserving all variants, sizes, loading indicator, `ref` forwarding, and normal `<button type={type}>` behavior.
  - Added `client/src/components/common/ErrorBoundary.jsx` and wrapped `App.jsx` so unexpected render errors display a clean recovery screen rather than a blank viewport.
  - Added `client/tests/button-and-workspace.test.jsx` (`8` regression tests) covering normal buttons, `asChild` + `Link`, `loading`/`disabled` states, `WorkspaceHomePage`, `WorkspaceShell`, `UnauthorizedPage`, and `ErrorBoundary`.

---

## 6. Phase 2B Recovery & Implementation Checklist (2026-12-15)
- [x] **Schema & Migration (`20261215131155_add_account_token_revocation`)**: Verified `account_tokens.revokedAt`, indexes, and `account_tokens_userId_fkey` in MySQL (`Database schema is up to date!`).
- [x] **Backend Delivery, Activation & Recovery**: `env.js`, `.env.example`, `delivery.service.js` (SMTP hook + dev-only Admin-authenticated outbox), `rateLimit.middleware.js`, `auth.{validation,service,controller,routes}.js`, `users.{validation,service,controller,routes}.js`, `app.js`.
- [x] **Frontend APIs & Login Link**: `client/src/api/{client,auth.api,users.api}.js`, `client/src/lib/redirects.js`, `LoginPage.jsx` (`Forgot password?` link).
- [x] **Frontend Pages & Navigation**: `ActivateAccountPage.jsx`, `ForgotPasswordPage.jsx`, `ResetPasswordPage.jsx`, `UsersManagementPage.jsx`, `WorkspaceShell.jsx` Admin nav, `WorkspaceHomePage.jsx` quick action, `App.jsx` routes.
- [x] **Automated Tests**: Phase 2B backend provisioning/recovery integration tests (`server/tests/integration/provisioning-and-recovery.test.js`) + frontend Phase 2B component/page regression tests (`client/tests/phase2b-pages.test.jsx`).
- [x] **Postman & Documentation**: `03. Account Provisioning & Recovery` Postman folder (`postman/ca-firm-api.postman_collection.json`, `postman/ca-firm-local.postman_environment.json`) + updated `README.md`, `DEVELOPMENT_STATUS.md`, `docs/ARCHITECTURE.md`, `docs/API_CONTRACT.md`, `docs/DATABASE_DESIGN.md`, and `docs/WORKFLOWS.md`.
- **Verification Scope Note**: Backend Vitest suites use mocked Prisma/DB helpers for controller/router integration tests while preserving `ca_firm_workspace` intact; live MySQL schema/migration parity was verified directly against `ca_firm_workspace`, alongside live HTTP smoke probes against `server/src/index.js` and Vite production build (`client/dist`). End-to-end interactive browser & Postman testing with a live `ADMIN` user remains for manual acceptance.

---

## 7. Phase 3A Implementation Checklist (2026-12-16)
- [x] **Schema & Incremental Migration**: Added `contactPerson` & `onboardingDate` to `Client` (`clients`) + composite index `clients_entityType_status_idx` (`20261216004000_add_client_contact_onboarding_fields`); verified `ca_firm_workspace` schema parity and offline `mysqldump` backup outside Git.
- [x] **Backend Clients, Staff, Portal Mapping & Assignments**: Implemented `clients.validation.js`, `clients.access.js`, `clients.service.js`, `clients.controller.js`, `clients.routes.js`, `staff.validation.js`, `staff.service.js`, `staff.controller.js`, `staff.routes.js`, `app.js`, and `auth.service.js` (`USER_PROFILE_INCLUDE`).
- [x] **Frontend Pages & Role Workspaces**: Implemented `clients.api.js`, `staff.api.js`, `clientConstants.js`, `ClientFormDialog.jsx`, `ClientsManagementPage.jsx`, `ClientDetailsPage.jsx`, `StaffManagementPage.jsx`, `StaffClientsPage.jsx`, `ClientPortalHomePage.jsx`, `ClientPortalProfilePage.jsx`, and updated `WorkspaceHomePage.jsx`, `WorkspaceShell.jsx`, `ClientShell.jsx`, `redirects.js`, `App.jsx`.
- [x] **Automated Tests & Postman**: Added `server/tests/unit/clients-validation.test.js`, `server/tests/integration/clients-and-staff.test.js`, `client/tests/phase3a-pages.test.jsx`, and Postman folder `04. Client Management & Staff Assignment` (`postman/ca-firm-api.postman_collection.json`, `postman/ca-firm-local.postman_environment.json`).
- [x] **Verification & Documentation**: Updated `README.md`, `DEVELOPMENT_STATUS.md`, `docs/API_CONTRACT.md`, `docs/ARCHITECTURE.md`, `docs/DATABASE_DESIGN.md`, and `docs/WORKFLOWS.md`.
- **Automated & CLI Audit Verification (2026-12-16)**:
  - **Backend (`npm --prefix server test`)**: **10/10 files, 41/41 tests passed** (`0` failures, `0` skipped). Integration suites run against stateful Prisma mocks (not live MySQL).
  - **Frontend (`npm --prefix client test`)**: **3/3 files, 17/17 tests passed** (`0` failures, `0` skipped). Tests verify SSR React rendering and `formatDateDDMMMYYYY` utilities; not full browser E2E tests.
  - **Prisma & MySQL (`ca_firm_workspace`)**: `npx prisma validate` passed; `npx prisma migrate status` confirmed **4 migrations applied** and `Database schema is up to date!`.
  - **Real MySQL Integration Tests**: Pending configuration of `TEST_DATABASE_URL` cleanly separate from `ca_firm_workspace`.
  - **Frontend Production Build**: Last built cleanly after Phase 3A Client Directory edits (`npm --prefix client run build`, `11.86s`, `dist/` emitted); not re-run during this docs-only sync.
- **Manual API & Frontend Verification (Phases 2A, 2B & 3A)**:
  - Completed by owner across authentication/CSRF, RBAC, provisioning/activation, login rate limiting & cooldown recovery, password recovery & reset-token reuse rejection, staff suspension/reactivation, user enumeration prevention, session revocation after password reset, client CRUD/search/filtering/pagination/onboarding sorting, staff assignment/removal, client portal linking/unlinking, and assignment-based access restrictions.
  - Standalone live concurrent refresh-token reuse verification, `TEST_DATABASE_URL` automated DB testing, headless E2E tests, and Phase 8 full security audit remain pending.
- **Local CLI Admin Password Recovery Added (2026-12-16)**: Added `server/src/scripts/recoverAdminPassword.js` (`npm --prefix server run recover-admin-password`) + shared `server/src/scripts/cliPrompts.js` to recover an existing `ACTIVE` `ADMIN` account locally when SMTP is unconfigured, reusing `hashPassword` and `revokeUserSessions`, revoking unused `PASSWORD_RESET` tokens, and logging `ADMIN_PASSWORD_RECOVERED_CLI`.

---

## 8. Phase 3B Implementation Progress (`Services, Checklists, Filings & Tasks`)
1. **Batch 1 — Services & Checklist Templates *(Complete & Verified 2026-12-17)***:
   - **Database**: Reused existing `Service`, `ChecklistTemplate`, and `ChecklistItem` Prisma models with zero schema changes or migrations. All `POST`/`PATCH`/`PUT`/`DELETE` mutations persist audit records inside the same `prisma.$transaction`.
   - **Backend (`services` & `checklists`)**:
     - `server/src/modules/services/services.{validation,service,controller,routes}.js`: Normalized uppercase `code`, unique handling (`P2002` -> `409 DUPLICATE_SERVICE_CODE`), category/frequency/`requiresReceiptFile`/search/status filters, non-destructive activation/deactivation preserving linked templates, `STAFF` active-only restriction (`403` on `?isActive=false`/`ALL` or inactive service details), `CLIENT` `403`, and audit logging (`SERVICE_CREATED`, `SERVICE_UPDATED`, `SERVICE_STATUS_CHANGED`).
     - `server/src/modules/checklists/checklists.{validation,service,controller,routes}.js`: Generic & service-linked templates, mandatory/optional items, whitelisted `acceptedFormats` (`pdf,jpg,jpeg,png,xlsx,xls,csv,docx,doc,txt`), single active default enforcement per service, default clearing on deactivation without auto-promoting replacements, cross-template item IDOR protection, atomic `PUT /api/v1/checklists/:id/items/reorder` with complete unique template item verification, safe item removal preserving `RequestItem` history (`ON DELETE SET NULL`), CSRF on `POST`/`PATCH`/`PUT`/`DELETE`, and transactional audit logs.
     - **Concurrency & Conflict Protection**: Enforced strict Level-1 (`services ... FOR UPDATE`) → Level-2 (`checklist_templates ... FOR UPDATE`) lock ordering inside `Serializable` transactions across `createChecklistTemplate`, `updateChecklistTemplate`, `addChecklistItem`, `updateChecklistItem`, `removeChecklistItem`, and `reorderChecklistItems` (`normalizeTemplateItemOrders` keeps contiguous `0..n-1` positions). Prisma `P2034` write/deadlock conflicts map to HTTP `409` (`CONCURRENT_DEFAULT_CONFLICT`, `CONCURRENT_ITEM_UPDATE_CONFLICT`, and global fallback `TRANSACTION_CONFLICT` in `errorHandler.js`).
   - **Frontend & Bug Fixes**:
     - `client/src/api/{services,checklists}.api.js`, `client/src/features/services/{serviceConstants.js,useCatalogFilters.js,ServiceFormDialog.jsx,ChecklistTemplateFormDialog.jsx,ChecklistItemDialog.jsx,ServicesAndChecklistsPage.jsx,ChecklistDetailsPage.jsx}`, wired into `WorkspaceShell.jsx`, `WorkspaceHomePage.jsx`, `redirects.js`, and `App.jsx` (`/admin/services`, `/admin/checklists/:id`, `/staff/services`, `/staff/checklists/:id`). Staff UI is strictly read-only (`CLIENT` blocked).
     - **Frontend Bug Fixes Resolved**: Extracted `useCatalogFilters` (`350 ms` debounced search, auto-clear on backspace, synchronized `appliedSearch` on filter/sort changes, `Clear` & `Clear Filters` actions, page-1 resets, and `AbortSignal` stale-response cancellation) and updated `<StatusBadge>` calls from unsupported `status`/`label` props to `variant`/`children` (`Required`/`Not Required` for Acknowledgement, Category labels, and Active/Inactive/Default/Mandatory status pills).
   - **Test Harness & Reusable MySQL Integration Setup**:
     - Added `server/vitest.config.js` (excludes `tests/mysql/**` from mocked `npm test`), `server/vitest.mysql.config.js`, `server/tests/mysql/runMysqlTests.js` (`npm --prefix server run test:mysql` process-scoped `TEST_DATABASE_URL` launcher), `server/tests/mysql/mysqlHarness.js` (`SELECT DATABASE()` / `CURRENT_USER()` guard, real HTTP loopback test server, cookie-jar `fetch` client, temp fixture cleanup), and `server/tests/mysql/services-checklists.mysql.test.js`.
     - Added mocked unit/integration & SSR suites (`server/tests/unit/services-checklists-validation.test.js`, `server/tests/integration/services-and-checklists.test.js`, `client/tests/phase3b-batch1-pages.test.jsx`) and Postman folder `05. Services & Checklist Templates`.
   - **Batch 1 Verification Results (2026-12-17)**:
     - **Backend Mocked/Unit Tests (`npm --prefix server test`)**: **12/12 files, 62/62 tests passed** (`0` failures, `0` skipped; integration suites use stateful in-memory Prisma mocks).
     - **Frontend Automated Tests (`npm --prefix client test`)**: **4/4 files, 23/23 tests passed** (`0` failures, `0` skipped; SSR `renderToStaticMarkup`, `useCatalogFilters` state sync, and `AbortSignal` stale-response tests).
     - **Isolated Live MySQL Concurrency Tests (`npm --prefix server run test:mysql`)**: **1/1 file, 5/5 tests passed** against `ca_firm_workspace_test` (with `4/4` migrations applied, `26` base tables, zero leftover fixtures after cleanup):
       - **28 concurrent races verified** with zero HTTP `500`s: `5/5` duplicate service creations (`[201, 409]` on `services_code_key`), `5/5` 2-way + `1/1` 3-way default checklist updates (`activeDefaults = 1`), and `17/17` item mutation races (`Reorder vs. Reorder`, `Add vs. Add`, `Reorder vs. Add`, `Reorder vs. Remove`, `Update vs. Remove` keeping contiguous `0..n-1` positions).
       - **3/3 transaction rollback checks passed** (`auditCountDelta = 0`, zero partial writes): two intentionally injected mid-transaction failures triggered right before commit at `recordAuditEvent` (`P2034` on `updateChecklistTemplate` and generic error on `addChecklistItem`) plus one direct unmocked `prisma.$transaction` abort across real MySQL writes.
     - **Postman & Manual Frontend Verification**: Reported completed and passing across Postman folder `05` API scenarios and manual Admin/Staff browser workflows (search/backspace/category switching, badge rendering, default checklist toggles, item ordering, and role restrictions).
     - **Frontend Production Build (`npm --prefix client run build`)**: **Passed** (`vite v6.4.6`, `1806` modules built into `client/dist`).
   - **Known Batch 1 Limitations**: MySQL 8.0 does not support filtered partial unique indexes natively without generated-column SQL DDL, so single-default enforcement relies on `Serializable` + `services ... FOR UPDATE` serialization; `acceptedFormats` remains configuration metadata until Phase 4 file upload validation is implemented.
2. **Batch 2 — Client-Service Enrollment *(Implemented, Automated, Live MySQL, Newman `20/20` & Manual Functional/Search/Desktop-Portal Verified 2026-12-17)***:
   - **Database Migration (`20261217000000_add_client_service_status_and_checklist`)**: Added `ClientServiceStatus` enum (`ACTIVE`, `PAUSED`, `DISCONTINUED`), `ClientService.status`, nullable `ClientService.checklistTemplateId` (`ON DELETE SET NULL`), supporting indexes (`(clientId, status)`, `(serviceId, status)`, `(checklistTemplateId)`), and safe `CASE` backfill SQL preserving `isActive = false` rows without promoting them to `ACTIVE`. Retained `UNIQUE(clientId, serviceId)`. Applied cleanly to `ca_firm_workspace_test` first, then `ca_firm_workspace` (`5/5` migrations up to date), and regenerated Prisma Client (`v6.19.3`).
   - **Backend (`clientServices`)**:
     - `server/src/modules/clientServices/clientServices.{validation,service,controller,routes}.js`, mounted on `/api/v1/client-services`, `/api/v1/clients/:clientId/services`, and `/api/v1/services/:serviceId/enrollments`, plus optional `?eligibleForServiceId=` filter on `GET /api/v1/checklists`.
     - **Business & Lifecycle Rules**: Allows enrollment only for non-`INACTIVE` clients and active services; auto-suggests the service's active default checklist (or accepts eligible service-linked/generic templates or `null`); leaves existing enrollments untouched when defaults change or checklists are deactivated; computes `computeEffectiveEligibility` (`OPERATIONAL`, `SCHEDULED`, `EXPIRED`, `PAUSED`, `DISCONTINUED`, `BLOCKED_DEPENDENCY`); stores optional `RecurrenceRule` scheduling metadata (`MONTHLY`, `QUARTERLY`, `ANNUAL`; `ONE_TIME` without dummy rows; does **not** automatically generate filings — deferred to Phase 5 `node-cron`); preserves `lastGeneratedPeriodKey` & `lastRunAt`; prevents activating recurrence while paused or editing discontinued enrollments; supports explicit `DISCONTINUED -> ACTIVE` reactivation reusing the canonical record after revalidating client/service/checklist/dates/recurrence.
     - **Security & Concurrency**: Reuses `assertClientAccess` for live `STAFF` assignment & `CLIENT` portal ownership checks; redacts `notes`, `checklistTemplate`, and recurrence trigger offsets from `CLIENT` DTOs; locks rows in strict top-down `Client -> Service -> ChecklistTemplate -> ClientService` `FOR UPDATE` hierarchy inside `Serializable` transactions (`P2002 -> 409 DUPLICATE_CLIENT_SERVICE`, `P2034 -> 409 CONCURRENT_ENROLLMENT_CONFLICT`) with transactional audit logs (`CLIENT_SERVICE_CREATED`, `CLIENT_SERVICE_UPDATED`, `RECURRENCE_RULE_UPDATED`, `CLIENT_SERVICE_STATUS_CHANGED`).
   - **Frontend**: `client/src/api/clientServices.api.js`, `client/src/api/services.api.js` (`fetchAllActiveServicesRequest` full-pagination helper), `client/src/features/clientServices/{enrollmentConstants.js,EligibleChecklistSelector.jsx,ClientServiceFormDialog.jsx,ClientServiceStatusDialog.jsx,ClientServiceDetailsDialog.jsx,ClientEnrolledServicesSection.jsx,ServiceEnrollmentsPage.jsx,ClientPortalServicesPage.jsx}`, wired into `ClientDetailsPage.jsx`, `ServicesAndChecklistsPage.jsx`, `ChecklistDetailsPage.jsx`, `ClientShell.jsx`, `ClientPortalHomePage.jsx`, `redirects.js`, and `App.jsx` (`/admin/services/:serviceId/enrollments`, `/staff/services/:serviceId/enrollments`, `/client/services`). Service and checklist selectors use `useInfiniteQuery` (`limit: 20`) server search + pagination rather than silent 100-item caps.
   - **Batch 2 Bug Fixes Resolved (2026-12-17)**:
     - **Search Bar Focus Loss & Stale Request Fix**: `ServiceEnrollmentsPage` previously used page-level `isLoading`/`isError` early returns that unmounted the search/filter bar on cold query keys, destroying `<Input>` focus after the first search trigger. Kept toolbars permanently mounted (`isPending && !data` in the table area only), added `useCancelStaleQuery` (`queryClient.cancelQueries` + `AbortSignal`) in `useCatalogFilters.js`, added entity-scoped `placeholderData` (`serviceId` / `clientId`), restored `<Input>` focus on inline clear via refs across all three Batch 2 views, and intercepted `Enter` inside `ClientServiceFormDialog` / `EligibleChecklistSelector` search inputs so modal search does not submit the enrollment form.
     - **Responsive Filter Toolbar Overlap Fix**: `ClientPortalServicesPage`, `ServiceEnrollmentsPage`, and `ClientEnrolledServicesSection` previously squeezed both `whitespace-nowrap` action buttons (`Clear Filters` + `Search`) into `md:col-span-2` alongside `justify-end` inside `max-w-5xl` / medium viewports, causing `Clear Filters` to overflow leftward onto the Sort dropdown. Aligned all three toolbars with `ServicesAndChecklistsPage.jsx` using Row 1 `grid gap-3 sm:grid-cols-2 lg:grid-cols-12` (with `min-w-0` and `lg:col-span-3` for Sort) plus a separate wrapping Row 2 (`flex flex-wrap items-center justify-end gap-2`) for action buttons.
   - **Verification Results (2026-12-17 — Total Automated: `110/110` Passed)**:
     - **Backend Mocked/Unit (`npm --prefix server test`)**: **14/14 files, 69/69 tests passed** (`0` failures, `0` skipped; includes `client-services-validation.test.js` & stateful-mock `client-services.test.js`).
     - **Frontend Unit, SSR & JSDOM (`npm --prefix client test`)**: **6/6 files, 31/31 tests passed** (`0` failures, `0` skipped; includes SSR `phase3b-batch2-pages.test.jsx` (`4/4`) and JSDOM interaction/focus/layout regression suite `batch2-search-dom.test.jsx` (`4/4`) under mocked API clients).
     - **Isolated Live MySQL (`npm --prefix server run test:mysql`)**: **2/2 files, 10/10 tests passed** against `ca_firm_workspace_test` (**5/5** Batch 1 + **5/5** Batch 2 verifying `5/5` duplicate enrollment `[201, 409]`, `5/5` concurrent edit vs. pause/discontinue invariant preservation, `4/4` concurrent service/checklist deactivation vs. enrollment, discontinued reactivation + `lastGeneratedPeriodKey` preservation, and `P2034` mid-transaction rollback with zero leftover fixtures).
     - **Frontend Production Build (`npm --prefix client run build`)**: **Passed** (`vite v6.4.6`, `1815` modules built into `client/dist`).
     - **Newman Automated API Acceptance (`06. Client-Service Enrollment`)**: **Passed — 20/20 requests, 20/20 assertions, 0 failed, 0 skipped** via **Newman CLI (`v6.2.3`)** against an ephemeral Express server backed by isolated `ca_firm_workspace_test` (temporary isolated fixtures created & removed cleanly with `0` rows remaining). Executed via Newman CLI rather than Postman Desktop GUI.
     - **Manual Functional & Visual Checks**: Search functionality across Admin, Staff, Client Portal, and enrollment modal selectors, functional enrollment workflows, RBAC, and the **Client Portal `/client/services` desktop layout** are manually verified. Responsive layouts are implemented in code, while manual visual verification at tablet and mobile widths has not been performed and is **out of scope** for current Batch 2 acceptance (desktop browser usage confirmed as primary acceptance scope).
3. **Batch 3 — Filing Management & State Machine *(Not Started — Awaiting Approval)***: `Filing` CRUD, backend-enforced status transition matrix, immutable `FilingStatusHistory`, and role-scoped filing workspace UI.
4. **Batch 4 — Task Management**: `Task` CRUD linked to filings/clients, priority/due-date/assignee filters, and Staff/Admin task interfaces.
5. **Batch 5 — Integration & Verification**: Audit logging, comprehensive backend/frontend automated tests, Postman folder extension, documentation updates, and build/DB verification.
