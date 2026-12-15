# Development Status (`DEVELOPMENT_STATUS.md`)

**Project**: Digital Document and Filing Tracking System for CA Firms
**Last Updated**: 2026-12-15
**Current Phase**: Phase 1 (Foundation & Database) — **Done (Ready for Phase 2)**

---

## 1. Phase Tracker

| Phase | Name | Status | Summary |
|---|---|---|---|
| **0** | Environment Inspection & Project Planning | **Done** | Inspected workspace/tools; authored `PROJECT_SPEC.md`, `docs/*`, and `DEVELOPMENT_STATUS.md` |
| **1** | Foundation & Database | **Done** | Scaffolded `client/` & `server/`, layered Express app, live health & MySQL readiness endpoints, 24-table Prisma schema + applied SQL migration (`20261215000000_init`), Tailwind tokens & reusable UI primitives, header toast overlap fix, Postman collection, Vitest + Supertest tests |
| **2** | Authentication, Client & Staff Onboarding | **Pending** | `initAdmin.js`, cookie JWT + session revocation, CSRF, activation tokens, Staff/Client CRUD & assignments |
| **3** | Services, Filings & Tasks | **Pending** | Service catalog, checklist templates, filing state machine + history, tasks & filing workspace |
| **4** | Document Lifecycle | **Pending** | Multer private storage, SHA-256 duplicate detection, request checklists, uploads, reviews, versioning |
| **5** | Automation, Calendar & Communication | **Pending** | `node-cron` recurring filings, FullCalendar, contextual comments/notes, notifications, evidence gate |
| **6** | Intelligence, Dashboards & Reporting | **Pending** | Readiness score, delay risk, bottleneck analytics, assignment suggestions, Recharts dashboards, CSV exports |
| **7** | UI/UX Refinement | **Pending** | Design token audit, Manrope/Inter polish, Client Portal simplification, responsive & a11y pass |
| **8** | Testing & Finalization | **Pending** | Full Vitest/Supertest suite, Postman collection verification, security audit, production build check |

---

## 2. Phase 1 Deliverables Completed
- **Repository & Git Isolation**: `.gitignore`, root `package.json`, `README.md`, `server/.env.example`, `client/.env.example`, private `server/storage/documents/.gitkeep` & `server/storage/acknowledgements/.gitkeep`. Verified `.env` files, `node_modules/`, `client/dist/`, and `server/storage/*` contents are gitignored and untracked.
- **Backend Foundation (`server/`)**:
  - Layered structure: `src/config/{env,prisma,cors}.js`, `src/utils/{AppError,asyncHandler,apiResponse}.js`, `src/middleware/{validate,errorHandler}.js`, `src/modules/health/*`, `src/app.js`, `src/index.js`.
  - Security & hygiene: Helmet, restricted CORS (`http://localhost:5173`), 1 MB JSON/URL-encoded body limit, signed cookie parser, safe error responses, relative `server/.env` loading, production secret/DB enforcement, and MySQL credential redaction on readiness failure messages.
  - Endpoints: `GET /api/v1/health` and `GET /api/v1/health/ready` (`/db`).
- **Database Schema & Applied Migration (`server/prisma/`)**:
  - `schema.prisma` validated cleanly from `server/` (`npx prisma validate`).
  - Applied migration `20261215000000_init` to dedicated MySQL `8.0.45` database `ca_firm_workspace`.
  - Verified live schema in MySQL: `25` tables (`_prisma_migrations` + 24 application tables), `53` foreign key constraints, `16` unique constraints, and `105` indexes.
- **Frontend Foundation (`client/`)**:
  - React `18.3.1` + Vite `6.4.6` + Tailwind CSS `3.4.17` (`Manrope` & `Inter` fonts, design tokens).
  - Axios (`withCredentials: true` + CSRF header interceptor), TanStack Query, React Router, Sonner toaster (offset `top: 68px` / `right: 20px` so toasts never overlap the `h-14` sticky header).
  - Reusable UI components (`Button`, `Input`/`Label`/`FormField`, `Card`, `StatusBadge`, `Table`, `Dialog`, `Skeleton`/`LoadingState`/`EmptyState`/`ErrorState`), `WorkspaceShell`, and `SystemStatusPage`.
- **Postman**: `postman/ca-firm-api.postman_collection.json` and `postman/ca-firm-local.postman_environment.json`.

---

## 3. Compatibility & Audit Resolutions (Phase 1)
1. **`bcrypt` → `bcryptjs` on Node `v26.12.0`**: Replaced native `bcrypt@5.1.1` with `bcryptjs@^2.4.3` to avoid native `node-gyp` build issues on Windows / Node 26.
2. **`multer` Security Upgrade**: Upgraded `multer` from `1.4.5-lts.2` to `^2.0.0`.
3. **`npm 11.20.0` `allowScripts` Policy**: Approved `@prisma/client`, `@prisma/engines`, `prisma`, and `esbuild` install scripts.
4. **Header Toast Overlap Fix**: Updated `<Toaster>` in `client/src/App.jsx` with `offset={{ top: 68, right: 20 }}` and `mobileOffset={{ top: 64, right: 12 }}` plus `truncate`/`shrink-0` alignment in `WorkspaceShell.jsx` so notifications appear cleanly below the top-right `Environment` badge.
5. **Env Loading & Secret Hardening**: Updated `server/src/config/env.js` to resolve `server/.env` relative to file path, fail fast in `production` if `DATABASE_URL` or strong non-placeholder `JWT_SECRET`/`COOKIE_SECRET` are missing, and sanitize MySQL URIs in `health.service.js` error messages.

