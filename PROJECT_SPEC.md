# PROJECT SPECIFICATION: Digital Document and Filing Tracking System for CA Firms

## 1. Executive Summary
### 1.1 Project Title
**Digital Document and Filing Tracking System for CA Firms**

### 1.2 Problem Statement
Chartered Accountancy (CA) firms currently manage client documents, GST filings, income tax records, ROC compliance, and internal work assignments using fragmented manual tools such as Excel spreadsheets, physical files, WhatsApp messages, and email threads. This lack of centralization leads to:
- Misplaced or unverified client documents
- Missed internal or statutory filing deadlines
- Duplicate data entry and redundant filing creation
- Communication gaps between Partners/CAs, Staff, and Clients
- Lack of workload visibility and accountability
- Filing delays, bottlenecks, and preventable human errors

### 1.3 Product Objective
Build a centralized, secure, production-grade CA firm operations workspace that manages clients, staff assignments, document collection and verification, filing lifecycles, statutory and internal deadlines, recurring compliance schedules, notifications, analytics, and immutable audit trails. Every operational workflow must solve genuine CA firm business problems backed by real relational persistence and strict role/ownership authorization.

---

## 2. Scope & Boundaries
### 2.1 In-Scope
- **Single-Firm Multi-User Architecture**: One CA firm instance supporting multiple `ADMIN` (CA/Partner), `STAFF` (Articles/Executives/Managers), and `CLIENT` portal users.
- **360-Degree Client Management**: Entity profiles (Proprietorship, Partnership, LLP, Private Limited, Public Limited, HUF, Trust, Individual), PAN/GSTIN/TAN/CIN metadata, authorized client contacts/portal users, active services, filings, documents, tasks, and notes.
- **Staff & Workload Management**: Staff designations, capacities, client assignments (Primary/Secondary), task allocation, and workload analytics.
- **Configurable Services & Checklist Templates**: Firm-wide service catalog (e.g., GSTR-1, GSTR-3B, ITR, Tax Audit, TDS Return, ROC AOC-4/MGT-7) linked to reusable document checklist templates (mandatory vs. optional items).
- **Document Request & Verification Lifecycle**: Item-level requests, client portal uploads, staff offline-receipt uploads on behalf of clients, SHA-256 duplicate detection, version preservation, item-level review (`Accepted` / `Correction Required`), rejection reasons, and resubmission tracking.
- **Filing Lifecycle Management**: Enforced state machine (`Created` → `Awaiting Documents` → `Ready for Preparation` → `In Preparation` → `Under CA Review` → `Ready to File` → `Filed` → `Completed`), plus controlled `On Hold`, `Correction Required`, and `Cancelled` transitions.
- **External Filing Evidence Tracking**: Recording Acknowledgement/ARN/SRN/Challan numbers, filing date, portal reference, and attached acknowledgement receipt files as a mandatory precondition before moving a filing to `Completed`.
- **Tasks & Deadlines**: Filing-linked and standalone tasks, internal due dates vs. statutory due dates, and FullCalendar compliance views.
- **Recurring Compliance Automation**: Automated generation of recurring filings via `node-cron` with transaction-safe duplicate prevention (`clientServiceId` + `filingPeriodKey`).
- **Contextual Collaboration & Notifications**: Filing/document comments, staff-only internal notes, and persistent in-app notifications.
- **Operational Intelligence**: Rule-based Filing Readiness Score, Delay Risk Detection, Bottleneck Analytics, and Advisory Staff Assignment Assistance.
- **Role-Specific Dashboards, Reports & Exports**: Real-time metrics, Recharts visualizations, and CSV/JSON operational exports.
- **Security & Audit Trail**: HttpOnly JWT cookies + revocable DB sessions, CSRF protection, rate limiting, private UUID-keyed file storage, and append-only audit logs.

### 2.2 Explicit Exclusions
- **No Government Portal Integration**: The system does **not** connect to, automate, scrape, or simulate submissions to GSTN, Income Tax e-Filing, MCA, TRACES, or any external government API. All government filings occur externally; this system tracks preparation, review, and verified submission/acknowledgement evidence.
- **No Multi-Tenant Firm Billing/SaaS Onboarding**: Scoped to a single CA firm without public self-registration for firm admins or staff.
- **No TypeScript / NoSQL**: Strictly JavaScript (ESM/CJS consistently per layer) + MySQL 8 + Prisma ORM.

