-- CreateTable
CREATE TABLE "SourceDocument" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceType" TEXT NOT NULL,
    "sourceName" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "originalFileName" TEXT,
    "title" TEXT,
    "author" TEXT,
    "extractedText" TEXT NOT NULL DEFAULT '',
    "condensedText" TEXT,
    "extractionMethod" TEXT,
    "language" TEXT,
    "wordCount" INTEGER NOT NULL DEFAULT 0,
    "characterCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL,
    "errorMessage" TEXT,
    "errorDetail" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "ContentAnalysis" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceDocumentId" TEXT NOT NULL,
    "summary" TEXT,
    "keyTopics" TEXT,
    "themes" TEXT,
    "facts" TEXT,
    "audienceInsights" TEXT,
    "analysisJson" TEXT,
    "provider" TEXT,
    "model" TEXT,
    "promptVersion" TEXT,
    "status" TEXT NOT NULL,
    "errorMessage" TEXT,
    "errorDetail" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ContentAnalysis_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VideoConcept" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceDocumentId" TEXT NOT NULL,
    "analysisId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "videoAngle" TEXT NOT NULL,
    "whyThisWorks" TEXT NOT NULL,
    "keyTopics" TEXT NOT NULL,
    "targetAudience" TEXT NOT NULL,
    "suggestedHook" TEXT NOT NULL,
    "suggestedFormat" TEXT NOT NULL,
    "estimatedDuration" INTEGER NOT NULL,
    "additionalInstructions" TEXT,
    "userEdited" BOOLEAN NOT NULL DEFAULT false,
    "selected" BOOLEAN NOT NULL DEFAULT false,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "promptVersion" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VideoConcept_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VideoBatch" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceDocumentId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "selectedCount" INTEGER NOT NULL,
    "estimatedCost" REAL,
    "actualCost" REAL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VideoBatch_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VideoJob" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "batchId" TEXT NOT NULL,
    "conceptId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "failedStage" TEXT,
    "userInstructions" TEXT,
    "currentPlanId" TEXT,
    "finalAssetId" TEXT,
    "requestedDuration" INTEGER NOT NULL,
    "aspectRatio" TEXT NOT NULL,
    "resolution" TEXT NOT NULL,
    "videoModel" TEXT NOT NULL,
    "estimatedCost" REAL,
    "actualCost" REAL,
    "errorMessage" TEXT,
    "errorDetail" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    CONSTRAINT "VideoJob_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "VideoBatch" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VideoJob_conceptId_fkey" FOREIGN KEY ("conceptId") REFERENCES "VideoConcept" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VideoPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "videoJobId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "planJson" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "objective" TEXT,
    "targetAudience" TEXT,
    "duration" INTEGER NOT NULL,
    "tone" TEXT,
    "visualStyle" TEXT,
    "hook" TEXT,
    "script" TEXT,
    "cta" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "userEdited" BOOLEAN NOT NULL DEFAULT false,
    "provider" TEXT,
    "model" TEXT,
    "promptVersion" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VideoPlan_videoJobId_fkey" FOREIGN KEY ("videoJobId") REFERENCES "VideoJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VideoScene" (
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
    "startedAt" DATETIME,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VideoScene_videoJobId_fkey" FOREIGN KEY ("videoJobId") REFERENCES "VideoJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "GenerationAttempt" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "videoJobId" TEXT,
    "sceneId" TEXT,
    "sourceDocumentId" TEXT,
    "kind" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT,
    "operationId" TEXT,
    "requestMetadata" TEXT,
    "status" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL DEFAULT 1,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "estimatedCost" REAL,
    "actualCost" REAL,
    "errorMessage" TEXT,
    "errorDetail" TEXT,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME,
    CONSTRAINT "GenerationAttempt_videoJobId_fkey" FOREIGN KEY ("videoJobId") REFERENCES "VideoJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "GenerationAttempt_sceneId_fkey" FOREIGN KEY ("sceneId") REFERENCES "VideoScene" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "VideoAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "videoJobId" TEXT NOT NULL,
    "sceneId" TEXT,
    "assetType" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "duration" REAL,
    "width" INTEGER,
    "height" INTEGER,
    "format" TEXT NOT NULL DEFAULT 'mp4',
    "fileSize" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'READY',
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VideoAsset_videoJobId_fkey" FOREIGN KEY ("videoJobId") REFERENCES "VideoJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "VideoAsset_sceneId_fkey" FOREIGN KEY ("sceneId") REFERENCES "VideoScene" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CostRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sourceDocumentId" TEXT,
    "videoJobId" TEXT,
    "sceneId" TEXT,
    "attemptId" TEXT,
    "category" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "amountUsd" REAL NOT NULL,
    "basis" TEXT NOT NULL,
    "provider" TEXT,
    "model" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "seconds" REAL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CostRecord_sourceDocumentId_fkey" FOREIGN KEY ("sourceDocumentId") REFERENCES "SourceDocument" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CostRecord_videoJobId_fkey" FOREIGN KEY ("videoJobId") REFERENCES "VideoJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CostRecord_sceneId_fkey" FOREIGN KEY ("sceneId") REFERENCES "VideoScene" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ApplicationSetting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "SourceDocument_createdAt_idx" ON "SourceDocument"("createdAt");

-- CreateIndex
CREATE INDEX "ContentAnalysis_sourceDocumentId_idx" ON "ContentAnalysis"("sourceDocumentId");

-- CreateIndex
CREATE INDEX "VideoConcept_sourceDocumentId_displayOrder_idx" ON "VideoConcept"("sourceDocumentId", "displayOrder");

-- CreateIndex
CREATE INDEX "VideoBatch_sourceDocumentId_idx" ON "VideoBatch"("sourceDocumentId");

-- CreateIndex
CREATE INDEX "VideoBatch_createdAt_idx" ON "VideoBatch"("createdAt");

-- CreateIndex
CREATE INDEX "VideoJob_batchId_position_idx" ON "VideoJob"("batchId", "position");

-- CreateIndex
CREATE INDEX "VideoJob_conceptId_idx" ON "VideoJob"("conceptId");

-- CreateIndex
CREATE INDEX "VideoJob_status_idx" ON "VideoJob"("status");

-- CreateIndex
CREATE UNIQUE INDEX "VideoPlan_videoJobId_version_key" ON "VideoPlan"("videoJobId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "VideoScene_videoJobId_sceneIndex_key" ON "VideoScene"("videoJobId", "sceneIndex");

-- CreateIndex
CREATE INDEX "GenerationAttempt_videoJobId_idx" ON "GenerationAttempt"("videoJobId");

-- CreateIndex
CREATE INDEX "GenerationAttempt_sceneId_idx" ON "GenerationAttempt"("sceneId");

-- CreateIndex
CREATE INDEX "GenerationAttempt_sourceDocumentId_idx" ON "GenerationAttempt"("sourceDocumentId");

-- CreateIndex
CREATE INDEX "VideoAsset_videoJobId_idx" ON "VideoAsset"("videoJobId");

-- CreateIndex
CREATE INDEX "CostRecord_sourceDocumentId_idx" ON "CostRecord"("sourceDocumentId");

-- CreateIndex
CREATE INDEX "CostRecord_videoJobId_idx" ON "CostRecord"("videoJobId");
