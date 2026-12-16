# Database Design (`docs/DATABASE_DESIGN.md`)

## 1. Engine & ORM Standards
- **Database**: MySQL `8.0.45` (`utf8mb4` / `utf8mb4_unicode_ci`)
- **ORM**: Prisma (`prisma@^6.6.0`, `@prisma/client@^6.6.0`)
- **Migrations**: Version-controlled SQL migrations under `server/prisma/migrations/`
- **Primary Keys**: UUID strings (`Char(36)`) generated via `@default(uuid())` to prevent sequential enumeration in API URLs.
- **Timestamps**: All core tables include `createdAt` (`DateTime @default(now())`) and `updatedAt` (`DateTime @updatedAt`) where mutable; append-only tables (`FilingStatusHistory`, `DocumentReview`, `AuditLog`, `Notification`) use immutable `createdAt`.

---

## 2. Schema Entities, Columns, Constraints & Indexes
*(Note: `server/prisma/schema.prisma` defines 25 Prisma models / 24 logical domain entities. Sections **2.1–2.2** plus **`audit_logs`** are active in **Phases 1–3A**; Sections **2.3–2.6** excluding `audit_logs` are **schema-ready in MySQL and reserved for Phases 3B–6**.)*

### 2.1 Identity, Sessions & Onboarding
1. **`users`** (`User`)
   - `id` (PK, UUID), `email` (Unique, VarChar(191)), `passwordHash` (VarChar(255), nullable while `PENDING_ACTIVATION`), `fullName` (VarChar(150)), `phone` (VarChar(30), nullable), `role` (Enum: `ADMIN`, `STAFF`, `CLIENT`), `status` (Enum: `PENDING_ACTIVATION`, `ACTIVE`, `SUSPENDED`, `INACTIVE`), `lastLoginAt` (DateTime, nullable), `createdAt`, `updatedAt`.
   - Indexes: `(role, status)`.
2. **`auth_sessions`** (`AuthSession`)
   - `id` (PK, UUID), `userId` (FK → `users.id` ON DELETE CASCADE), `jti` (Unique, VarChar(64)), `ipAddress` (VarChar(64), nullable), `userAgent` (VarChar(500), nullable), `expiresAt` (DateTime), `lastUsedAt` (DateTime, nullable), `revokedAt` (DateTime, nullable), `revocationReason` (VarChar(120), nullable), `createdAt`.
   - Indexes: `(userId, revokedAt)`, `(expiresAt)`.
   - Related child table **`auth_refresh_tokens`** (`AuthRefreshToken`): `id` (PK, UUID), `sessionId` (FK → `auth_sessions.id` ON DELETE CASCADE), `tokenHash` (Unique, Char(64)), `expiresAt` (DateTime), `usedAt` (DateTime, nullable), `revokedAt` (DateTime, nullable), `createdAt`. Indexes: `(sessionId, usedAt, revokedAt)`, `(expiresAt)`.
3. **`account_tokens`** (`AccountToken`)
   - `id` (PK, UUID), `userId` (FK → `users.id` ON DELETE CASCADE), `type` (Enum: `ACTIVATION`, `PASSWORD_RESET`), `tokenHash` (Unique, Char(64)), `expiresAt` (DateTime), `usedAt` (DateTime, nullable), `revokedAt` (DateTime, nullable), `createdAt`.
   - Indexes: `(userId, type, usedAt, revokedAt)`, `(expiresAt)`.

### 2.2 Staff, Clients & Assignments
4. **`staff_profiles`** (`StaffProfile`)
   - `id` (PK, UUID), `userId` (Unique FK → `users.id` ON DELETE CASCADE), `employeeCode` (Unique, VarChar(40), nullable), `designation` (VarChar(100)), `department` (VarChar(100), nullable), `maxActiveFilings` (Int, default `20`), `isAvailable` (Boolean, default `true`), `joinedAt` (DateTime, nullable), `createdAt`, `updatedAt`.
