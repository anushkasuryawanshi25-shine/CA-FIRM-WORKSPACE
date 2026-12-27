# UI Design System (`docs/UI_DESIGN_SYSTEM.md`)

## 1. Visual Direction & Principles
- **Tone**: Crisp, high-trust financial/legal SaaS aesthetic tailored for Chartered Accountancy practices. Precision over decoration.
- **Anti-Patterns (Forbidden)**:
  - No heavy gradients, neon glows, or glassmorphism gimmicks.
  - No emoji icons in UI labels, buttons, or tables (use `lucide-react` exclusively).
  - No decorative charts without operational decisions behind them.
  - No crowded multi-widget layouts that obscure primary pending actions.

---

## 2. Design Tokens
### 2.1 Color Palette
| Token | Hex | Usage |
|---|---|---|
| `primary` | `#4F46E5` | Primary CTA buttons, active navigation indicators, key interactive focus rings |
| `primary-hover` | `#4338CA` | Primary button hover state |
| `navy` | `#0F172A` | Headings, high-contrast primary text |
| `sidebar` | `#111827` | Unified dark-navy navigation sidebar & split-screen login panel background (`#1E293B` hover, `#334155` divider) |
| `teal` | `#0D9488` | Secondary accent, verification badges, readiness highlights |
| `background` | `#F8FAFC` | Application canvas background |
| `surface` | `#FFFFFF` | Cards, tables, modals, drawers, inputs |
| `border` | `#CBD5E1` / `#E2E8F0` | Visible input/card borders (`#CBD5E1`) and subtle table dividers (`#E2E8F0`) |
| `muted-text` | `#475569` | Secondary labels, table captions, metadata timestamps (lifted for WCAG AA light-surface readability) |
| `body-text` | `#334155` | Standard body copy |
| `success` | `#047857` / `#16A34A` | Accepted documents, `Completed` / `Filed` states, low risk |
| `warning` | `#B45309` / `#D97706` | `Awaiting Documents`, `Under CA Review`, `Medium` delay risk, due soon |
| `danger` | `#DC2626` | `Correction Required`, overdue deadlines, `Critical` risk, destructive actions |

### 2.2 Typography
- **Unified Font Family**: `'Inter', system-ui, -apple-system, sans-serif` (weights `400`, `500`, `600`, `700`) across UI copy and headings (`main h1` / `main h2` tight tracking `-0.02em`).
- **Tabular Numerals**: `font-variant-numeric: tabular-nums` on all dates, counts, PAN/GSTIN identifiers, filing readiness scores, and table metrics.

| Scale | Font | Size / Line-Height | Weight | Usage |
|---|---|---|---|---|
| Page Title | Inter | `26px–29px` / `1.2` | `600–700` | Workspace & page headers (paired with compact `"Workspace Overview"` eyebrow where applicable) |
| Section Title | Inter | `18px–20px` / `26px` | `600` | Workspace bar & section headers |
| Card Title | Inter | `15px–16px` / `22px` | `600` | Panel & table headings |
| Body | Inter | `14px–15px` / `20px` | `400` | Standard paragraphs, descriptions |
| Compact / Table | Inter | `13px–14px` / `18px` | `400–500` | Data table cells, form helper text |
| Micro Label | Inter | `11px–12px` / `16px` | `600` | Uppercase table column headers, status chips |

### 2.3 Spacing, Radius & Elevation
- **Spacing Scale**: `4px` base grid (`4, 8, 12, 16, 20, 24, 32, 48px`). Standard card padding `20px–24px`; section gap `24px`.
- **Border Radius**: `6px` inputs/buttons, `8px` cards/tables, `10px` modals/drawers, `9999px` status pills.
- **Shadows**: Restrained (`0 1px 2px rgba(15, 23, 42, 0.05)` on surface cards; `0 10px 25px -5px rgba(15, 23, 42, 0.08)` on popovers/modals). Rely primarily on `1px solid #E2E8F0` borders.
- **Motion**: `150ms–200ms ease-out` transitions on hover/collapse/drawer states only.

---

## 3. Core Reusable Components (Selective shadcn/ui + Custom)
- **Layout Primitives**: Unified `WorkspaceShell` (`client/src/layouts/WorkspaceShell.jsx`: fixed dark-navy `#111827` `276px` sidebar with independent scroll + persistent `64px` top header + independent `<main>` scroll) shared across **ADMIN**, **STAFF**, and **CLIENT** roles (`ClientShell.jsx` delegates directly to `WorkspaceShell`), paired with compact `DashboardHeader` (`"Workspace Overview"` eyebrow) and `BrandMark` (`CA Nexus` — *"One Platform. Connected Practice"*).
- **Feedback & States**:
  - `LoadingState` (table/card skeleton matching layout geometry, never bare spinner walls)
  - `EmptyState` (Lucide icon, concise explanation, primary next-step action if applicable)
  - `ErrorState` (clear message + Retry button)
  - `Sonner` toast notifications (`top-right`, rich status borders)