---

## 4. Verification Results (Phase 1 Final Quality Gate — 2026-12-15)
- **Automated Tests (`Vitest` + `Supertest`)**: Executed `npm --prefix server test` → **Passed** (`2` files, `7/7` tests passed: `validate.test.js` 2/2, `health.test.js` 5/5 including mocked `$queryRaw` connected/unconfigured/URI-redaction tests).
- **Frontend Production Build**: Executed `npm --prefix client run build` → **Passed** (`vite v6.4.6`, 1758 modules, `dist/` built).
- **Prisma Validation & Migration Status (from `server/`)**:
  - `npx prisma validate` → **Passed** (`schema at prisma\schema.prisma is valid`).
  - `npx prisma migrate status` → **Passed** (`1 migration found`, `Database schema is up to date!`).
  - Note: `npx prisma generate` during audit hit a Windows `EPERM` rename lock on `query_engine-windows.dll.node` because the backend dev server was actively running (`uptimeSeconds: 108`); stop the backend before regenerating Prisma Client on Windows.
- **Live Backend & Database Readiness Probes**:
  - `GET http://localhost:5000/api/v1/health` → **HTTP 200** (`status: "ok"`, `service: "ca-firm-server"`).
  - `GET http://localhost:5000/api/v1/health/ready` → **HTTP 200** (`ready: true`, `database: "connected"`, `latencyMs: 30`).
- **Manual Verification Reported by User**:
  - Frontend running on port `5173` displaying live backend & MySQL status; Postman collection & environment imported and executed with `API Health (Liveness)` (`200`, `2/2` assertions) and `Database Readiness Check` (`200`, `2/2` assertions).

---

## 5. Pre-Phase-2 Dependency & Security Review (2026-12-15)
- **Node.js Runtime Compatibility**:
  - Installed `Node.js v26.12.0` is **Active LTS (Lithium)** (promoted October 2026, Active LTS until October 20, 2027, EOL April 30, 2029). All `server/` and `client/` dependency `engines` constraints (`>=18.18`, `>=20.0.0`, `>=22.0.0`) are satisfied. (`Node.js v24` Krypton is Maintenance LTS until April 30, 2028.)
- **Authentication, Session, File Handling & Security Runtime Packages**:
  - `express@4.22.3`, `helmet@8.3.1`, `cors@2.8.6`, `cookie-parser@1.4.7`, `bcryptjs@2.4.3`, `jsonwebtoken@9.0.3`, `express-rate-limit@7.5.1`, `multer@2.5.0`, `@prisma/client@6.19.3`, `axios@1.22.0` → **0 known vulnerabilities**.
- **Audit Findings & Risk Disposition** (No `npm audit fix --force` or unapproved major upgrades executed; `npm update --dry-run` confirmed all runtime packages are at latest compatible releases within caret ranges):
  1. **`zod@3.25.76` (`server` & `client` — High, `GHSA-mrhx-c7xc-m3w5`)**: Memory exhaustion on oversized constrained collections. No v3 patch; fix requires major upgrade to `zod@4.6.7`. **Mitigated** via `express.json({ limit: '1mb' })`, `express.urlencoded({ limit: '1mb' })`, and strict `.max()` bounds on Phase 2+ collection/string schemas.
  2. **`react-router-dom@6.30.6` / `react-router@6.30.6` (`client` — High `GHSA-x8j4-g9rr-8j87`, Moderate `GHSA-wrjc-x8rr-h8h6`, `GHSA-7m2v-44vx-v55w`, `GHSA-337j-9hxr-rhxg`)**: Latest v6 release; fixes require major upgrade to `react-router-dom@7.18.7`. SSR hydration advisory (`GHSA-337j-9hxr-rhxg`) does not apply (Vite SPA, no SSR); open-redirect vectors mitigated in Phase 2 by strict internal-path allowlisting (`/^\/[^/\\]/`) before `navigate()`; trailing-slash ReDoS is local client-tab only.
  3. **`node-cron@3.0.3` → `uuid@8.3.2` (`server` — Moderate, `GHSA-w5hq-g745-h8pq`)**: Affects `uuid` v3/v5/v6 when an undersized `buf` is passed; `node-cron` calls `uuid.v4()` without `buf` and is unused until Phase 5. Major upgrade `node-cron@4.6.0` deferred.
  4. **`prisma@6.19.3` → `@prisma/config@6.19.3` → `deepmerge-ts@7.1.5` & `effect@3.21.0` (`server` — High, `GHSA-ggr8-5vv4-36mx`, `GHSA-7589-6fvf-x4pw`)**: CLI-only (`devDependencies`, `devOptional: true` in lockfile), never executed by runtime Express code. Avoided `npm audit fix` downgrade to `prisma@6.12.0` to prevent CLI/Client version skew against `@prisma/client@6.19.3`.
  5. **`vitest@2.1.9` (`tinypool@1.1.1`, `vite@5.4.21`, `esbuild@0.21.5`, `@vitest/mocker@2.1.9`) & `nodemon@3.1.14` (`minimatch@10.2.6`) (`server` `devDependencies`)**: Local dev/test tools only (`vitest run`, no Vitest UI server exposed); zero production exposure.
- **Phase 2 Gate Verdict**: **No remaining advisory blocks Phase 2** under the documented mitigations. Optional coordinated major upgrades (`zod@4`, `react-router-dom@7`, `vitest@5`, `node-cron@4`) can be scheduled separately with explicit approval.
