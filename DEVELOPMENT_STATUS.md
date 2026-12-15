# Development Status (`DEVELOPMENT_STATUS.md`)

**Project**: Digital Document and Filing Tracking System for CA Firms
**Last Updated**: 2026-12-15
**Current Phase**: Phase 2A (Authentication, Session Management & Security) — **Done (Ready for Phase 2B)**

---

## 1. Phase Tracker

| Phase | Name | Status | Summary |
|---|---|---|---|
| **0** | Environment Inspection & Project Planning | **Done** | Inspected workspace/tools; authored `PROJECT_SPEC.md`, `docs/*`, and `DEVELOPMENT_STATUS.md` |
| **1** | Foundation & Database | **Done** | Scaffolded `client/` & `server/`, layered Express app, live health & MySQL readiness endpoints, 24-table Prisma schema + applied SQL migration (`20261215000000_init`), Tailwind tokens & reusable UI primitives, header toast overlap fix, Postman collection, Vitest + Supertest tests |
| **2A** | Authentication, Session Management & Security | **Done** | Incremental `auth_refresh_tokens` migration, `initAdmin.js` CLI, `bcryptjs` 72-byte safe password policy, short-lived JWT access + rotating `HttpOnly` refresh cookies with reuse detection, double-submit CSRF, IP + account rate limiting, audit logging, split-screen login UI, protected/role-guarded routes, change-password flow, 25 automated tests, Postman auth suite |
| **2B** | Staff & Client Onboarding, Activation & Recovery | **Done (Pending Manual Acceptance)** | Schema/migration (`add_account_token_revocation`), Admin user provisioning (`STAFF`/`CLIENT`), activation (`/activate`), password recovery (`/forgot-password`, `/reset-password`), dev outbox, automated tests, Postman suite & docs complete |
| **3** | Services, Filings & Tasks | **Pending** | Service catalog, checklist templates, filing state machine + history, tasks & filing workspace |
| **4** | Document Lifecycle | **Pending** | Multer private storage, SHA-256 duplicate detection, request checklists, uploads, reviews, versioning |
| **5** | Automation, Calendar & Communication | **Pending** | `node-cron` recurring filings, FullCalendar, contextual comments/notes, notifications, evidence gate |
| **6** | Intelligence, Dashboards & Reporting | **Pending** | Readiness score, delay risk, bottleneck analytics, assignment suggestions, Recharts dashboards, CSV exports |
| **7** | UI/UX Refinement | **Pending** | Design token audit, Manrope/Inter polish, Client Portal simplification, responsive & a11y pass |
| **8** | Testing & Finalization | **Pending** | Full Vitest/Supertest suite, Postman collection verification, security audit, production build check |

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

## 4. Remaining Limitations & Blockers
- **Manual Browser Verification of `/admin` After Fix**: Automated React SSR regression tests (`8/8` passing) confirm `Button` (`asChild` + `Slottable`), `WorkspaceHomePage`, `WorkspaceShell`, `UnauthorizedPage`, and `ErrorBoundary` render cleanly without the Radix `Slot` error. Live authenticated browser testing at `/admin` awaits user sign-in with the initialized Admin credentials.
- **Phase 2B Scope**: Staff/Client provisioning, `/activate`, `/forgot-password`, and `/reset-password` remain pending for Phase 2B.
- **Carry-Forward Advisories**: `zod@3.25.76` (`GHSA-mrhx-c7xc-m3w5`) and `react-router-dom@6.30.6` (`GHSA-x8j4-g9rr-8j87`, `GHSA-wrjc-x8rr-h8h6`, `GHSA-7m2v-44vx-v55w`, `GHSA-337j-9hxr-rhxg`) remain on current major versions with application-layer mitigations (`100kb` JSON limit, strict Zod bounds, exact redirect allowlist) until approved major upgrades.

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
