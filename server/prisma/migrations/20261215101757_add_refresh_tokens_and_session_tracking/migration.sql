-- AlterTable
ALTER TABLE `auth_sessions` ADD COLUMN `lastUsedAt` DATETIME(3) NULL,
    ADD COLUMN `revocationReason` VARCHAR(120) NULL;

-- CreateTable
CREATE TABLE `auth_refresh_tokens` (
    `id` CHAR(36) NOT NULL,
    `sessionId` CHAR(36) NOT NULL,
    `tokenHash` CHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `usedAt` DATETIME(3) NULL,
    `revokedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `auth_refresh_tokens_tokenHash_key`(`tokenHash`),
    INDEX `auth_refresh_tokens_sessionId_usedAt_revokedAt_idx`(`sessionId`, `usedAt`, `revokedAt`),
    INDEX `auth_refresh_tokens_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `auth_refresh_tokens` ADD CONSTRAINT `auth_refresh_tokens_sessionId_fkey` FOREIGN KEY (`sessionId`) REFERENCES `auth_sessions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