5. **`clients`** (`Client`)
   - `id` (PK, UUID), `clientCode` (Unique, VarChar(40)), `legalName` (VarChar(200)), `tradeName` (VarChar(200), nullable), `entityType` (Enum: `PROPRIETORSHIP`, `PARTNERSHIP`, `LLP`, `PRIVATE_LIMITED`, `PUBLIC_LIMITED`, `INDIVIDUAL`, `HUF`, `TRUST`), `pan` (Unique, VarChar(10), nullable), `gstin` (Unique, VarChar(15), nullable), `tan` (VarChar(10), nullable), `cin` (VarChar(21), nullable), `contactPerson` (VarChar(150), nullable), `primaryEmail` (VarChar(191), nullable), `primaryPhone` (VarChar(30), nullable), `addressLine` (VarChar(500), nullable), `city` (VarChar(100), nullable), `state` (VarChar(100), nullable), `pincode` (VarChar(12), nullable), `onboardingDate` (Date, nullable), `status` (Enum: `ONBOARDING`, `ACTIVE`, `INACTIVE`), `internalSummary` (Text, nullable), `createdById` (FK → `users.id`), `createdAt`, `updatedAt`.
   - Indexes: `(status)`, `(entityType, status)`, `(legalName)`.
6. **`client_users`** (`ClientUser`)
   - `id` (PK, UUID), `clientId` (FK → `clients.id` ON DELETE CASCADE), `userId` (FK → `users.id` ON DELETE CASCADE), `designation` (VarChar(100), nullable), `isPrimaryContact` (Boolean, default `false`), `isActive` (Boolean, default `true`), `createdAt`, `updatedAt`.
   - Constraints: `UNIQUE (clientId, userId)`.
   - Indexes: `(userId, isActive)`.
7. **`client_assignments`** (`ClientAssignment`)
   - `id` (PK, UUID), `clientId` (FK → `clients.id` ON DELETE CASCADE), `staffProfileId` (FK → `staff_profiles.id` ON DELETE CASCADE), `assignmentRole` (Enum: `PRIMARY`, `SECONDARY`, `REVIEWER`), `isActive` (Boolean, default `true`), `assignedById` (FK → `users.id`), `assignedAt` (DateTime, default `now()`), `unassignedAt` (DateTime, nullable), `updatedAt`.
   - Constraints: `UNIQUE (clientId, staffProfileId)` (prevents duplicate active assignments per client-staff pair; role or `isActive` updated in place).
   - Indexes: `(staffProfileId, isActive)`.

### 2.3 Services, Templates & Recurrence *(Schema-Ready — Planned Phase 3B / Phase 5)*
8. **`services`** (`Service`)
   - `id` (PK, UUID), `code` (Unique, VarChar(40)), `name` (VarChar(150)), `category` (Enum: `GST`, `INCOME_TAX`, `TDS`, `ROC`, `AUDIT`, `ACCOUNTING`, `OTHER`), `description` (Text, nullable), `defaultFrequency` (Enum: `MONTHLY`, `QUARTERLY`, `ANNUAL`, `ONE_TIME`), `requiresReceiptFile` (Boolean, default `true`), `isActive` (Boolean, default `true`), `createdAt`, `updatedAt`.
9. **`checklist_templates`** (`ChecklistTemplate`)
   - `id` (PK, UUID), `serviceId` (FK → `services.id` ON DELETE SET NULL, nullable), `name` (VarChar(150)), `description` (Text, nullable), `isDefaultForService` (Boolean, default `false`), `isActive` (Boolean, default `true`), `createdById` (FK → `users.id`), `createdAt`, `updatedAt`.
   - Indexes: `(serviceId, isDefaultForService, isActive)`.
10. **`checklist_items`** (`ChecklistItem`)
    - `id` (PK, UUID), `templateId` (FK → `checklist_templates.id` ON DELETE CASCADE), `title` (VarChar(200)), `description` (Text, nullable), `acceptedFormats` (VarChar(150), default `"pdf,jpg,jpeg,png,xlsx,csv"`), `isMandatory` (Boolean, default `true`), `sortOrder` (Int, default `0`), `createdAt`, `updatedAt`.
    - Indexes: `(templateId, sortOrder)`.
11. **`client_services`** (`ClientService`)
    - `id` (PK, UUID), `clientId` (FK → `clients.id` ON DELETE CASCADE), `serviceId` (FK → `services.id` ON DELETE RESTRICT), `isActive` (Boolean, default `true`), `startDate` (DateTime), `endDate` (DateTime, nullable), `notes` (Text, nullable), `createdAt`, `updatedAt`.
    - Constraints: `UNIQUE (clientId, serviceId)`.
12. **`recurrence_rules`** (`RecurrenceRule`)
    - `id` (PK, UUID), `clientServiceId` (Unique FK → `client_services.id` ON DELETE CASCADE), `frequency` (Enum: `MONTHLY`, `QUARTERLY`, `ANNUAL`), `generationDayOfMonth` (Int, default `1`), `internalDueDayOffset` (Int, default `10`), `statutoryDueDayOffset` (Int, default `20`), `isActive` (Boolean, default `true`), `lastGeneratedPeriodKey` (VarChar(32), nullable), `lastRunAt` (DateTime, nullable), `createdAt`, `updatedAt`.

