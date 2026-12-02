/**
 * The multi-video model. Client-safe, pure.
 *
 * IMPORTANT:
 * Each VideoJob represents exactly one independent concept and one final video.
 * Never merge multiple concepts into a single VideoJob or a single final video.
 *
 *   selectedConcepts = [A, B, C, D]  ==>  VideoJob A, VideoJob B, VideoJob C, VideoJob D
 *
 * Every job carries its own instructions, plan, scenes, generation attempts,
 * assets, cost and error state. A VideoBatch only groups them for the UI.
 * This rule is covered by tests/video-jobs.test.ts and must stay obvious.
 */

import { MAX_VIDEOS_PER_BATCH } from "@/lib/config/models";
import { buildSceneDurations } from "./planning";
import type { BatchStatus, JobStatus } from "./status";

export interface JobFormatSettings {
  requestedDuration: number;
  aspectRatio: string;
  resolution: string;
  videoModel: string;
}

export interface VideoJobDraft extends JobFormatSettings {
  conceptId: string;
  position: number;
  status: "DRAFT";
  userInstructions: string | null;
  /** Scene durations the plan will be built around. */
  plannedSceneDurations: number[];
}

export class BatchSizeError extends Error {
  constructor(count: number) {
    super(`A batch holds between 1 and ${MAX_VIDEOS_PER_BATCH} videos; ${count} concepts were given.`);
    this.name = "BatchSizeError";
  }
}

/**
 * Builds one independent job draft per selected concept. Throws on duplicate
 * concept ids or when the batch would exceed the maximum.
 */
export function buildVideoJobDrafts(
  selectedConcepts: readonly { id: string; estimatedDuration?: number | null }[],
  settings: JobFormatSettings,
  options: { useConceptDuration?: boolean } = {},
): VideoJobDraft[] {
  if (selectedConcepts.length < 1 || selectedConcepts.length > MAX_VIDEOS_PER_BATCH) {
    throw new BatchSizeError(selectedConcepts.length);
  }
  const ids = new Set(selectedConcepts.map((c) => c.id));
  if (ids.size !== selectedConcepts.length) {
    throw new Error("Each concept can only be turned into one video per batch.");
  }

  return selectedConcepts.map((concept, index) => {
    const requestedDuration =
      options.useConceptDuration && concept.estimatedDuration
        ? concept.estimatedDuration
        : settings.requestedDuration;
    return {
      conceptId: concept.id,
      position: index + 1,
      status: "DRAFT",
      userInstructions: null,
      requestedDuration,
      aspectRatio: settings.aspectRatio,
      resolution: settings.resolution,
      videoModel: settings.videoModel,
      plannedSceneDurations: buildSceneDurations(requestedDuration, settings.resolution).durations,
    };
  });
}

/**
 * Batch status is derived from its jobs and never overrides them.
 * Partial success is a first-class outcome.
 */
export function deriveBatchStatus(jobs: readonly { status: JobStatus }[]): BatchStatus {
  if (jobs.length === 0) return "DRAFT";
  const statuses = jobs.map((j) => j.status);
  const count = (s: JobStatus) => statuses.filter((x) => x === s).length;

  const completed = count("COMPLETED");
  const failed = count("FAILED");
  const cancelled = count("CANCELLED");
  const live = statuses.filter((s) => ["SCENE_PLANNING", "GENERATING", "ASSEMBLING"].includes(s)).length;
  const planning = count("PLAN_GENERATING");
  const settled = completed + failed + cancelled;

  if (live > 0) return "GENERATING";
  if (planning > 0) return "PLANNING";

  const anyStarted = settled > 0;
  if (anyStarted && settled === jobs.length) {
    if (completed === jobs.length) return "COMPLETED";
    if (completed === 0) return "FAILED";
    return "PARTIAL_SUCCESS";
  }
  if (anyStarted) {
    // Some finished, some not yet started (e.g. one confirmed later).
    return completed > 0 || failed > 0 ? "PARTIAL_SUCCESS" : "PLANS_READY";
  }

  const plansReady = statuses.every((s) => ["PLAN_READY", "PLAN_EDITED", "CONFIRMED"].includes(s));
  if (plansReady) return "PLANS_READY";
  return "DRAFT";
}

export interface BatchSummary {
  total: number;
  completed: number;
  failed: number;
  generating: number;
  cancelled: number;
  waiting: number;
}

export function summarizeBatch(jobs: readonly { status: JobStatus }[]): BatchSummary {
  const summary: BatchSummary = { total: jobs.length, completed: 0, failed: 0, generating: 0, cancelled: 0, waiting: 0 };
  for (const job of jobs) {
    if (job.status === "COMPLETED") summary.completed++;
    else if (job.status === "FAILED") summary.failed++;
    else if (job.status === "CANCELLED") summary.cancelled++;
    else if (["SCENE_PLANNING", "GENERATING", "ASSEMBLING"].includes(job.status)) summary.generating++;
    else summary.waiting++;
  }
  return summary;
}