---

## 3. User Roles & Onboarding Model
### 3.1 Roles
1. **`ADMIN` (CA / Partner)**:
   - Full system governance: manage clients, staff, services, checklist templates, client-service enrollments, staff assignments, filings, document requests, deadlines, approvals (`Under CA Review` → `Ready to File` / `Completed`), analytics, exports, and audit logs.
2. **`STAFF` (Manager / Executive / Article)**:
   - Scoped strictly to authorized assigned clients (via active `ClientAssignment` or explicitly assigned `Task` / `Filing` ownership).
   - Can request documents, review submitted items, upload offline client documents on behalf of assigned clients, prepare filings, manage tasks, add internal notes/comments, and record filing submission evidence when authorized.
   - Cannot access unassigned clients, cannot manage firm-wide staff accounts/roles, and cannot perform CA-only approval transitions unless explicitly permitted by role policy.
3. **`CLIENT` (Authorized Client Representative)**:
   - Scoped strictly to their own linked `Client` record(s) via `ClientUser`.
   - Simplified, action-oriented portal: view pending document requests, upload requested files, view rejection reasons and resubmit corrected versions, track filing progress, read client-visible comments, and download permitted filing acknowledgements.
   - Never sees internal staff notes, other clients' data, staff workload metrics, or internal audit logs.

### 3.2 Bootstrap & Account Lifecycle
- **No Public Registration**: Public signup endpoints for `ADMIN` or `STAFF` are prohibited.
- **One-Time Admin Setup CLI**: First `ADMIN` account is initialized via a secure setup script (`server/src/scripts/initAdmin.js`) reading `ADMIN_INIT_EMAIL`, `ADMIN_INIT_NAME`, and `ADMIN_INIT_PASSWORD` (or interactive secure prompt) from environment variables, refusing to run if an `ADMIN` already exists.
- **Admin-Provisioned Accounts**: `ADMIN` creates `STAFF` and `CLIENT` user accounts in `PENDING_ACTIVATION` status and issues a time-limited, single-use hashed activation token (`AccountToken`).
- **Password & Session Security**: `bcrypt` hashing (cost factor 12), password reset tokens (hashed at rest, expiring), HttpOnly/SameSite cookies, and DB-backed `AuthSession` records supporting immediate logout and session revocation.

---

## 4. Core Functional Modules (14 Modules)
1. **Authentication & Account Management**: Login, logout, session revocation, account activation, password change/reset, and current-user profile.
2. **Client Management (360° Profile)**: Client directory, entity/tax identifiers, status management, linked `ClientUser` contacts, active services, assignments, documents, filings, and timeline.
3. **Staff Management & Workload**: Staff profiles, designations, active capacity targets, client assignments, active filing/task load breakdown.
4. **Services & Checklist Templates**: Master service definitions, default statutory recurrence rules, reusable document checklist templates with ordered mandatory/optional items, and client-service subscriptions.
5. **Secure Document Management**: Private local storage outside webroot, MIME/extension/size validation, SHA-256 content hashing for exact duplicate detection, metadata indexing, and authorized streaming downloads.
6. **Document Requests & Item-Level Verification**: Checklist-driven requests per filing or standalone, per-item lifecycle (`Requested` → `Submitted` → `Under Review` → `Accepted` / `Correction Required` → `Resubmitted` → `Accepted`), version history, rejection reasons, and staff-assisted offline uploads.
7. **Filing Lifecycle Management**: End-to-end filing records per client service and period, backend-enforced state machine, immutable `FilingStatusHistory`, evidence gating for completion, and hold/cancel/reopen controls.
8. **Task Management & Assignments**: Actionable tasks linked to filings or clients, priorities, due dates, status tracking (`TODO`, `IN_PROGRESS`, `BLOCKED`, `DONE`), and assignee management.
9. **Compliance Calendar**: Unified view of internal target dates, statutory due dates, and task due dates via FullCalendar with role-scoped filtering.
10. **Recurring Filing Generation**: Scheduled `node-cron` engine + manual admin trigger that evaluates active `RecurrenceRule` records, creates upcoming period filings and initial document requests idempotently, and prevents duplicates via unique `(clientServiceId, filingPeriodKey)` constraints.
11. **Comments, Internal Notes & Notifications**: Threaded contextual comments (`CLIENT_VISIBLE` vs. `INTERNAL_ONLY`) on filings/document requests, plus persistent in-app notifications triggered by assignments, rejections, status changes, and approaching deadlines.
12. **Operational Intelligence**:
    - **Filing Readiness Score (0–100)**: Deterministic weighted calculation from mandatory checklist completion, optional checklist completion, open blockers/tasks, and review status.
    - **Delay Risk Detection**: Flags `LOW`, `MEDIUM`, `HIGH`, `CRITICAL` risk based on readiness score vs. days remaining to internal/statutory deadline.
    - **Bottleneck Analytics**: Time-in-stage aggregation from `FilingStatusHistory` and pending review queues.
    - **Assignment Assistance**: Suggests eligible staff ranked by current active workload and existing client familiarity.