### 2.4 Filings, Status History & Acknowledgements *(Schema-Ready — Planned Phase 3B / Phase 5)*
13. **`filings`** (`Filing`)
    - `id` (PK, UUID), `clientId` (FK → `clients.id` ON DELETE RESTRICT), `serviceId` (FK → `services.id` ON DELETE RESTRICT), `clientServiceId` (FK → `client_services.id` ON DELETE SET NULL, nullable), `assignedStaffId` (FK → `staff_profiles.id` ON DELETE SET NULL, nullable), `reviewerAdminId` (FK → `users.id` ON DELETE SET NULL, nullable), `filingPeriodKey` (VarChar(40)), `periodLabel` (VarChar(100)), `financialYear` (VarChar(20)), `status` (Enum: `CREATED`, `AWAITING_DOCUMENTS`, `READY_FOR_PREPARATION`, `IN_PREPARATION`, `UNDER_CA_REVIEW`, `READY_TO_FILE`, `FILED`, `COMPLETED`, `ON_HOLD`, `CORRECTION_REQUIRED`, `CANCELLED`), `previousActiveStatus` (Enum `FilingStatus`, nullable), `priority` (Enum: `LOW`, `MEDIUM`, `HIGH`, `URGENT`, default `MEDIUM`), `internalDueDate` (DateTime), `statutoryDueDate` (DateTime), `readinessScore` (Int, default `0`), `delayRisk` (Enum: `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`, default `LOW`), `isRecurring` (Boolean, default `false`), `filedAt` (DateTime, nullable), `completedAt` (DateTime, nullable), `cancelledAt` (DateTime, nullable), `createdById` (FK → `users.id`), `createdAt`, `updatedAt`.
    - Constraints: `UNIQUE (clientServiceId, filingPeriodKey)` — guarantees duplicate recurring filings cannot exist for the same client service and period even under concurrent triggers.
    - Indexes: `(clientId, status)`, `(assignedStaffId, status)`, `(statutoryDueDate)`, `(internalDueDate)`, `(delayRisk)`.
14. **`filing_status_history`** (`FilingStatusHistory`)
    - `id` (PK, UUID), `filingId` (FK → `filings.id` ON DELETE CASCADE), `fromStatus` (Enum `FilingStatus`, nullable), `toStatus` (Enum `FilingStatus`), `changedById` (FK → `users.id`), `reason` (Text, nullable), `metadata` (Json, nullable), `createdAt`.
    - Indexes: `(filingId, createdAt)`.
15. **`filing_acknowledgements`** (`FilingAcknowledgement`)
    - `id` (PK, UUID), `filingId` (FK → `filings.id` ON DELETE CASCADE), `acknowledgementNumber` (VarChar(120)), `portalName` (VarChar(100)), `filedAt` (DateTime), `referenceNotes` (Text, nullable), `receiptDocumentId` (FK → `documents.id` ON DELETE SET NULL, nullable), `recordedById` (FK → `users.id`), `verifiedById` (FK → `users.id`, nullable), `verifiedAt` (DateTime, nullable), `createdAt`, `updatedAt`.
    - Indexes: `(filingId)`, `(acknowledgementNumber)`.

### 2.5 Documents, Requests, Versions & Reviews *(Schema-Ready — Planned Phase 4)*
16. **`document_requests`** (`DocumentRequest`)
    - `id` (PK, UUID), `clientId` (FK → `clients.id` ON DELETE CASCADE), `filingId` (FK → `filings.id` ON DELETE CASCADE, nullable), `title` (VarChar(200)), `instructions` (Text, nullable), `dueDate` (DateTime, nullable), `status` (Enum: `OPEN`, `PARTIALLY_SUBMITTED`, `UNDER_REVIEW`, `COMPLETED`, `CANCELLED`), `createdById` (FK → `users.id`), `createdAt`, `updatedAt`.
    - Indexes: `(clientId, status)`, `(filingId)`.