- **Domain Components**:
  - `StatusBadge`: Semantic pill mapping for `FilingStatus`, `RequestItemStatus`, `TaskStatus`, and `DelayRisk`.
  - `ReadinessMeter`: Compact horizontal progress bar + numeric `0–100` score with factor tooltip.
  - `DataTable`: Sortable headers, pagination footer, filter bar, sticky header support.
  - `ConfirmDialog`: Explicit confirmation modal for state transitions, cancellations, or revocations.
  - `FileDropzone`: Drag-and-drop upload zone showing allowed extensions, 15 MB limit, SHA-256 duplicate notice, and upload progress.

---

## 4. Distinct Role Experiences & Layouts
*(Target full-product layout specification; currently implemented navigation in `WorkspaceShell.jsx` and `ClientShell.jsx` exposes completed Phases 1–4BCD routes: Admin Overview/Clients/Services & Checklists/Service Enrollments/Filings/Tasks/Document Requests/Documents/Staff/Users/Password/Diagnostics, Staff Overview/My Clients/Services & Checklists/Service Enrollments/Filings/Tasks/Document Requests/Documents/Password, and Client Overview/My Organization/Enrolled Services/My Filings/Document Requests/Documents/Password. Implemented Phase 4A & Phase 4BCD UI includes `DocumentRequestsDirectoryPage`, `DocumentRequestDetailsPage`, `DocumentRequestFormDialog` [loading `templates` cleanly, excluding empty `0`-item templates with explanatory feedback], `DocumentRequestSummaryCards` [**Active / Overdue** & **Active Requirements** cards matching non-terminal backend aggregation], `DocumentsDirectoryPage`, `DocumentDetailsPage`, `ClientPortalDocumentsPage`, `ClientDocumentsSection`, `FilingDocumentsSection`, `WorkspaceDocumentSummaryCard`, `FileUploadDropzone`, `ItemUploadDialog`, `DocumentReviewDialog`, `DocumentVersionHistoryDialog`, `CompleteCollectionDialog`, `CollectionProgress`, `StandaloneDocumentUploadDialog`, `StandaloneVersionUploadDialog`, `FilingDocumentAdvisory`, and redacted Client Portal request/vault experiences. Comprehensive responsive visual refinement and QA remain planned for Phase 7, and unimplemented Phase 5–6 routes remain hidden.)*

### 4.1 Admin / CA Experience (`AppShell`)
- **Sidebar Navigation**:
  - Overview (Firm KPIs, Delay Risk Queue, Bottleneck Charts)
  - Clients (Directory + 360° Client Workspace tabs)
  - Filings (Master Filing Tracker + State Filters + Readiness)
  - Documents (Pending Reviews & Vault)
  - Tasks (Firm-wide Task Board/List)
  - Calendar (FullCalendar Compliance View)
  - Services & Checklists (Catalog + Templates)
  - Staff & Workload (Team Capacity + Assignments)
  - Reports & Exports (CSV/JSON Compliance Reports)
  - Audit Trail (Filterable Security & Action Log)
- **Topbar**: Global quick search (clients/filings), Notification bell drawer, User menu (Profile, Change Password, Logout).

### 4.2 Staff Experience (`AppShell` — Scoped)
- **Sidebar Navigation**:
  - My Workspace (Assigned Filings Due Soon, Pending Document Reviews, Today's Tasks)
  - Assigned Clients (360° view for assigned entities only)
  - Filings (Assigned Filings & Preparation Workspace)
  - Document Reviews (Submitted/Resubmitted queue + Offline Upload action)
  - Tasks (Personal & Assigned Filing Tasks)
  - Calendar (Assigned Deadlines)
- Admin-only sections (`Staff Management`, `Services & Checklists`, `Audit Trail`, `Bottleneck Firm Admin`) are hidden and blocked by routes & APIs.

### 4.3 Client Portal Experience (`ClientShell` — Simplified & Action-First)
- **Design Goal**: A non-technical business owner must understand what they need to do within 5 seconds.
- **Top Navigation**: `Action Center` | `My Filings` | `Documents & Receipts` | `Deadlines`.
- **Home (`Action Center`)**:
  1. **Urgent Action Banner**: "X Documents Pending Upload" or "Y Documents Need Correction" with direct **Upload Now** buttons.
  2. **Correction Required Callouts**: Displays exact CA/Staff rejection reason prominently next to the **Upload Corrected File** button.
  3. **Active Filings Progress**: Plain-language stage indicator (`Collecting Docs` → `Preparing` → `CA Review` → `Filed & Complete`).
  4. **Recent Acknowledgements**: One-click download of filed receipts/challans.
