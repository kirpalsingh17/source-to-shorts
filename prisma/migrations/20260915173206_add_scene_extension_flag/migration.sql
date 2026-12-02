-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_VideoScene" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "videoJobId" TEXT NOT NULL,
    "sceneIndex" INTEGER NOT NULL,
    "duration" INTEGER NOT NULL,
    "narration" TEXT,
    "visualPrompt" TEXT NOT NULL,
    "camera" TEXT,
    "lighting" TEXT,
    "environment" TEXT,
    "characters" TEXT,
    "continuity" TEXT,
    "transition" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "veoOperationId" TEXT,
    "assetId" TEXT,
    "errorMessage" TEXT,
    "errorDetail" TEXT,
    "isExtension" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VideoScene_videoJobId_fkey" FOREIGN KEY ("videoJobId") REFERENCES "VideoJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_VideoScene" ("assetId", "camera", "characters", "completedAt", "continuity", "createdAt", "duration", "environment", "errorDetail", "errorMessage", "id", "lighting", "narration", "sceneIndex", "startedAt", "status", "transition", "updatedAt", "veoOperationId", "videoJobId", "visualPrompt") SELECT "assetId", "camera", "characters", "completedAt", "continuity", "createdAt", "duration", "environment", "errorDetail", "errorMessage", "id", "lighting", "narration", "sceneIndex", "startedAt", "status", "transition", "updatedAt", "veoOperationId", "videoJobId", "visualPrompt" FROM "VideoScene";
DROP TABLE "VideoScene";
ALTER TABLE "new_VideoScene" RENAME TO "VideoScene";
CREATE UNIQUE INDEX "VideoScene_videoJobId_sceneIndex_key" ON "VideoScene"("videoJobId", "sceneIndex");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
