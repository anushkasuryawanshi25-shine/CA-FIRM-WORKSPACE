-- AlterTable
ALTER TABLE `document_requests` ADD COLUMN `assignedStaffId` CHAR(36) NULL,
    ADD COLUMN `cancelledAt` DATETIME(3) NULL,
    ADD COLUMN `checklistTemplateId` CHAR(36) NULL;

-- AlterTable
ALTER TABLE `request_items` ADD COLUMN `acceptedFormats` VARCHAR(150) NOT NULL DEFAULT 'pdf,jpg,jpeg,png,xlsx,csv',
    ADD COLUMN `dueDate` DATETIME(3) NULL,
    ADD COLUMN `maxFileSizeMb` INTEGER NOT NULL DEFAULT 15;

-- CreateIndex
CREATE INDEX `document_requests_assignedStaffId_status_idx` ON `document_requests`(`assignedStaffId`, `status`);

-- CreateIndex
CREATE INDEX `document_requests_checklistTemplateId_idx` ON `document_requests`(`checklistTemplateId`);

-- AddForeignKey
ALTER TABLE `document_requests` ADD CONSTRAINT `document_requests_assignedStaffId_fkey` FOREIGN KEY (`assignedStaffId`) REFERENCES `staff_profiles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `document_requests` ADD CONSTRAINT `document_requests_checklistTemplateId_fkey` FOREIGN KEY (`checklistTemplateId`) REFERENCES `checklist_templates`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

