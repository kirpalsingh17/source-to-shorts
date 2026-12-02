/**
 * Data shapes exchanged between API routes / server components and the UI.
 * Client-safe: plain JSON, ISO dates, no Prisma types.
 */

import type { ContentAnalysisOutput, VideoPlanOutput } from "@/lib/validation/schemas";
import type { AnalysisStatus, BatchStatus, FailedStage, JobStatus, PlanStatus, SceneStatus, SourceStatus } from "./status";
import type { StageStep } from "./status";
import type { SourceType } from "@/lib/extraction/normalize";

export interface CostLineDto {
  id: string;
  category: string;
  kind: "ESTIMATE" | "ACTUAL";
  amountUsd: number;
  basis: string;
  provider: string | null;
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  seconds: number | null;
  createdAt: string;
}

export interface SourceDto {
  id: string;
  sourceType: SourceType;
  sourceName: string;
  sourceUrl: string | null;
  originalFileName: string | null;
  title: string;
  author: string | null;
  extractionMethod: string | null;
  language: string | null;
  wordCount: number;
  characterCount: number;
  status: SourceStatus;
  errorMessage: string | null;
  errorDetail: string | null;
  isDemo: boolean;
  wasCondensed: boolean;
  preview: string;
  createdAt: string;
  updatedAt: string;
  analysis: AnalysisDto | null;
  conceptCount: number;
  batchCount: number;
  costs: CostLineDto[];
}

export interface AnalysisDto {
  id: string;
  status: AnalysisStatus;
  summary: string | null;
  data: ContentAnalysisOutput | null;
  provider: string | null;
  model: string | null;
  promptVersion: string | null;
  errorMessage: string | null;
  errorDetail: string | null;
  createdAt: string;
}

export interface ConceptDto {
  id: string;
  sourceDocumentId: string;
  title: string;
  description: string;
  videoAngle: string;
  whyThisWorks: string;
  keyTopics: string[];
  targetAudience: string;
  suggestedHook: string;
  suggestedFormat: string;
  estimatedDuration: number;
  additionalInstructions: string | null;
  userEdited: boolean;
  selected: boolean;
  displayOrder: number;
  hasJobs: boolean;
}

export interface ConceptEditInput {
  title: string;
  description: string;
  videoAngle: string;
  targetAudience: string;
  suggestedHook: string;
  keyTopics: string[];
  estimatedDuration: number;
  additionalInstructions: string | null;
}

export interface PlanDto {
  id: string;
  version: number;
  status: PlanStatus;
  userEdited: boolean;
  title: string;
  duration: number;
  provider: string | null;
  model: string | null;
  promptVersion: string | null;
  data: VideoPlanOutput;
  createdAt: string;
  updatedAt: string;
}

export interface SceneDto {
  id: string;
  sceneIndex: number;
  duration: number;
  narration: string | null;
  visualPrompt: string;
  camera: string | null;
  lighting: string | null;
  environment: string | null;
  characters: string | null;
  continuity: string | null;
  transition: string | null;
  isExtension: boolean;
  status: SceneStatus;
  veoOperationId: string | null;
  errorMessage: string | null;
  errorDetail: string | null;
  asset: AssetDto | null;
  startedAt: string | null;
  completedAt: string | null;
}

export interface AssetDto {
  id: string;
  assetType: "SCENE" | "FINAL_VIDEO";
  url: string;
  duration: number | null;
  width: number | null;
  height: number | null;
  fileSize: number | null;
  isDemo: boolean;
  createdAt: string;
}

export interface AttemptDto {
  id: string;
  kind: string;
  provider: string;
  model: string | null;
  operationId: string | null;
  status: string;
  attemptNumber: number;
  sceneId: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  actualCost: number | null;
  errorMessage: string | null;
  errorDetail: string | null;
  startedAt: string;
  completedAt: string | null;
}

export interface JobCostSummaryDto {
  estimatedUsd: number | null;
  /** Sum of recorded ACTUAL rows; null when none exist yet. */
  actualUsd: number | null;
  /** Whether Veo actuals are duration-based (true) - never invented. */
  veoActualIsDurationBased: boolean;
  lines: CostLineDto[];
}

export interface JobDto {
  id: string;
  batchId: string;
  sourceDocumentId: string;
  sourceTitle: string;
  position: number;
  status: JobStatus;
  failedStage: FailedStage | null;
  concept: ConceptDto;
  userInstructions: string | null;
  requestedDuration: number;
  aspectRatio: string;
  resolution: string;
  videoModel: string;
  /** Platform preset id (lib/config/platforms.ts), or null for no specific platform. */
  platform: string | null;
  /** Video category id (lib/config/videoContext.ts), or null. */
  category: string | null;
  /** Video style id (lib/config/videoContext.ts), or null. */
  style: string | null;
  plan: PlanDto | null;
  planVersions: number;
  scenes: SceneDto[];
  finalAsset: AssetDto | null;
  attempts: AttemptDto[];
  cost: JobCostSummaryDto;
  plannedSceneDurations: number[];
  plannedSeconds: number;
  errorMessage: string | null;
  errorDetail: string | null;
  stages: StageStep[];
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface BatchDto {
  id: string;
  sourceDocumentId: string;
  sourceTitle: string;
  sourceType: SourceType;
  isDemo: boolean;
  status: BatchStatus;
  summary: { total: number; completed: number; failed: number; generating: number; cancelled: number; waiting: number };
  jobs: JobDto[];
  estimatedTotalUsd: number;
  actualTotalUsd: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface HistoryBatchDto {
  id: string;
  sourceDocumentId: string;
  sourceTitle: string;
  sourceType: SourceType;
  isDemo: boolean;
  status: BatchStatus;
  createdAt: string;
  jobs: {
    id: string;
    position: number;
    title: string;
    status: JobStatus;
    finalUrl: string | null;
    aspectRatio: string;
    isDemo: boolean;
    actualCost: number | null;
    estimatedCost: number | null;
  }[];
}

export interface HistorySourceDto {
  id: string;
  title: string;
  sourceType: SourceType;
  status: SourceStatus;
  isDemo: boolean;
  wordCount: number;
  conceptCount: number;
  batchCount: number;
  analysisStatus: AnalysisStatus | null;
  createdAt: string;
}
