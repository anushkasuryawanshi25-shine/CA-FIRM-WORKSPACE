-- AlterTable
ALTER TABLE `document_requests` ADD COLUMN `completedAt` DATETIME(3) NULL,
    ADD COLUMN `completedById` CHAR(36) NULL,
    ADD COLUMN `waiverDetails` JSON NULL;

-- CreateIndex
CREATE INDEX `document_reviews_documentVersionId_reviewedAt_idx` ON `document_reviews`(`documentVersionId`, `reviewedAt`);

-- CreateIndex
CREATE UNIQUE INDEX `documents_requestItemId_key` ON `documents`(`requestItemId`);

-- AddForeignKey
ALTER TABLE `document_requests` ADD CONSTRAINT `document_requests_completedById_fkey` FOREIGN KEY (`completedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
