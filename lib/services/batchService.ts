/**
 * Batch = grouping of independent VideoJobs (server-only).
 *
 * IMPORTANT: one selected concept -> one VideoJob -> one final video.
 * Jobs are created one by one (never in a single transaction) so a failure
 * creating job 3 leaves jobs 1 and 2 intact. Plan generation and start are
 * fanned out per job with Promise.allSettled: partial success is expected.
 */

import "server-only";

import { TARGET_DURATIONS, validateVideoSettings, validateClipDuration } from "@/lib/config/models";
import { getDefaultAspectRatio, getDefaultResolution, getDefaultTargetDuration, getVideoModelId } from "@/lib/config/env";
import { AppError } from "@/lib/domain/errors";
import type { BatchDto, JobDto } from "@/lib/domain/dto";
import { buildVideoJobDrafts, deriveBatchStatus, type JobFormatSettings } from "@/lib/domain/jobs";
import { buildSceneDurations } from "@/lib/domain/planning";
import type { JobStatus } from "@/lib/domain/status";
import { batchRepository } from "@/lib/db/repositories/batches";
import { conceptRepository } from "@/lib/db/repositories/concepts";
import { jobRepository } from "@/lib/db/repositories/jobs";
import { sourceRepository } from "@/lib/db/repositories/sources";
import { logger } from "@/lib/logging";
import { refreshJobEstimate } from "./costService";
import { startJob } from "./generationService";
import { generatePlanForJob } from "./planService";
import { toBatchDto } from "./serializers";
import type { VideoPlanOutput } from "@/lib/validation/schemas";

export async function getBatch(batchId: string): Promise<BatchDto> {
  const batch = await batchRepository.findById(batchId);
  if (!batch) throw new AppError("That batch wasn't found.", { category: "NOT_FOUND" });
  return toBatchDto(batch);
}

/** Creates a batch with one independent job per selected concept. */
export async function createBatchFromSelection(sourceId: string, overrides: Partial<JobFormatSettings> = {}): Promise<BatchDto> {
  const source = await sourceRepository.findById(sourceId);
  if (!source) throw new AppError("That source wasn't found.", { category: "NOT_FOUND" });
  const selected = await conceptRepository.listSelected(sourceId);
  if (selected.length === 0) {
    throw new AppError("Select at least one concept first.", { category: "VALIDATION" });
  }

  const settings: JobFormatSettings = {
    requestedDuration: overrides.requestedDuration ?? getDefaultTargetDuration(),
    aspectRatio: overrides.aspectRatio ?? getDefaultAspectRatio(),
    resolution: overrides.resolution ?? getDefaultResolution(),
    videoModel: overrides.videoModel ?? getVideoModelId(),
  };
  const issues = validateVideoSettings(settings);
  if (issues.length) throw new AppError(issues[0].message, { category: "VALIDATION" });
  // requestedDuration is the whole video's target length, not a single clip's
  // length - long-form targets are composed from several clips (see
  // lib/domain/planning.ts#buildSceneDurations), so it's checked against the
  // full picker list, not the raw per-clip durations.
  if (!(TARGET_DURATIONS as readonly number[]).includes(settings.requestedDuration)) {
    throw new AppError(`Choose one of the offered target durations: ${TARGET_DURATIONS.join(", ")} seconds.`, { category: "VALIDATION" });
  }

  // THE rule: N selected concepts => N job drafts, one concept each.
  // Every video gets the SAME explicit length the caller chose — concepts no
  // longer carry their own duration override, because a video is now a
  // single Veo clip and the length picker applies uniformly to the whole batch.
  const drafts = buildVideoJobDrafts(selected, settings);

  const batch = await batchRepository.create({
    sourceDocument: { connect: { id: sourceId } },
    selectedCount: drafts.length,
    status: "DRAFT",
  });

  const sourceChars = source.condensedText?.length ?? source.characterCount;
  for (const draft of drafts) {
    // Each job is created independently: a failure here never rolls back earlier jobs.
    const job = await batchRepository.createJob({
      batch: { connect: { id: batch.id } },
      concept: { connect: { id: draft.conceptId } },
      position: draft.position,
      status: "DRAFT",
      userInstructions: null,
      requestedDuration: draft.requestedDuration,
      aspectRatio: draft.aspectRatio,
      resolution: draft.resolution,
      videoModel: draft.videoModel,
    });
    await refreshJobEstimate({
      jobId: job.id,
      videoModel: draft.videoModel,
      resolution: draft.resolution,
      sceneDurations: buildSceneDurations(job.requestedDuration, draft.resolution).durations,
      sourceChars,
    });
  }

  await conceptRepository.clearSelection(sourceId);
  logger.info("batch.created", { batchId: batch.id, sourceId, jobs: drafts.length });
  return getBatch(batch.id);
}

export interface JobSettingsInput {
  userInstructions?: string | null;
  requestedDuration?: number;
  aspectRatio?: string;
  resolution?: string;
  videoModel?: string;
}