17. **`request_items`** (`RequestItem`)
    - `id` (PK, UUID), `documentRequestId` (FK → `document_requests.id` ON DELETE CASCADE), `checklistItemId` (FK → `checklist_items.id` ON DELETE SET NULL, nullable), `title` (VarChar(200)), `description` (Text, nullable), `isMandatory` (Boolean, default `true`), `sortOrder` (Int, default `0`), `status` (Enum: `REQUESTED`, `SUBMITTED`, `UNDER_REVIEW`, `ACCEPTED`, `CORRECTION_REQUIRED`, `RESUBMITTED`), `latestRejectionReason` (Text, nullable), `acceptedAt` (DateTime, nullable), `acceptedById` (FK → `users.id`, nullable), `createdAt`, `updatedAt`.
    - Indexes: `(documentRequestId, sortOrder)`, `(status)`.
18. **`documents`** (`Document`)
    - `id` (PK, UUID), `clientId` (FK → `clients.id` ON DELETE CASCADE), `filingId` (FK → `filings.id` ON DELETE SET NULL, nullable), `requestItemId` (FK → `request_items.id` ON DELETE SET NULL, nullable), `title` (VarChar(255)), `category` (VarChar(80), default `"GENERAL"`), `currentVersionNumber` (Int, default `1`), `createdById` (FK → `users.id`), `createdAt`, `updatedAt`.
    - Indexes: `(clientId, filingId)`, `(requestItemId)`.
19. **`document_versions`** (`DocumentVersion`)
    - `id` (PK, UUID), `documentId` (FK → `documents.id` ON DELETE CASCADE), `versionNumber` (Int), `originalFileName` (VarChar(255)), `storedFileName` (Unique, VarChar(120)), `storageFolder` (VarChar(50)), `mimeType` (VarChar(120)), `fileSizeBytes` (Int), `sha256Hash` (Char(64)), `uploadSource` (Enum: `CLIENT_PORTAL`, `STAFF_OFFLINE_UPLOAD`, `FILING_ACKNOWLEDGEMENT`), `isDuplicateHash` (Boolean, default `false`), `duplicateOfVersionId` (FK → `document_versions.id` ON DELETE SET NULL, nullable), `uploadedById` (FK → `users.id`), `isCurrent` (Boolean, default `true`), `createdAt`.
    - Constraints: `UNIQUE (documentId, versionNumber)`.
    - Indexes: `(sha256Hash)`, `(documentId, isCurrent)`.
20. **`document_reviews`** (`DocumentReview`)
    - `id` (PK, UUID), `requestItemId` (FK → `request_items.id` ON DELETE CASCADE), `documentVersionId` (FK → `document_versions.id` ON DELETE CASCADE), `reviewerId` (FK → `users.id`), `decision` (Enum: `UNDER_REVIEW`, `ACCEPTED`, `CORRECTION_REQUIRED`), `remarks` (Text, nullable), `reviewedAt` (DateTime, default `now()`).
    - Indexes: `(requestItemId, reviewedAt)`.

### 2.6 Tasks, Collaboration, Notifications & Audit *(Schema-Ready — Planned Phase 3B / Phase 5; `audit_logs` Active Since Phase 2A)*
21. **`tasks`** (`Task`)
    - `id` (PK, UUID), `clientId` (FK → `clients.id` ON DELETE CASCADE), `filingId` (FK → `filings.id` ON DELETE CASCADE, nullable), `title` (VarChar(200)), `description` (Text, nullable), `status` (Enum: `TODO`, `IN_PROGRESS`, `BLOCKED`, `DONE`, `CANCELLED`), `priority` (Enum: `LOW`, `MEDIUM`, `HIGH`, `URGENT`, default `MEDIUM`), `assignedToId` (FK → `staff_profiles.id` ON DELETE SET NULL, nullable), `createdById` (FK → `users.id`), `dueDate` (DateTime, nullable), `completedAt` (DateTime, nullable), `createdAt`, `updatedAt`.
    - Indexes: `(assignedToId, status)`, `(filingId, status)`, `(dueDate)`.
22. **`comments`** (`Comment`)
    - `id` (PK, UUID), `clientId` (FK → `clients.id` ON DELETE CASCADE), `filingId` (FK → `filings.id` ON DELETE CASCADE, nullable), `documentRequestId` (FK → `document_requests.id` ON DELETE CASCADE, nullable), `authorId` (FK → `users.id`), `visibility` (Enum: `CLIENT_VISIBLE`, `INTERNAL_ONLY`, default `INTERNAL_ONLY`), `body` (Text), `createdAt`, `updatedAt`.
    - Indexes: `(filingId, visibility, createdAt)`, `(documentRequestId, visibility, createdAt)`.
