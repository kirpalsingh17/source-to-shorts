/**
 * Prisma rows -> DTOs. Server-only. Never leaks secrets or raw payloads.
 */

import "server-only";

import type { ContentAnalysis, CostRecord, GenerationAttempt, SourceDocument, VideoAsset, VideoConcept, VideoPlan, VideoScene } from "@prisma/client";

import type { BatchWithRelations } from "@/lib/db/repositories/batches";
import type { JobWithRelations } from "@/lib/db/repositories/jobs";
import type {
  AnalysisDto,
  AssetDto,
  AttemptDto,
  BatchDto,
  ConceptDto,
  CostLineDto,
  JobDto,
  PlanDto,
  SceneDto,
  SourceDto,
} from "@/lib/domain/dto";
import { deriveBatchStatus, summarizeBatch } from "@/lib/domain/jobs";
import { buildSceneDurations } from "@/lib/domain/planning";
import { buildStageChecklist, type AnalysisStatus, type FailedStage, type JobStatus, type PlanStatus, type SceneStatus, type SourceStatus } from "@/lib/domain/status";
import { round2 } from "@/lib/pricing/pricing";
import type { SourceType } from "@/lib/extraction/normalize";
import type { ContentAnalysisOutput, VideoPlanOutput } from "@/lib/validation/schemas";

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function toCostLine(row: CostRecord): CostLineDto {
  return {
    id: row.id,
    category: row.category,
    kind: row.kind as "ESTIMATE" | "ACTUAL",
    amountUsd: row.amountUsd,
    basis: row.basis,
    provider: row.provider,
    model: row.model,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    seconds: row.seconds,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toAnalysisDto(row: ContentAnalysis): AnalysisDto {
  return {
    id: row.id,
    status: row.status as AnalysisStatus,
    summary: row.summary,
    data: parseJson<ContentAnalysisOutput | null>(row.analysisJson, null),
    provider: row.provider,
    model: row.model,
    promptVersion: row.promptVersion,
    errorMessage: row.errorMessage,
    errorDetail: row.errorDetail,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toSourceDto(
  row: SourceDocument & { analyses?: ContentAnalysis[]; _count?: { concepts: number; batches: number }; costs?: CostRecord[] },
): SourceDto {
  const analysis = row.analyses?.[0] ?? null;
  return {
    id: row.id,
    sourceType: row.sourceType as SourceType,
    sourceName: row.sourceName,
    sourceUrl: row.sourceUrl,
    originalFileName: row.originalFileName,
    title: row.title ?? row.sourceName,
    author: row.author,
    extractionMethod: row.extractionMethod,
    language: row.language,
    wordCount: row.wordCount,
    characterCount: row.characterCount,
    status: row.status as SourceStatus,
    errorMessage: row.errorMessage,
    errorDetail: row.errorDetail,
    isDemo: row.isDemo,
    wasCondensed: Boolean(row.condensedText),
    preview: row.extractedText.slice(0, 1600),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    analysis: analysis ? toAnalysisDto(analysis) : null,
    conceptCount: row._count?.concepts ?? 0,
    batchCount: row._count?.batches ?? 0,
    costs: (row.costs ?? []).map(toCostLine),
  };
}

export function toConceptDto(row: VideoConcept & { _count?: { jobs: number } }, hasJobs = false): ConceptDto {
  return {
    id: row.id,
    sourceDocumentId: row.sourceDocumentId,
    title: row.title,
    description: row.description,
    videoAngle: row.videoAngle,
    whyThisWorks: row.whyThisWorks,
    keyTopics: parseJson<string[]>(row.keyTopics, []),
    targetAudience: row.targetAudience,
    suggestedHook: row.suggestedHook,
    suggestedFormat: row.suggestedFormat,
    estimatedDuration: row.estimatedDuration,
    additionalInstructions: row.additionalInstructions,
    userEdited: row.userEdited,
    selected: row.selected,
    displayOrder: row.displayOrder,
    hasJobs: hasJobs || (row._count?.jobs ?? 0) > 0,
  };
}

export function toPlanDto(row: VideoPlan): PlanDto {
  return {
    id: row.id,
    version: row.version,
    status: row.status as PlanStatus,
    userEdited: row.userEdited,
    title: row.title,
    duration: row.duration,
    provider: row.provider,
    model: row.model,
    promptVersion: row.promptVersion,
    data: parseJson<VideoPlanOutput>(row.planJson, {
      title: row.title,
      objective: row.objective ?? "",
      targetAudience: row.targetAudience ?? "",
      tone: row.tone ?? "",
      visualStyle: row.visualStyle ?? "",
      hook: row.hook ?? "",
      narrative: "",
      script: row.script ?? "",
      cta: row.cta ?? "",
      visualDirection: "",
      styleBible: "",
      scenes: [],
    }),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toAssetDto(row: VideoAsset): AssetDto {
  return {
    id: row.id,
    assetType: row.assetType as "SCENE" | "FINAL_VIDEO",
    url: row.filePath,
    duration: row.duration,
    width: row.width,
    height: row.height,
    fileSize: row.fileSize,
    isDemo: row.isDemo,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toSceneDto(row: VideoScene & { assets?: VideoAsset[] }): SceneDto {
  const asset = row.assets?.find((a) => a.assetType === "SCENE" && a.status === "READY") ?? null;
  return {
    id: row.id,
    sceneIndex: row.sceneIndex,
    duration: row.duration,
    narration: row.narration,
    visualPrompt: row.visualPrompt,
    camera: row.camera,
    lighting: row.lighting,
    environment: row.environment,
    characters: row.characters,
    continuity: row.continuity,
    transition: row.transition,
    isExtension: row.isExtension,
    status: row.status as SceneStatus,
    veoOperationId: row.veoOperationId,
    errorMessage: row.errorMessage,
    errorDetail: row.errorDetail,
    asset: asset ? toAssetDto(asset) : null,
    startedAt: iso(row.startedAt),
    completedAt: iso(row.completedAt),
  };
}

export function toAttemptDto(row: GenerationAttempt): AttemptDto {
  return {
    id: row.id,
    kind: row.kind,
    provider: row.provider,
    model: row.model,
    operationId: row.operationId,
    status: row.status,
    attemptNumber: row.attemptNumber,
    sceneId: row.sceneId,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    actualCost: row.actualCost,
    errorMessage: row.errorMessage,
    errorDetail: row.errorDetail,
    startedAt: row.startedAt.toISOString(),
    completedAt: iso(row.completedAt),
  };
}

export function toJobDto(job: JobWithRelations): JobDto {
  const currentPlan = job.plans.find((p) => p.id === job.currentPlanId) ?? job.plans[0] ?? null;
  const finalAsset = job.assets.find((a) => a.assetType === "FINAL_VIDEO" && a.status === "READY") ?? null;
  const actualRows = job.costs.filter((c) => c.kind === "ACTUAL");
  const actualUsd = actualRows.length ? round2(actualRows.reduce((s, c) => s + c.amountUsd, 0)) : null;
  const planScenes = currentPlan ? parseJson<VideoPlanOutput | null>(currentPlan.planJson, null)?.scenes : null;
  const plannedSceneDurations =
    job.scenes.length > 0
      ? job.scenes.map((s) => s.duration)
      : planScenes?.length
        ? planScenes.map((s) => s.duration)
        : buildSceneDurations(job.requestedDuration, job.resolution).durations;

  return {
    id: job.id,
    batchId: job.batchId,
    sourceDocumentId: job.batch.sourceDocumentId,
    sourceTitle: job.batch.sourceDocument.title ?? job.batch.sourceDocument.sourceName,
    position: job.position,
    status: job.status as JobStatus,
    failedStage: (job.failedStage as FailedStage | null) ?? null,
    concept: toConceptDto(job.concept, true),
    userInstructions: job.userInstructions,
    requestedDuration: job.requestedDuration,
    aspectRatio: job.aspectRatio,
    resolution: job.resolution,
    videoModel: job.videoModel,
    platform: job.platform,
    category: job.category,
    style: job.style,
    plan: currentPlan ? toPlanDto(currentPlan) : null,
    planVersions: job.plans.length,
    scenes: job.scenes.map(toSceneDto),
    finalAsset: finalAsset ? toAssetDto(finalAsset) : null,
    attempts: job.attempts.map(toAttemptDto),
    cost: {
      estimatedUsd: job.estimatedCost,
      actualUsd,
      veoActualIsDurationBased: actualRows.some((c) => c.category === "VEO"),
      lines: job.costs.map(toCostLine),
    },
    plannedSceneDurations,
    plannedSeconds: plannedSceneDurations.reduce((a, b) => a + b, 0),
    errorMessage: job.errorMessage,
    errorDetail: job.errorDetail,
    stages: buildStageChecklist({
      status: job.status as JobStatus,
      failedStage: (job.failedStage as FailedStage | null) ?? null,
      scenes: job.scenes.map((s) => ({ sceneIndex: s.sceneIndex, status: s.status as SceneStatus })),
    }),
    isDemo: job.batch.sourceDocument.isDemo || job.assets.some((a) => a.isDemo),
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
    startedAt: iso(job.startedAt),
    completedAt: iso(job.completedAt),
  };
}

export function toBatchDto(batch: BatchWithRelations): BatchDto {
  const jobs = batch.jobs.map(toJobDto);
  const actuals = jobs.map((j) => j.cost.actualUsd).filter((v): v is number => v !== null);
  return {
    id: batch.id,
    sourceDocumentId: batch.sourceDocumentId,
    sourceTitle: batch.sourceDocument.title ?? batch.sourceDocument.sourceName,
    sourceType: batch.sourceDocument.sourceType as SourceType,
    isDemo: batch.sourceDocument.isDemo,
    status: deriveBatchStatus(jobs),
    summary: summarizeBatch(jobs),
    jobs,
    estimatedTotalUsd: round2(jobs.reduce((s, j) => s + (j.cost.estimatedUsd ?? 0), 0)),
    actualTotalUsd: actuals.length ? round2(actuals.reduce((s, v) => s + v, 0)) : null,
    createdAt: batch.createdAt.toISOString(),
    updatedAt: batch.updatedAt.toISOString(),
  };
}
