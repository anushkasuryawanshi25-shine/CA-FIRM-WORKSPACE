# Development Status (`DEVELOPMENT_STATUS.md`)

**Project**: Digital Document and Filing Tracking System for CA Firms
**Last Updated**: 2026-12-15
**Current Phase**: Phase 0 (Planning & Environment Inspection) — **Completed**, Ready for Phase 1

---

## 1. Phase Tracker

| Phase | Name | Status | Summary |
|---|---|---|---|
| **0** | Environment Inspection & Project Planning | **Done** | Inspected workspace/tools; authored `PROJECT_SPEC.md`, `docs/*`, and `DEVELOPMENT_STATUS.md` |
| **1** | Foundation & Database | **Pending** | Monorepo scaffolding, Express + Vite shells, Prisma schema, MySQL migration, Vitest/Supertest setup |
| **2** | Authentication, Client & Staff Onboarding | **Pending** | `initAdmin.js`, cookie JWT + session revocation, CSRF, activation tokens, Staff/Client CRUD & assignments |
| **3** | Services, Filings & Tasks | **Pending** | Service catalog, checklist templates, filing state machine + history, tasks & filing workspace |
| **4** | Document Lifecycle | **Pending** | Multer private storage, SHA-256 duplicate detection, request checklists, uploads, reviews, versioning |
| **5** | Automation, Calendar & Communication | **Pending** | `node-cron` recurring filings, FullCalendar, contextual comments/notes, notifications, evidence gate |
| **6** | Intelligence, Dashboards & Reporting | **Pending** | Readiness score, delay risk, bottleneck analytics, assignment suggestions, Recharts dashboards, CSV exports |
| **7** | UI/UX Refinement | **Pending** | Design token audit, Manrope/Inter polish, Client Portal simplification, responsive & a11y pass |
| **8** | Testing & Finalization | **Pending** | Full Vitest/Supertest suite, Postman collection verification, security audit, production build check |

---

## 2. Environment Inspection Findings (Observed 2026-12-15)
- **Workspace**: `C:\Projects\ca-firm-workspace` — clean repository with `.git` initialized on `main` (no commits yet).
- **Node.js**: `v26.12.0`
- **npm**: `11.20.0` (Note: `pnpm` is not installed; use `npm` consistently).
- **Git**: `2.56.0.windows.2`
- **MySQL**: `mysql.exe Ver 8.0.45 for Win64` installed at `C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe`.
- **MySQL Connectivity Check**: `Test-NetConnection 127.0.0.1 -Port 3306` returned `False` inside the sandbox (and `Get-Service` is restricted inside the sandbox).

---

## 3. Identified Compatibility Issues & Prerequisites for Phase 1
1. **MySQL 8.0 Service & Database Prerequisite (Required before Phase 1 migration)**:
   - Confirm the Windows `MySQL80` (or equivalent) service is running on port `3306` outside the sandbox.
   - Provision a dedicated database (e.g., `ca_firm_db`) and database user with privileges to create/alter tables and shadow databases for `prisma migrate dev`.
   - Note: Sandbox commands block local network/loopback sockets (`TcpTestSucceeded: False`), so Prisma migrations and DB integration tests will need MySQL running on the host (and DB commands run with appropriate permission if blocked by sandbox).
2. **`bcrypt` Native Addon Compatibility on Node `v26.12.0`**:
   - Node `v26.12.0` is a bleeding-edge runtime. During Phase 1 `npm install`, verify whether `bcrypt` provides a prebuilt N-API binary or compiles cleanly on Windows. If `node-gyp` build tools are missing and `bcrypt` fails to install, switch cleanly to `bcryptjs` (or `@node-rs/bcrypt` if prebuilt) while keeping standard `$2b$` bcrypt hashes.
3. **Frontend Peer Dependency Alignment**:
   - Pin `react@^18.3.1` and `react-dom@^18.3.1` with `tailwindcss@^3.4.17` to ensure conflict-free compatibility with `recharts@^2.15.0`, `@fullcalendar/react@^6.1.15`, and `shadcn/ui` Radix primitives.
4. **JavaScript Module Consistency**:
   - Standardize both `client/` and `server/` on `"type": "module"` (ESM JavaScript) to avoid CJS/ESM friction with Vite, Vitest, and modern Express middleware.

---

## 4. Key Architectural Decisions Logged
- **Acyclic Schema Links**: Avoided circular FKs between `Service`↔`ChecklistTemplate` and `Document`↔`DocumentVersion` by placing `serviceId` + `isDefaultForService` on `ChecklistTemplate` and `isCurrent` + `UNIQUE(documentId, versionNumber)` on `DocumentVersion`.
- **Idempotent Recurring Filings**: Enforced at database level via `UNIQUE(clientServiceId, filingPeriodKey)` on `Filing` (allowing `NULL` `clientServiceId` for ad-hoc filings).
- **CA Sign-Off Gate**: Moving a filing from `UNDER_CA_REVIEW` → `READY_TO_FILE` and `FILED` → `COMPLETED` (with verified `FilingAcknowledgement`) is restricted to `ADMIN` (CA) by default.
- **Session Revocation**: Stateless JWT alone is insufficient; JWTs carry `sid`/`jti` verified against MySQL `AuthSession` on every request for immediate logout and password-reset revocation.

---

## 5. Completed Work Log
- Created `PROJECT_SPEC.md`
- Created `docs/ARCHITECTURE.md`
- Created `docs/DATABASE_DESIGN.md`
- Created `docs/API_CONTRACT.md`
- Created `docs/UI_DESIGN_SYSTEM.md`
- Created `docs/WORKFLOWS.md`
- Created `DEVELOPMENT_STATUS.md`

---

## 6. Next Up (Phase 1 Checklist)
- Verify MySQL 8.0 running and configure `server/.env` (`DATABASE_URL`, `JWT_SECRET`, `COOKIE_SECRET`, `CORS_ORIGIN`).
- Initialize `.gitignore`, `README.md`, `client/` (Vite + React + Tailwind + shadcn/ui base), and `server/` (Express + Prisma + Vitest/Supertest).
- Verify `bcrypt` installation on Node `v26.12.0`.
- Author complete `server/prisma/schema.prisma` and run initial Prisma migration (`init`).
- Implement `GET /api/v1/health` and verify client/server builds and initial test harness run.
