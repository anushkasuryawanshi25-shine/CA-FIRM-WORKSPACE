# System Architecture (`docs/ARCHITECTURE.md`)

## 1. Architectural Pattern
The system follows a clean, decoupled **Client–Server Layered Architecture** within a single Git repository:
- **`client/`**: React 18 + Vite JavaScript Single-Page Application (SPA) using Tailwind CSS, selective shadcn/ui primitives, TanStack Query for server-state caching, React Router for role-guarded routing, and Axios for credentialed API requests.
- **`server/`**: Node.js + Express.js REST API structured into **Routes → Middleware → Controllers → Services → Prisma Data Access**, with dedicated background job runners (`node-cron`) and private local file storage (`server/storage/`).
- **Database**: MySQL 8.0 managed exclusively through Prisma ORM (`prisma/schema.prisma`) and version-controlled SQL migrations (`prisma/migrations/`).

---

## 2. Target Repository Structure
```text
ca-firm-workspace/
├── .gitignore
├── README.md
├── PROJECT_SPEC.md
├── DEVELOPMENT_STATUS.md
├── docs/
│   ├── ARCHITECTURE.md
│   ├── DATABASE_DESIGN.md
│   ├── API_CONTRACT.md
│   ├── UI_DESIGN_SYSTEM.md
│   └── WORKFLOWS.md
├── postman/
│   ├── ca-firm-api.postman_collection.json
│   └── ca-firm-local.postman_environment.json
├── client/
│   ├── package.json
│   ├── vite.config.js
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   ├── index.html
│   └── src/
│       ├── main.jsx
│       ├── App.jsx
│       ├── api/                  # Axios client, interceptors, endpoint modules & cross-module invalidation helpers (`invalidation.js`)
│       ├── components/           # Shared UI primitives (ui/), tables, badges, modals
│       ├── layouts/              # WorkspaceShell (Admin/Staff), ClientShell (with mobile drawer toggle), AuthLayout
│   │   └── features/             # Domain feature components & route views (implemented through Phase 4A)
│   │       ├── auth/
│   │       ├── clients/
│   │       ├── clientServices/   # Phase 3B Batch 2: Enrollments, checklists, recurrence & portal views
│   │       ├── documentRequests/ # Phase 4A: Staff authoring, checklist snapshots, Admin monitor/reassign & Client Portal requests
│   │       ├── filings/          # Phase 3B Batch 3/5: Filing directory, details, state machine, timeline, portal & FilingTaskAdvisory
│   │       ├── services/         # Phase 3B Batch 1: Service catalog, checklists & shared filter hooks
│   │       ├── staff/
│   │       ├── tasks/            # Phase 3B Batch 4/5: Task directory, details, timeline, dialogs, FilingTasksSection & ClientTasksSection
│   │       ├── users/
│   │       ├── workspace/
│   │       ├── system/
│   │       ├── documents/        # Planned (Phase 4B–4C: upload, versions, reviews, downloads)
│   │       ├── calendar/         # Planned (Phase 5)
│   │       ├── notifications/    # Planned (Phase 5)
│   │       ├── analytics/        # Planned (Phase 6)
│   │       └── audit/            # Planned (Phase 6)
│   │   ├── routes/               # ProtectedRoute, RoleRoute, AuthGuards
│   │   └── lib/                  # Formatting, redirect allowlist, utils
│   └── tests/                    # Vitest SSR, reducer & JSDOM focus/layout/integration regression suites
└── server/
    ├── package.json
    ├── .env.example
    ├── prisma/
    │   ├── schema.prisma         # 25 Prisma models (22 active through Phase 4BCD; 3 schema-ready for Phases 5–6)
    │   ├── migrations/           # 8 applied MySQL migrations
    │   └── seed.js               # Planned optional dev seed (not yet created)
    ├── storage/                  # Private uploaded files directory (gitignored except .gitkeep; active in Phase 4+)
    │   ├── documents/
    │   ├── acknowledgements/
    │   └── tmp/                  # Staging folder for pre-validated Multer temp uploads (cleaned atomically)
    ├── src/
    │   ├── index.js              # Server startup, DB check, graceful shutdown (cron planned Phase 5)
    │   ├── app.js                # Express app factory (exported for Supertest)
    │   ├── config/               # Env validation (Zod), Prisma singleton, cors, storage path/symlink helpers
    │   ├── middleware/           # Implemented: auth, authorize, csrf, validate, rateLimit, upload, errorHandler
    │   ├── services/             # Implemented: fileValidation.service.js, storage.service.js
    │   ├── utils/                # Implemented: AppError, asyncHandler, apiResponse, password, tokens, prismaErrors
    │   ├── jobs/                 # Planned Phase 5 node-cron scheduler (directory not yet created)
    │   ├── scripts/              # Implemented: initAdmin.js, recoverAdminPassword.js, cliPrompts.js
    │   └── modules/              # Domain-driven backend modules
    │       ├── health/           # Phase 1: Liveness & live MySQL readiness
    │       ├── auth/             # Phase 2A/2B: Login, refresh, logout, activation, password recovery
    │       ├── users/            # Phase 2B/3B-5: Admin provisioning/status, hasPassword checks & Pending restore
    │       ├── clients/          # Phase 3A/3B-5: Client CRUD, portal linking, staff assignments & access guard
    │       ├── staff/            # Phase 3A/3B-5: Staff directory, profile editing & active assignment scoping
    │       ├── services/         # Phase 3B Batch 1/5: Service catalog CRUD, staff read-only & scoped counts
    │       ├── checklists/       # Phase 3B Batch 1/5: Checklist templates, items CRUD, ordering, defaults & deactivated-service metadata edits
    │       ├── clientServices/   # Phase 3B Batch 2/5: Client-service enrollment, checklists & recurrence rules
    │       ├── filings/          # Phase 3B Batch 3/5 & 4D: Filings, canonical periods, metadata edits, state machine, reopen & advisories
    │       ├── tasks/            # Phase 3B Batch 4/5: Standalone & filing-linked tasks, transitions, locks & history
    │       ├── documentRequests/ # Phase 4A & 4BCD: Requests, snapshots, ownership sync, auto/explicit completion & waivers
    │       ├── documents/        # Phase 4BCD: Pre-authorized uploads, magic-byte/SHA-256 validation, reviews, vault & streaming downloads
    │       ├── calendar/         # Planned (Phase 5)
    │       ├── comments/         # Planned (Phase 5)
    │       ├── notifications/    # Phase 2B partial: delivery.service.js only (in-app DB notifications planned Phase 5)
    │       ├── analytics/        # Planned (Phase 6)
    │       └── audit/            # Phase 2A–3B: Audit trail writer (standalone /audit-logs API planned Phase 6)
    └── tests/                    # Vitest + Supertest unit/mocked-Prisma integration & isolated live-MySQL suites
        ├── unit/
        ├── integration/
        └── mysql/
```

