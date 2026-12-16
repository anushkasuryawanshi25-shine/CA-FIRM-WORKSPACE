-- AlterTable
ALTER TABLE `clients` ADD COLUMN `contactPerson` VARCHAR(150) NULL,
    ADD COLUMN `onboardingDate` DATE NULL;

-- CreateIndex
CREATE INDEX `clients_entityType_status_idx` ON `clients`(`entityType`, `status`);