13. **Role-Specific Dashboards, Reports & Exports**: Action-oriented home views for `ADMIN`, `STAFF`, and `CLIENT`; Recharts analytics; CSV/JSON exports for filings, deadlines, and client compliance summaries.
14. **Audit Trail & Security**: Append-only `AuditLog` capturing actor, role, action, entity type/id, IP/user-agent, and safe before/after metadata diffs without logging secrets or document file contents.

---

## 5. Technology Stack & Compatibility Standards
| Layer | Technology | Target Compatible Version Range | Notes |
|---|---|---|---|
| Runtime | Node.js | `v26.12.0` (verified installed) | Native addon compatibility (`bcrypt`) to be verified in Phase 1; fallback plan documented if build tools absent |
| Frontend Build | React + Vite (JavaScript) | `react@^18.3.1`, `vite@^6.0.0` | React 18.3 chosen for clean peer compatibility with Recharts v2 & FullCalendar v6 |
| Styling & UI | Tailwind CSS + shadcn/ui (JS) + Lucide + Sonner | `tailwindcss@^3.4.17`, `lucide-react@^0.468.0`, `sonner@^1.7.0` | Tailwind 3.4 ensures zero CSS-layer conflicts with FullCalendar & Radix primitives |
| Routing & State | React Router + TanStack Query + Axios | `react-router-dom@^6.28.0`, `@tanstack/react-query@^5.62.0`, `axios@^1.7.9` | Centralized Axios instance with `withCredentials: true` and CSRF header injection |
| Forms & Validation | React Hook Form + Zod | `react-hook-form@^7.54.0`, `zod@^3.24.0`, `@hookform/resolvers@^3.9.0` | Shared validation conventions matching backend Zod schemas |
| Visualization & Calendar | Recharts + FullCalendar | `recharts@^2.15.0`, `@fullcalendar/react@^6.1.15` | `@fullcalendar/daygrid`, `@fullcalendar/timegrid`, `@fullcalendar/list` |
| Backend Framework | Node.js + Express.js | `express@^4.21.2` | Layered MVC/Service/Repository pattern with centralized error middleware |
| Database & ORM | MySQL 8.0 + Prisma ORM | MySQL `8.0.45` (installed), `prisma@^6.6.0`, `@prisma/client@^6.6.0` | Prisma 6 selected for mature MySQL 8 support and JS compatibility |
| Auth & Security | `jsonwebtoken`, `bcryptjs`, `cookie-parser`, `helmet`, `cors`, `express-rate-limit` | `bcryptjs@^2.4.3`, `jsonwebtoken@^9.0.2` | `bcryptjs` selected over native `bcrypt` for zero-compile Node v26.12.0 Windows compatibility; strict HttpOnly cookies + CSRF + Zod |
| Files & Hashing | `multer`, Node `crypto` (SHA-256) | `multer@^2.0.0` | Upgraded from deprecated Multer 1.x to 2.x; private disk storage under `server/storage/` using UUID filenames |
| Scheduler | `node-cron` | `node-cron@^3.0.3` | Recurring filing generator + deadline reminder notifications |
| Testing | Vitest, Supertest, Postman | `vitest@^2.1.8`, `supertest@^7.0.0` | Automated unit/integration tests + Postman collection in `postman/` |

