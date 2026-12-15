-- DropForeignKey
ALTER TABLE `account_tokens` DROP FOREIGN KEY `account_tokens_userId_fkey`;

-- DropIndex
DROP INDEX `account_tokens_userId_type_usedAt_idx` ON `account_tokens`;

-- AlterTable
ALTER TABLE `account_tokens` ADD COLUMN `revokedAt` DATETIME(3) NULL;

-- CreateIndex
CREATE INDEX `account_tokens_userId_type_usedAt_revokedAt_idx` ON `account_tokens`(`userId`, `type`, `usedAt`, `revokedAt`);

-- CreateIndex
CREATE INDEX `account_tokens_expiresAt_idx` ON `account_tokens`(`expiresAt`);

-- AddForeignKey
ALTER TABLE `account_tokens` ADD CONSTRAINT `account_tokens_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