---

## 3. Backend Module Boundaries
Each module under `server/src/modules/<domain>/` follows strict separation of concerns:
1. **`*.routes.js`**: Declares Express routes and attaches ordered middleware (`requireAuth`, `requireRole`, `validate(schema)`, `upload`, `rateLimiter`).
2. **`*.validation.js`**: Zod schemas for `body`, `params`, and `query` validation.
3. **`*.controller.js`**: Thin HTTP adapters extracting validated inputs and `req.user`, calling the service layer, and returning standardized JSON responses.
4. **`*.service.js`**: Business rules, state machine validation, ownership/assignment verification, Prisma `$transaction` orchestration, notification dispatch, and audit log emission.

Cross-module dependencies flow strictly through service exports (never directly importing another module's controller or bypassing authorization checks).

---

## 4. Security Architecture
### 4.1 Authentication & Session Revocation
- **Access & Refresh Session Model**: On login, the server creates an `AuthSession` row and an `AuthRefreshToken` row (storing only the SHA-256 hash of the 48-byte random refresh token) in MySQL.
  - Access JWT (`ca_auth_token` `HttpOnly` cookie, default `15m`) contains `{ sub, role, sid, jti, type: 'access' }` signed with `HS256`, `iss`, and `aud`.
  - Refresh token (`ca_refresh_token` `HttpOnly` cookie, scoped to `path: '/api/v1/auth'`, default `7d`) rotates atomically on `/api/v1/auth/refresh` using `updateMany({ where: { id, usedAt: null, revokedAt: null } })`. Presenting an already-used or revoked refresh token immediately revokes the entire `AuthSession` and logs `REFRESH_TOKEN_REUSE_DETECTED`.
- **Verification**: Every protected request validates the JWT signature, algorithm, issuer, audience, `AuthSession` (`revokedAt IS NULL`, `expiresAt > NOW()`, `jti === payload.jti`), and `user.status === 'ACTIVE'`.
- **Revocation**: Logout marks `AuthSession.revokedAt = NOW()`. Password changes or account deactivation revoke all active sessions for that user immediately.

### 4.2 CSRF Protection
- State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`), including authentication flows (`/login`, `/refresh`, `/logout`, `/change-password`), are protected via **Double-Submit Cookie + Custom Header + Origin Check**:
  - Server issues a non-HttpOnly `ca_csrf_token` cookie via `GET /api/v1/auth/csrf-token` (and refreshes it on login/refresh).
  - Axios automatically ensures `ca_csrf_token` exists before mutating requests and sends it in `X-CSRF-Token`.
  - `csrfProtection` verifies constant-time equality (`crypto.timingSafeEqual`) between cookie and header and checks `Origin` against `env.allowedOrigins`.

### 4.3 Authorization (RBAC + Record-Level Ownership)
Every endpoint enforces two layers:
1. **Role Guard (`requireRole([...])`)**: Coarse-grained role check (`ADMIN`, `STAFF`, `CLIENT`).
2. **Scope Guard (Service / Middleware)**:
   - `ADMIN`: Firm-wide access.
   - `STAFF`: Verified against active `ClientAssignment` (`clientId`, `staffProfileId`, `isActive: true`) and/or current `Filing.assignedStaffId` / `Task` ownership rules (for tasks, non-responsible assigned staff can read accessible client tasks, while edits/transitions require current responsibility and `STAFF` cancellation requires both `createdById === actor.id` and `assignedToId === staffProfile.id`). Unassigned, inactive-client, or missing entity IDs return a uniform `403 Forbidden` to prevent existence oracles (`ADMIN` retains `404` for nonexistent IDs).
   - `CLIENT`: Verified against `ClientUser` (`clientId`, `userId`, `isActive: true`). Internal operational modules such as `/api/v1/tasks*`, `/api/v1/filings/:id/tasks`, `/api/v1/clients/:id/tasks`, `/api/v1/services*`, `/api/v1/checklists*`, `/api/v1/client-services` (global), `/api/v1/staff*`, and `/api/v1/document-requests/:id/history` (plus routine/Admin document request mutations) are blocked (`403`), missing/unlinked IDs return `403` cleanly, and portal DTOs strip confidential metadata (`notes`, `internalSummary`, `assignedStaff*`, `checklistTemplate*`, `createdBy*`, internal history reasons). Cross-module transactional locks follow a deterministic top-down hierarchy (`Client -> Service -> ChecklistTemplate -> ClientService -> sorted Users -> sorted StaffProfiles -> ClientAssignments -> Filing -> Task / DocumentRequest -> RequestItem`, omitting `Service`/`ClientService` intentionally inside `documentRequests` transactions where those tables are untouched) paired with strict transient MySQL lock error handling (`P2034` and MySQL `1213`/`1205`) — reducing lock inversions without claiming deadlocks are impossible.

### 4.4 File Upload & Storage Isolation
- **Private Storage**: Uploaded documents and filing acknowledgements are stored in `server/storage/documents/` and `server/storage/acknowledgements/` using UUID-based filenames (e.g., `<uuid>.pdf`).
- **No Static Serving**: `server/storage/` is never mounted via `express.static`.
- **Upload Validation**:
  - Multer limits file size (e.g., 15 MB per file) and stores temporarily or streams to validated storage.
  - Whitelist extensions and MIME types (`.pdf`, `.jpg`, `.jpeg`, `.png`, `.xlsx`, `.xls`, `.csv`, `.docx`, `.doc`, `.txt`, `.zip` only if explicitly permitted—prefer disallowing `.zip`/executables by default unless required; disallow `.exe`, `.js`, `.html`, `.svg`, `.sh`, `.bat`, `.ps1`).
  - Magic-byte signature check for common types (`PDF`, `PNG`, `JPEG`, `OOXML`) to prevent MIME spoofing.
- **Duplicate Detection**: Compute `crypto.createHash('sha256')` on file bytes. Check existing active `DocumentVersion` records within the same `clientId` (and optionally same filing/item) to warn or flag exact duplicates while preventing accidental redundant storage or recording duplicate metadata safely.
- **Authorized Downloads**: `GET /api/v1/documents/:id/download` checks user authorization, reads `storageKey` from DB, sets `Content-Disposition: attachment; filename="..."` (sanitized filename) and `X-Content-Type-Options: nosniff`, and streams the file. Raw filesystem paths are never returned in API JSON responses.

### 4.5 Input Validation, Rate Limiting & Safe Errors
- **Helmet & CORS**: Strict `cors({ origin: ALLOWED_ORIGIN, credentials: true })`.
- **Rate Limiting**: Dedicated strict limiter on `/api/v1/auth/login`, `/api/v1/auth/refresh`, `/api/v1/auth/change-password`, `/api/v1/auth/activate`, `/api/v1/auth/forgot-password`, and `/api/v1/auth/reset-password`, alongside the general API limiter.
- **Delivery Boundary**: `notifications/delivery.service.js` dispatches via `nodemailer` when `EMAIL_PROVIDER=smtp` and SMTP settings are provided; in local development with `EMAIL_PROVIDER=none`, messages are buffered in an Admin-authenticated `/api/v1/dev/outbox` store (strictly disabled when `NODE_ENV=production` or `test`). Public recovery endpoints never return raw tokens or delivery links.
- **Safe Errors**: Central error handler strips stack traces, SQL errors, and internal paths in production; returns structured `{ success: false, error: { code, message, details? } }`.
- **Logging Hygiene**: Request logs redact `password`, `token`, `cookie`, and never log file buffers or sensitive client tax payloads.

---

## 5. Runtime & Compatibility Notes
- **Environment Check (Observed)**:
  - OS: Windows
  - Node.js: `v26.12.0`
  - npm: `11.20.0`
  - MySQL Client/Server: `MySQL 8.0.45` installed at `C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe`
- **Compatibility Watchpoints for Phase 1**:
  1. **`bcrypt` → `bcryptjs` on Node `v26.12.0` (Resolved)**: Native `bcrypt@5.1.1` requires `node-pre-gyp` / `node-gyp` install scripts blocked by default in `npm 11.20.0` and lacks guaranteed prebuilds for Node 26. Switched to `bcryptjs@^2.4.3` (pure JS, standard `$2a$`/`$2b$` hashes, zero native build friction). Also upgraded `multer` from `1.4.5-lts.2` to `^2.0.0` to resolve security deprecation warnings.
  2. **`npm 11.20.0` `allowScripts` Policy (Resolved)**: `npm 11.x` gates package install scripts. On fresh setups, Prisma (`@prisma/client`, `@prisma/engines`, `prisma`) and `esbuild` install scripts must be approved (`npm install-scripts approve ...`), already configured in `server/package.json` and `client/package.json`.
  2. **Express Async Handling**: Use Express `4.21.x` with an explicit `asyncHandler` wrapper so rejected promises always reach the centralized error middleware.
  3. **React 18.3 + Recharts 2 + FullCalendar 6**: Pin React `18.3.x` in `client/package.json` to ensure clean peer-dependency resolution with `recharts@2.x`, `@fullcalendar/react@6.x`, and Radix UI primitives.
  4. **Tailwind CSS v3.4**: Use Tailwind `3.4.x` with `postcss` and `autoprefixer` for deterministic styling alongside FullCalendar CSS and shadcn/ui JS components.
  5. **Module Format**: Use ESM (`"type": "module"`) cleanly in both `client/` and `server/` (with standard `import`/`export` syntax and `.js` extensions where needed), OR CommonJS in `server/` and ESM in `client/`. **Decision**: Use **ESM (`"type": "module"`)** in `client/` (required by Vite) and **ESM (`"type": "module"`)** in `server/` (fully supported by Node 26, Express 4, Prisma 6, Vitest) so JavaScript syntax is uniform across the entire codebase.