/** Per-job customisation (instructions + format). Allowed until generation starts. */
export async function updateJobSettings(jobId: string, input: JobSettingsInput): Promise<JobDto> {
  const job = await jobRepository.findById(jobId);
  if (!job) throw new AppError("That video wasn't found.", { category: "NOT_FOUND" });
  const status = job.status as JobStatus;
  if (!["DRAFT", "PLAN_READY", "PLAN_EDITED", "CONFIRMED", "FAILED"].includes(status) || (status === "FAILED" && job.failedStage !== "PLAN")) {
    throw new AppError("Settings can't be changed after generation has started.", { category: "STATE", retryable: false });
  }

  const next = {
    requestedDuration: input.requestedDuration ?? job.requestedDuration,
    aspectRatio: input.aspectRatio ?? job.aspectRatio,
    resolution: input.resolution ?? job.resolution,
    videoModel: input.videoModel ?? job.videoModel,
  };
  if (!(TARGET_DURATIONS as readonly number[]).includes(next.requestedDuration)) {
    throw new AppError(`Choose one of the offered target durations: ${TARGET_DURATIONS.join(", ")} seconds.`, { category: "VALIDATION" });
  }
  const issues = validateVideoSettings(next);
  if (issues.length) throw new AppError(issues[0].message, { category: "VALIDATION" });

  // An existing plan's scenes must still be valid durations for the new model.
  const current = job.plans.find((p) => p.id === job.currentPlanId);
  let sceneDurations = buildSceneDurations(next.requestedDuration, next.resolution).durations as number[];
  if (current) {
    const plan = JSON.parse(current.planJson) as VideoPlanOutput;
    for (const [i, scene] of plan.scenes.entries()) {
      const issue = validateClipDuration(next.videoModel, scene.duration);
      if (issue) {
        throw new AppError(`Scene ${i + 1} of the current plan: ${issue.message} Edit the plan or regenerate it first.`, { category: "VALIDATION" });
      }
    }
    sceneDurations = plan.scenes.map((s) => s.duration);
  }

  const instructions = input.userInstructions === undefined ? job.userInstructions : input.userInstructions?.trim() ? input.userInstructions.trim().slice(0, 2000) : null;

  await jobRepository.update(jobId, { ...next, userInstructions: instructions });
  const source = await sourceRepository.findById(job.batch.sourceDocumentId);
  await refreshJobEstimate({
    jobId,
    videoModel: next.videoModel,
    resolution: next.resolution,
    sceneDurations,
    sourceChars: source?.condensedText?.length ?? source?.characterCount ?? 0,
  });
  const updated = await jobRepository.findById(jobId);
  return (await import("./serializers")).toJobDto(updated!);
}

/** One independent plan generation per job that still needs one. */
export async function generatePlansForBatch(batchId: string): Promise<BatchDto> {
  const batch = await batchRepository.findById(batchId);
  if (!batch) throw new AppError("That batch wasn't found.", { category: "NOT_FOUND" });
  const targets = batch.jobs.filter((j) => j.status === "DRAFT" || (j.status === "FAILED" && j.failedStage === "PLAN"));
  if (targets.length === 0) throw new AppError("Every video in this batch already has a plan.", { category: "STATE", retryable: false });

  const results = await Promise.allSettled(targets.map((job) => generatePlanForJob(job.id)));
  results.forEach((r, i) => {
    if (r.status === "rejected") logger.error("batch.plan.rejected", { jobId: targets[i].id, detail: String(r.reason) });
  });
  await syncBatchStatus(batchId);
  return getBatch(batchId);
}

/** Starts generation for every CONFIRMED job, each on its own. */
export async function startBatch(batchId: string, jobIds?: string[]): Promise<BatchDto> {
  const batch = await batchRepository.findById(batchId);
  if (!batch) throw new AppError("That batch wasn't found.", { category: "NOT_FOUND" });
  const targets = batch.jobs.filter((j) => j.status === "CONFIRMED" && (!jobIds || jobIds.includes(j.id)));
  if (targets.length === 0) throw new AppError("Confirm at least one video plan before generating.", { category: "STATE" });

  const results = await Promise.allSettled(targets.map((job) => startJob(job.id)));
  results.forEach((r, i) => {
    if (r.status === "rejected") logger.error("batch.start.rejected", { jobId: targets[i].id, detail: String(r.reason) });
  });
  await syncBatchStatus(batchId);
  return getBatch(batchId);
}

/** Caches the derived status on the batch row (for history lists). */
export async function syncBatchStatus(batchId: string): Promise<void> {
  const batch = await batchRepository.findById(batchId);
  if (!batch) return;
  const dto = toBatchDto(batch);
  await batchRepository.update(batchId, {
    status: deriveBatchStatus(batch.jobs.map((j) => ({ status: j.status as JobStatus }))),
    estimatedCost: dto.estimatedTotalUsd,
    actualCost: dto.actualTotalUsd,
  });
}

export async function deleteBatch(batchId: string): Promise<void> {
  const batch = await batchRepository.findById(batchId);
  if (!batch) throw new AppError("That batch wasn't found.", { category: "NOT_FOUND" });
  const { removeJobDirectory } = await import("@/lib/video/storage");
  for (const job of batch.jobs) await removeJobDirectory(job.id).catch(() => undefined);
  await batchRepository.delete(batchId);
}
