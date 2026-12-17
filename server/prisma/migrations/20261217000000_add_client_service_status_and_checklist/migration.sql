-- AlterTable
ALTER TABLE `client_services` ADD COLUMN `checklistTemplateId` CHAR(36) NULL,
    ADD COLUMN `status` ENUM('ACTIVE', 'PAUSED', 'DISCONTINUED') NOT NULL DEFAULT 'ACTIVE';

-- CreateIndex
CREATE INDEX `client_services_clientId_status_idx` ON `client_services`(`clientId`, `status`);

-- CreateIndex
CREATE INDEX `client_services_serviceId_status_idx` ON `client_services`(`serviceId`, `status`);

-- CreateIndex
CREATE INDEX `client_services_checklistTemplateId_idx` ON `client_services`(`checklistTemplateId`);

-- AddForeignKey
ALTER TABLE `client_services` ADD CONSTRAINT `client_services_checklistTemplateId_fkey` FOREIGN KEY (`checklistTemplateId`) REFERENCES `checklist_templates`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Safe backfill for any existing rows (never promotes isActive = false rows to ACTIVE)
UPDATE `client_services`
SET `status` = CASE
  WHEN `isActive` = true THEN 'ACTIVE'
  WHEN `endDate` IS NOT NULL THEN 'DISCONTINUED'
  ELSE 'PAUSED'
END;