23. **`notifications`** (`Notification`)
    - `id` (PK, UUID), `recipientUserId` (FK → `users.id` ON DELETE CASCADE), `type` (Enum: `DOCUMENT_REQUESTED`, `DOCUMENT_SUBMITTED`, `DOCUMENT_REJECTED`, `DOCUMENT_ACCEPTED`, `FILING_STATUS_CHANGED`, `TASK_ASSIGNED`, `DEADLINE_REMINDER`, `RECURRING_FILING_CREATED`, `SYSTEM`), `title` (VarChar(200)), `message` (Text), `entityType` (VarChar(60), nullable), `entityId` (VarChar(36), nullable), `isRead` (Boolean, default `false`), `readAt` (DateTime, nullable), `createdAt`.
    - Indexes: `(recipientUserId, isRead, createdAt)`.
24. **`audit_logs`** (`AuditLog`)
    - `id` (PK, UUID), `actorUserId` (FK → `users.id` ON DELETE SET NULL, nullable), `actorRole` (VarChar(20), nullable), `action` (VarChar(100)), `entityType` (VarChar(60)), `entityId` (VarChar(36), nullable), `clientId` (VarChar(36), nullable), `ipAddress` (VarChar(64), nullable), `userAgent` (VarChar(500), nullable), `metadata` (Json, nullable), `createdAt`.
    - Indexes: `(entityType, entityId)`, `(actorUserId, createdAt)`, `(clientId, createdAt)`, `(createdAt)`.

---

## 3. Documented Schema Refinements & Deviations
1. **Acyclic `ChecklistTemplate` ↔ `Service` Link**: Rather than adding a circular `defaultChecklistTemplateId` on `services` alongside `serviceId` on `checklist_templates`, `checklist_templates` holds `serviceId` + `isDefaultForService`. This avoids circular FK migration issues in MySQL while supporting multiple templates per service.
2. **Acyclic `Document` ↔ `DocumentVersion` Link**: Rather than storing `currentVersionId` on `documents` pointing back to `document_versions`, `documents` tracks `currentVersionNumber` and `document_versions` tracks `isCurrent` + `UNIQUE(documentId, versionNumber)`. This avoids MySQL circular FK restrictions during deletes/updates.
3. **Ad-hoc vs. Recurring Filings**: `filings.clientServiceId` is nullable. In MySQL 8, `UNIQUE(clientServiceId, filingPeriodKey)` strictly blocks duplicate recurring periods (where `clientServiceId` is non-null) while allowing multiple ad-hoc filings (`clientServiceId IS NULL`) when needed.
4. **`FilingAcknowledgement` Linkage**: Connects both to `Filing` and optionally to `Document` (`receiptDocumentId`) so uploaded acknowledgement receipts enjoy the exact same SHA-256 hashing, versioning, and private storage protections as client documents.

---

## 4. Proposed ER Diagram

```mermaid
erDiagram
    User ||--o| StaffProfile : has
    User ||--o{ AuthSession : owns
    User ||--o{ AccountToken : receives
    User ||--o{ ClientUser : links
    User ||--o{ Notification : receives
    User ||--o{ AuditLog : performs

    Client ||--o{ ClientUser : authorizes
    Client ||--o{ ClientAssignment : assigned_via
    StaffProfile ||--o{ ClientAssignment : handles

    Service ||--o{ ChecklistTemplate : defines
    ChecklistTemplate ||--o{ ChecklistItem : contains
    Client ||--o{ ClientService : subscribes
    Service ||--o{ ClientService : offered_as
    ClientService ||--o| RecurrenceRule : schedules

    Client ||--o{ Filing : owns
    Service ||--o{ Filing : categorizes
    ClientService ||--o{ Filing : generates
    StaffProfile ||--o{ Filing : prepares
    Filing ||--o{ FilingStatusHistory : logs
    Filing ||--o{ FilingAcknowledgement : evidenced_by
    Filing ||--o{ Task : tracks
    Filing ||--o{ Comment : discusses

    Client ||--o{ DocumentRequest : receives
    Filing ||--o{ DocumentRequest : requests
    DocumentRequest ||--o{ RequestItem : lists
    ChecklistItem ||--o{ RequestItem : templates

    Client ||--o{ Document : owns
    RequestItem ||--o{ Document : fulfills
    Document ||--o{ DocumentVersion : versions
    RequestItem ||--o{ DocumentReview : reviewed_by
    DocumentVersion ||--o{ DocumentReview : evaluated_in
    Document ||--o{ FilingAcknowledgement : receipt_for
```
