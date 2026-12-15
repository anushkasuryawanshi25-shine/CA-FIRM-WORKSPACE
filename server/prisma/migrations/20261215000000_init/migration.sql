-- CreateTable
CREATE TABLE `users` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `passwordHash` VARCHAR(255) NULL,
    `fullName` VARCHAR(150) NOT NULL,
    `phone` VARCHAR(30) NULL,
    `role` ENUM('ADMIN', 'STAFF', 'CLIENT') NOT NULL,
    `status` ENUM('PENDING_ACTIVATION', 'ACTIVE', 'SUSPENDED', 'INACTIVE') NOT NULL DEFAULT 'PENDING_ACTIVATION',
    `lastLoginAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `users_email_key`(`email`),
    INDEX `users_role_status_idx`(`role`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `auth_sessions` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `jti` VARCHAR(64) NOT NULL,
    `ipAddress` VARCHAR(64) NULL,
    `userAgent` VARCHAR(500) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `auth_sessions_jti_key`(`jti`),
    INDEX `auth_sessions_userId_revokedAt_idx`(`userId`, `revokedAt`),
    INDEX `auth_sessions_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `account_tokens` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `type` ENUM('ACTIVATION', 'PASSWORD_RESET') NOT NULL,
    `tokenHash` CHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `account_tokens_tokenHash_key`(`tokenHash`),
    INDEX `account_tokens_userId_type_usedAt_idx`(`userId`, `type`, `usedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `staff_profiles` (
    `id` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `employeeCode` VARCHAR(40) NULL,
    `designation` VARCHAR(100) NOT NULL,
    `department` VARCHAR(100) NULL,
    `maxActiveFilings` INTEGER NOT NULL DEFAULT 20,
    `isAvailable` BOOLEAN NOT NULL DEFAULT true,
    `joinedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `staff_profiles_userId_key`(`userId`),
    UNIQUE INDEX `staff_profiles_employeeCode_key`(`employeeCode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `clients` (
    `id` CHAR(36) NOT NULL,
    `clientCode` VARCHAR(40) NOT NULL,
    `legalName` VARCHAR(200) NOT NULL,
    `tradeName` VARCHAR(200) NULL,
    `entityType` ENUM('PROPRIETORSHIP', 'PARTNERSHIP', 'LLP', 'PRIVATE_LIMITED', 'PUBLIC_LIMITED', 'INDIVIDUAL', 'HUF', 'TRUST') NOT NULL,
    `pan` VARCHAR(10) NULL,
    `gstin` VARCHAR(15) NULL,
    `tan` VARCHAR(10) NULL,
    `cin` VARCHAR(21) NULL,
    `primaryEmail` VARCHAR(191) NULL,
    `primaryPhone` VARCHAR(30) NULL,
    `addressLine` VARCHAR(500) NULL,
    `city` VARCHAR(100) NULL,
    `state` VARCHAR(100) NULL,
    `pincode` VARCHAR(12) NULL,
    `status` ENUM('ONBOARDING', 'ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ONBOARDING',
    `internalSummary` TEXT NULL,
    `createdById` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `clients_clientCode_key`(`clientCode`),
    UNIQUE INDEX `clients_pan_key`(`pan`),
    UNIQUE INDEX `clients_gstin_key`(`gstin`),
    INDEX `clients_status_idx`(`status`),
    INDEX `clients_legalName_idx`(`legalName`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `client_users` (
    `id` CHAR(36) NOT NULL,
    `clientId` CHAR(36) NOT NULL,
    `userId` CHAR(36) NOT NULL,
    `designation` VARCHAR(100) NULL,
    `isPrimaryContact` BOOLEAN NOT NULL DEFAULT false,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `client_users_userId_isActive_idx`(`userId`, `isActive`),
    UNIQUE INDEX `client_users_clientId_userId_key`(`clientId`, `userId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `client_assignments` (
    `id` CHAR(36) NOT NULL,
    `clientId` CHAR(36) NOT NULL,
    `staffProfileId` CHAR(36) NOT NULL,
    `assignmentRole` ENUM('PRIMARY', 'SECONDARY', 'REVIEWER') NOT NULL DEFAULT 'PRIMARY',
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `assignedById` CHAR(36) NOT NULL,
    `assignedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `unassignedAt` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `client_assignments_staffProfileId_isActive_idx`(`staffProfileId`, `isActive`),
    UNIQUE INDEX `client_assignments_clientId_staffProfileId_key`(`clientId`, `staffProfileId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `services` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `name` VARCHAR(150) NOT NULL,
    `category` ENUM('GST', 'INCOME_TAX', 'TDS', 'ROC', 'AUDIT', 'ACCOUNTING', 'OTHER') NOT NULL,
    `description` TEXT NULL,
    `defaultFrequency` ENUM('MONTHLY', 'QUARTERLY', 'ANNUAL', 'ONE_TIME') NOT NULL DEFAULT 'MONTHLY',
    `requiresReceiptFile` BOOLEAN NOT NULL DEFAULT true,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `services_code_key`(`code`),
    INDEX `services_category_isActive_idx`(`category`, `isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `checklist_templates` (
    `id` CHAR(36) NOT NULL,
    `serviceId` CHAR(36) NULL,
    `name` VARCHAR(150) NOT NULL,
    `description` TEXT NULL,
    `isDefaultForService` BOOLEAN NOT NULL DEFAULT false,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdById` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `checklist_templates_serviceId_isDefaultForService_isActive_idx`(`serviceId`, `isDefaultForService`, `isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `checklist_items` (
    `id` CHAR(36) NOT NULL,
    `templateId` CHAR(36) NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `description` TEXT NULL,
    `acceptedFormats` VARCHAR(150) NOT NULL DEFAULT 'pdf,jpg,jpeg,png,xlsx,csv',
    `isMandatory` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `checklist_items_templateId_sortOrder_idx`(`templateId`, `sortOrder`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `client_services` (
    `id` CHAR(36) NOT NULL,
    `clientId` CHAR(36) NOT NULL,
    `serviceId` CHAR(36) NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `startDate` DATETIME(3) NOT NULL,
    `endDate` DATETIME(3) NULL,
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `client_services_isActive_idx`(`isActive`),
    UNIQUE INDEX `client_services_clientId_serviceId_key`(`clientId`, `serviceId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recurrence_rules` (
    `id` CHAR(36) NOT NULL,
    `clientServiceId` CHAR(36) NOT NULL,
    `frequency` ENUM('MONTHLY', 'QUARTERLY', 'ANNUAL') NOT NULL,
    `generationDayOfMonth` INTEGER NOT NULL DEFAULT 1,
    `internalDueDayOffset` INTEGER NOT NULL DEFAULT 10,
    `statutoryDueDayOffset` INTEGER NOT NULL DEFAULT 20,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `lastGeneratedPeriodKey` VARCHAR(32) NULL,
    `lastRunAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `recurrence_rules_clientServiceId_key`(`clientServiceId`),
    INDEX `recurrence_rules_isActive_idx`(`isActive`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `filings` (
    `id` CHAR(36) NOT NULL,
    `clientId` CHAR(36) NOT NULL,
    `serviceId` CHAR(36) NOT NULL,
    `clientServiceId` CHAR(36) NULL,
    `assignedStaffId` CHAR(36) NULL,
    `reviewerAdminId` CHAR(36) NULL,
    `filingPeriodKey` VARCHAR(40) NOT NULL,
    `periodLabel` VARCHAR(100) NOT NULL,
    `financialYear` VARCHAR(20) NOT NULL,
    `status` ENUM('CREATED', 'AWAITING_DOCUMENTS', 'READY_FOR_PREPARATION', 'IN_PREPARATION', 'UNDER_CA_REVIEW', 'READY_TO_FILE', 'FILED', 'COMPLETED', 'ON_HOLD', 'CORRECTION_REQUIRED', 'CANCELLED') NOT NULL DEFAULT 'CREATED',
    `previousActiveStatus` ENUM('CREATED', 'AWAITING_DOCUMENTS', 'READY_FOR_PREPARATION', 'IN_PREPARATION', 'UNDER_CA_REVIEW', 'READY_TO_FILE', 'FILED', 'COMPLETED', 'ON_HOLD', 'CORRECTION_REQUIRED', 'CANCELLED') NULL,
    `priority` ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT') NOT NULL DEFAULT 'MEDIUM',
    `internalDueDate` DATETIME(3) NOT NULL,
    `statutoryDueDate` DATETIME(3) NOT NULL,
    `readinessScore` INTEGER NOT NULL DEFAULT 0,
    `delayRisk` ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL') NOT NULL DEFAULT 'LOW',
    `isRecurring` BOOLEAN NOT NULL DEFAULT false,
    `filedAt` DATETIME(3) NULL,
    `completedAt` DATETIME(3) NULL,
    `cancelledAt` DATETIME(3) NULL,
    `createdById` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `filings_clientId_status_idx`(`clientId`, `status`),
    INDEX `filings_assignedStaffId_status_idx`(`assignedStaffId`, `status`),
    INDEX `filings_statutoryDueDate_idx`(`statutoryDueDate`),
    INDEX `filings_internalDueDate_idx`(`internalDueDate`),
    INDEX `filings_delayRisk_idx`(`delayRisk`),
    UNIQUE INDEX `filings_clientServiceId_filingPeriodKey_key`(`clientServiceId`, `filingPeriodKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `filing_status_history` (
    `id` CHAR(36) NOT NULL,
    `filingId` CHAR(36) NOT NULL,
    `fromStatus` ENUM('CREATED', 'AWAITING_DOCUMENTS', 'READY_FOR_PREPARATION', 'IN_PREPARATION', 'UNDER_CA_REVIEW', 'READY_TO_FILE', 'FILED', 'COMPLETED', 'ON_HOLD', 'CORRECTION_REQUIRED', 'CANCELLED') NULL,
    `toStatus` ENUM('CREATED', 'AWAITING_DOCUMENTS', 'READY_FOR_PREPARATION', 'IN_PREPARATION', 'UNDER_CA_REVIEW', 'READY_TO_FILE', 'FILED', 'COMPLETED', 'ON_HOLD', 'CORRECTION_REQUIRED', 'CANCELLED') NOT NULL,
    `changedById` CHAR(36) NOT NULL,
    `reason` TEXT NULL,
    `metadata` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `filing_status_history_filingId_createdAt_idx`(`filingId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `filing_acknowledgements` (
    `id` CHAR(36) NOT NULL,
    `filingId` CHAR(36) NOT NULL,
    `acknowledgementNumber` VARCHAR(120) NOT NULL,
    `portalName` VARCHAR(100) NOT NULL,
    `filedAt` DATETIME(3) NOT NULL,
    `referenceNotes` TEXT NULL,
    `receiptDocumentId` CHAR(36) NULL,
    `recordedById` CHAR(36) NOT NULL,
    `verifiedById` CHAR(36) NULL,
    `verifiedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `filing_acknowledgements_filingId_idx`(`filingId`),
    INDEX `filing_acknowledgements_acknowledgementNumber_idx`(`acknowledgementNumber`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `document_requests` (
    `id` CHAR(36) NOT NULL,
    `clientId` CHAR(36) NOT NULL,
    `filingId` CHAR(36) NULL,
    `title` VARCHAR(200) NOT NULL,
    `instructions` TEXT NULL,
    `dueDate` DATETIME(3) NULL,
    `status` ENUM('OPEN', 'PARTIALLY_SUBMITTED', 'UNDER_REVIEW', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'OPEN',
    `createdById` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `document_requests_clientId_status_idx`(`clientId`, `status`),
    INDEX `document_requests_filingId_idx`(`filingId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `request_items` (
    `id` CHAR(36) NOT NULL,
    `documentRequestId` CHAR(36) NOT NULL,
    `checklistItemId` CHAR(36) NULL,
    `title` VARCHAR(200) NOT NULL,
    `description` TEXT NULL,
    `isMandatory` BOOLEAN NOT NULL DEFAULT true,
    `sortOrder` INTEGER NOT NULL DEFAULT 0,
    `status` ENUM('REQUESTED', 'SUBMITTED', 'UNDER_REVIEW', 'ACCEPTED', 'CORRECTION_REQUIRED', 'RESUBMITTED') NOT NULL DEFAULT 'REQUESTED',
    `latestRejectionReason` TEXT NULL,
    `acceptedAt` DATETIME(3) NULL,
    `acceptedById` CHAR(36) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `request_items_documentRequestId_sortOrder_idx`(`documentRequestId`, `sortOrder`),
    INDEX `request_items_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `documents` (
    `id` CHAR(36) NOT NULL,
    `clientId` CHAR(36) NOT NULL,
    `filingId` CHAR(36) NULL,
    `requestItemId` CHAR(36) NULL,
    `title` VARCHAR(255) NOT NULL,
    `category` VARCHAR(80) NOT NULL DEFAULT 'GENERAL',
    `currentVersionNumber` INTEGER NOT NULL DEFAULT 1,
    `createdById` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `documents_clientId_filingId_idx`(`clientId`, `filingId`),
    INDEX `documents_requestItemId_idx`(`requestItemId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `document_versions` (
    `id` CHAR(36) NOT NULL,
    `documentId` CHAR(36) NOT NULL,
    `versionNumber` INTEGER NOT NULL,
    `originalFileName` VARCHAR(255) NOT NULL,
    `storedFileName` VARCHAR(120) NOT NULL,
    `storageFolder` VARCHAR(50) NOT NULL,
    `mimeType` VARCHAR(120) NOT NULL,
    `fileSizeBytes` INTEGER NOT NULL,
    `sha256Hash` CHAR(64) NOT NULL,
    `uploadSource` ENUM('CLIENT_PORTAL', 'STAFF_OFFLINE_UPLOAD', 'FILING_ACKNOWLEDGEMENT') NOT NULL,
    `isDuplicateHash` BOOLEAN NOT NULL DEFAULT false,
    `duplicateOfVersionId` CHAR(36) NULL,
    `uploadedById` CHAR(36) NOT NULL,
    `isCurrent` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `document_versions_storedFileName_key`(`storedFileName`),
    INDEX `document_versions_sha256Hash_idx`(`sha256Hash`),
    INDEX `document_versions_documentId_isCurrent_idx`(`documentId`, `isCurrent`),
    UNIQUE INDEX `document_versions_documentId_versionNumber_key`(`documentId`, `versionNumber`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `document_reviews` (
    `id` CHAR(36) NOT NULL,
    `requestItemId` CHAR(36) NOT NULL,
    `documentVersionId` CHAR(36) NOT NULL,
    `reviewerId` CHAR(36) NOT NULL,
    `decision` ENUM('UNDER_REVIEW', 'ACCEPTED', 'CORRECTION_REQUIRED') NOT NULL,
    `remarks` TEXT NULL,
    `reviewedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `document_reviews_requestItemId_reviewedAt_idx`(`requestItemId`, `reviewedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tasks` (
    `id` CHAR(36) NOT NULL,
    `clientId` CHAR(36) NOT NULL,
    `filingId` CHAR(36) NULL,
    `title` VARCHAR(200) NOT NULL,
    `description` TEXT NULL,
    `status` ENUM('TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE', 'CANCELLED') NOT NULL DEFAULT 'TODO',
    `priority` ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT') NOT NULL DEFAULT 'MEDIUM',
    `assignedToId` CHAR(36) NULL,
    `createdById` CHAR(36) NOT NULL,
    `dueDate` DATETIME(3) NULL,
    `completedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `tasks_assignedToId_status_idx`(`assignedToId`, `status`),
    INDEX `tasks_filingId_status_idx`(`filingId`, `status`),
    INDEX `tasks_dueDate_idx`(`dueDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `comments` (
    `id` CHAR(36) NOT NULL,
    `clientId` CHAR(36) NOT NULL,
    `filingId` CHAR(36) NULL,
    `documentRequestId` CHAR(36) NULL,
    `authorId` CHAR(36) NOT NULL,
    `visibility` ENUM('CLIENT_VISIBLE', 'INTERNAL_ONLY') NOT NULL DEFAULT 'INTERNAL_ONLY',
    `body` TEXT NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `comments_filingId_visibility_createdAt_idx`(`filingId`, `visibility`, `createdAt`),
    INDEX `comments_documentRequestId_visibility_createdAt_idx`(`documentRequestId`, `visibility`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notifications` (
    `id` CHAR(36) NOT NULL,
    `recipientUserId` CHAR(36) NOT NULL,
    `type` ENUM('DOCUMENT_REQUESTED', 'DOCUMENT_SUBMITTED', 'DOCUMENT_REJECTED', 'DOCUMENT_ACCEPTED', 'FILING_STATUS_CHANGED', 'TASK_ASSIGNED', 'DEADLINE_REMINDER', 'RECURRING_FILING_CREATED', 'SYSTEM') NOT NULL,
    `title` VARCHAR(200) NOT NULL,
    `message` TEXT NOT NULL,
    `entityType` VARCHAR(60) NULL,
    `entityId` CHAR(36) NULL,
    `isRead` BOOLEAN NOT NULL DEFAULT false,
    `readAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notifications_recipientUserId_isRead_createdAt_idx`(`recipientUserId`, `isRead`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` CHAR(36) NOT NULL,
    `actorUserId` CHAR(36) NULL,
    `actorRole` VARCHAR(20) NULL,
    `action` VARCHAR(100) NOT NULL,
    `entityType` VARCHAR(60) NOT NULL,
    `entityId` CHAR(36) NULL,
    `clientId` CHAR(36) NULL,
    `ipAddress` VARCHAR(64) NULL,
    `userAgent` VARCHAR(500) NULL,
    `metadata` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_entityType_entityId_idx`(`entityType`, `entityId`),
    INDEX `audit_logs_actorUserId_createdAt_idx`(`actorUserId`, `createdAt`),
    INDEX `audit_logs_clientId_createdAt_idx`(`clientId`, `createdAt`),
    INDEX `audit_logs_createdAt_idx`(`createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `auth_sessions` ADD CONSTRAINT `auth_sessions_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `account_tokens` ADD CONSTRAINT `account_tokens_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `staff_profiles` ADD CONSTRAINT `staff_profiles_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `clients` ADD CONSTRAINT `clients_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_users` ADD CONSTRAINT `client_users_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_users` ADD CONSTRAINT `client_users_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_assignments` ADD CONSTRAINT `client_assignments_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_assignments` ADD CONSTRAINT `client_assignments_staffProfileId_fkey` FOREIGN KEY (`staffProfileId`) REFERENCES `staff_profiles`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_assignments` ADD CONSTRAINT `client_assignments_assignedById_fkey` FOREIGN KEY (`assignedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `checklist_templates` ADD CONSTRAINT `checklist_templates_serviceId_fkey` FOREIGN KEY (`serviceId`) REFERENCES `services`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `checklist_templates` ADD CONSTRAINT `checklist_templates_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `checklist_items` ADD CONSTRAINT `checklist_items_templateId_fkey` FOREIGN KEY (`templateId`) REFERENCES `checklist_templates`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_services` ADD CONSTRAINT `client_services_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `client_services` ADD CONSTRAINT `client_services_serviceId_fkey` FOREIGN KEY (`serviceId`) REFERENCES `services`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recurrence_rules` ADD CONSTRAINT `recurrence_rules_clientServiceId_fkey` FOREIGN KEY (`clientServiceId`) REFERENCES `client_services`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filings` ADD CONSTRAINT `filings_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filings` ADD CONSTRAINT `filings_serviceId_fkey` FOREIGN KEY (`serviceId`) REFERENCES `services`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filings` ADD CONSTRAINT `filings_clientServiceId_fkey` FOREIGN KEY (`clientServiceId`) REFERENCES `client_services`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filings` ADD CONSTRAINT `filings_assignedStaffId_fkey` FOREIGN KEY (`assignedStaffId`) REFERENCES `staff_profiles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filings` ADD CONSTRAINT `filings_reviewerAdminId_fkey` FOREIGN KEY (`reviewerAdminId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filings` ADD CONSTRAINT `filings_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filing_status_history` ADD CONSTRAINT `filing_status_history_filingId_fkey` FOREIGN KEY (`filingId`) REFERENCES `filings`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filing_status_history` ADD CONSTRAINT `filing_status_history_changedById_fkey` FOREIGN KEY (`changedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filing_acknowledgements` ADD CONSTRAINT `filing_acknowledgements_filingId_fkey` FOREIGN KEY (`filingId`) REFERENCES `filings`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filing_acknowledgements` ADD CONSTRAINT `filing_acknowledgements_receiptDocumentId_fkey` FOREIGN KEY (`receiptDocumentId`) REFERENCES `documents`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filing_acknowledgements` ADD CONSTRAINT `filing_acknowledgements_recordedById_fkey` FOREIGN KEY (`recordedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filing_acknowledgements` ADD CONSTRAINT `filing_acknowledgements_verifiedById_fkey` FOREIGN KEY (`verifiedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document_requests` ADD CONSTRAINT `document_requests_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document_requests` ADD CONSTRAINT `document_requests_filingId_fkey` FOREIGN KEY (`filingId`) REFERENCES `filings`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document_requests` ADD CONSTRAINT `document_requests_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `request_items` ADD CONSTRAINT `request_items_documentRequestId_fkey` FOREIGN KEY (`documentRequestId`) REFERENCES `document_requests`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `request_items` ADD CONSTRAINT `request_items_checklistItemId_fkey` FOREIGN KEY (`checklistItemId`) REFERENCES `checklist_items`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `request_items` ADD CONSTRAINT `request_items_acceptedById_fkey` FOREIGN KEY (`acceptedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `documents` ADD CONSTRAINT `documents_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `documents` ADD CONSTRAINT `documents_filingId_fkey` FOREIGN KEY (`filingId`) REFERENCES `filings`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `documents` ADD CONSTRAINT `documents_requestItemId_fkey` FOREIGN KEY (`requestItemId`) REFERENCES `request_items`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `documents` ADD CONSTRAINT `documents_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document_versions` ADD CONSTRAINT `document_versions_documentId_fkey` FOREIGN KEY (`documentId`) REFERENCES `documents`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document_versions` ADD CONSTRAINT `document_versions_duplicateOfVersionId_fkey` FOREIGN KEY (`duplicateOfVersionId`) REFERENCES `document_versions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document_versions` ADD CONSTRAINT `document_versions_uploadedById_fkey` FOREIGN KEY (`uploadedById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document_reviews` ADD CONSTRAINT `document_reviews_requestItemId_fkey` FOREIGN KEY (`requestItemId`) REFERENCES `request_items`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document_reviews` ADD CONSTRAINT `document_reviews_documentVersionId_fkey` FOREIGN KEY (`documentVersionId`) REFERENCES `document_versions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document_reviews` ADD CONSTRAINT `document_reviews_reviewerId_fkey` FOREIGN KEY (`reviewerId`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_filingId_fkey` FOREIGN KEY (`filingId`) REFERENCES `filings`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `staff_profiles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `clients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_filingId_fkey` FOREIGN KEY (`filingId`) REFERENCES `filings`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_documentRequestId_fkey` FOREIGN KEY (`documentRequestId`) REFERENCES `document_requests`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comments` ADD CONSTRAINT `comments_authorId_fkey` FOREIGN KEY (`authorId`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_recipientUserId_fkey` FOREIGN KEY (`recipientUserId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actorUserId_fkey` FOREIGN KEY (`actorUserId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
