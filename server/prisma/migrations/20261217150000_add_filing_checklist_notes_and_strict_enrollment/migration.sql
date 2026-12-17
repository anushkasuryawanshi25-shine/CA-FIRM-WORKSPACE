-- DropForeignKey
ALTER TABLE `filings` DROP FOREIGN KEY `filings_clientServiceId_fkey`;

-- AlterTable
ALTER TABLE `filings` ADD COLUMN `checklistTemplateId` CHAR(36) NULL,
    ADD COLUMN `notes` TEXT NULL,
    MODIFY `clientServiceId` CHAR(36) NOT NULL;

-- CreateIndex
CREATE INDEX `filings_serviceId_status_idx` ON `filings`(`serviceId`, `status`);

-- CreateIndex
CREATE INDEX `filings_clientServiceId_status_idx` ON `filings`(`clientServiceId`, `status`);

-- CreateIndex
CREATE INDEX `filings_checklistTemplateId_idx` ON `filings`(`checklistTemplateId`);

-- CreateIndex
CREATE INDEX `filings_filingPeriodKey_idx` ON `filings`(`filingPeriodKey`);

-- AddForeignKey
ALTER TABLE `filings` ADD CONSTRAINT `filings_clientServiceId_fkey` FOREIGN KEY (`clientServiceId`) REFERENCES `client_services`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `filings` ADD CONSTRAINT `filings_checklistTemplateId_fkey` FOREIGN KEY (`checklistTemplateId`) REFERENCES `checklist_templates`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