---

## 6. Engineering & Quality Mandates
- **Real Data Only**: Zero hardcoded business records, zero fake stats, zero mock API responses in production flows.
- **Optional Explicit Dev Seed**: Any demonstration dataset must live strictly in an explicit, opt-in development seed script (`server/prisma/seed.js`) clearly separated from production bootstrap (`initAdmin.js`).
- **Transaction Safety**: Multi-step writes (e.g., filing transition + status history + notification + audit log; document upload + version + item status update) must execute inside `prisma.$transaction`.
- **Fail-Closed Authorization**: Every endpoint enforces authentication, role check, and record ownership/assignment verification on the server.
- **No Incomplete UI Exposure**: Navigation only exposes implemented, wired routes.
- **Database Integrity**: Never drop or reset databases without explicit user approval. Version-controlled Prisma migrations only.

---

## 7. Phased Implementation Roadmap
1. **Phase 1 — Foundation & Database**: Repository scaffolding (`client/`, `server/`, `storage/`, `docs/`, `tests/`, `postman/`), `.gitignore`, env templates, Express app shell, Prisma schema, initial MySQL migration, health endpoint, and test harness verification.
2. **Phase 2 — Authentication, Client & Staff Onboarding**: One-time Admin CLI setup, auth endpoints (login/logout/me/session revocation/activation/password reset), CSRF & rate limiting, Admin CRUD for Staff & Clients, ClientUser linking, ClientAssignment, and role-based layouts.
3. **Phase 3 — Services, Filings & Tasks**: Service catalog, checklist templates, client-service enrollment, filing creation, backend state machine with transition rules & history, task CRUD, and filing workspace UI.
4. **Phase 4 — Document Lifecycle**: Multer private storage, SHA-256 duplicate detection, document requests & item checklists, client upload/resubmission, staff offline upload, item review (`Accepted`/`Correction Required`), version history, and authorized file streaming.
5. **Phase 5 — Automation, Calendar & Communication**: `node-cron` recurring filing generator + duplicate prevention, FullCalendar compliance calendar, filing comments & internal notes, persistent notifications, and filing evidence/acknowledgement gate for `Completed`.
6. **Phase 6 — Intelligence, Dashboards & Reporting**: Readiness score engine, delay risk detector, bottleneck analytics, staff assignment suggestions, role-specific dashboards with Recharts, and CSV/JSON reports.
7. **Phase 7 — UI/UX Refinement**: Design token audit, Manrope/Inter typography polish, responsive sidebar/drawer behavior, Client Portal action-first simplification, empty/loading/error state consistency, and accessibility review.
8. **Phase 8 — Testing & Finalization**: Comprehensive Vitest + Supertest integration suite, Postman collection & environment verification, security audit checklist, production build checks, and final documentation sign-off.

### 7.1 Implementation Subphase Alignment Note
To keep milestones granular during execution, **Phase 0** tracks initial environment inspection/planning and original **Phases 2–3** map into tracked subphases in [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) without renumbering Phases 4–8 or introducing a Phase 2C:
- **Phase 0**: Environment Inspection & Project Planning
- **Phase 1**: Foundation & Database
- **Original Phase 2** → Executed as **Phase 2A** (Authentication & Security), **Phase 2B** (User Provisioning, Activation & Recovery), and **Phase 3A** (Client Management, Staff Assignment & Access Control)
- **Original Phase 3** → Tracked as **Phase 3B** (Services, Checklists, Filings & Tasks)
- **Phases 4–8**: Unchanged (`4. Document Lifecycle`, `5. Automation, Calendar & Communication`, `6. Intelligence, Dashboards & Reporting`, `7. UI/UX Refinement`, `8. Testing & Finalization`)

*(Note: Optional demo seed script `server/prisma/seed.js` referenced in Section 6 has not been created yet.)*
