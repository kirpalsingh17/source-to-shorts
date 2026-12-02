/**
 * Extend flow (server-only): add one more scene to an already-completed
 * video and resume generation for just that scene.
 *
 *   COMPLETED -> GENERATING -> ASSEMBLING -> COMPLETED
 *
 * The new scene is just another VideoScene row (isExtension: true), so the
 * normal generation pipeline in generationService.ts does the rest: Veo's
 * extend-video mode picks up the previous clip as its source, and assembly
 * re-stitches every scene of the job, old and new, into a fresh final.mp4.
 */

import "server-only";

import { getContentProvider } from "@/lib/ai";
import { AppError, toAppError } from "@/lib/domain/errors";
import type { JobDto } from "@/lib/domain/dto";
import { assertTransition, type JobStatus } from "@/lib/domain/status";
import { jobRepository, type JobWithRelations } from "@/lib/db/repositories/jobs";
import { logger } from "@/lib/logging";
import type { VideoPlanOutput } from "@/lib/validation/schemas";
import { recordLlmActual } from "./costService";
import { advanceJob, planSceneToRow } from "./generationService";
import { getPromptOverrides } from "./promptSettingsService";
import { toJobDto } from "./serializers";
import { prepareSourceForAI } from "./sourceService";

async function loadJob(jobId: string): Promise<JobWithRelations> {
  const job = await jobRepository.findById(jobId);
  if (!job) throw new AppError("That video wasn't found.", { category: "NOT_FOUND" });
  return job;
}

/** Adds one more scene to a completed video and starts generating it. */
export async function extendJob(jobId: string, instructions: string | null): Promise<JobDto> {
  const job = await loadJob(jobId);
  const status = job.status as JobStatus;
  if (status !== "COMPLETED") {
    throw new AppError("Only a completed video can be extended.", { category: "STATE", retryable: false });
  }
  assertTransition(status, "GENERATING");

  const plan = job.plans.find((p) => p.id === job.currentPlanId);
  if (!plan) throw new AppError("This video has no plan to extend.", { category: "STATE" });

  const provider = getContentProvider();
  const attemptNumber = await jobRepository.nextAttemptNumber({ videoJobId: jobId, kind: "VIDEO_PLAN" });
  const attempt = await jobRepository.createAttempt({
    job: { connect: { id: jobId } },
    kind: "VIDEO_PLAN",
    provider: provider.name,
    model: provider.model,
    status: "STARTED",
    attemptNumber,
  });

  try {
    const { source } = await prepareSourceForAI(job.batch.sourceDocumentId);
    const planData = JSON.parse(plan.planJson) as VideoPlanOutput;
    const overrides = await getPromptOverrides();

    const result = await provider.generateContinuationScene({
      source,
      plan: planData,
      instructions,
      videoModel: job.videoModel,
      aspectRatio: job.aspectRatio,
      overrides,
    });

    const cost = await recordLlmActual("VIDEO_PLAN", result, "Extend: continuation scene", { videoJobId: jobId, attemptId: attempt.id });
    await jobRepository.updateAttempt(attempt.id, {
      status: "COMPLETED",
      completedAt: new Date(),
      inputTokens: result.usage?.inputTokens,
      outputTokens: result.usage?.outputTokens,
      actualCost: cost,
    });

    const nextIndex = job.scenes.length;
    const newScene = { ...result.data, id: `scene_${nextIndex + 1}` };
    const updatedPlan: VideoPlanOutput = { ...planData, scenes: [...planData.scenes, newScene] };
    await jobRepository.updatePlan(plan.id, {
      planJson: JSON.stringify(updatedPlan),
      duration: updatedPlan.scenes.reduce((s, sc) => s + sc.duration, 0),
    });

    await jobRepository.createScene({
      ...planSceneToRow(newScene, nextIndex),
      isExtension: true,
      videoJobId: jobId,
    });

    await jobRepository.update(jobId, {
      status: "GENERATING",
      completedAt: null,
      errorMessage: null,
      errorDetail: null,
      failedStage: null,
    });
    logger.info("job.extended", { jobId, sceneIndex: nextIndex });

    const advanced = await advanceJob(jobId);
    return toJobDto(advanced);
  } catch (error) {
    const app = toAppError(error, "We couldn't extend this video.");
    await jobRepository.updateAttempt(attempt.id, { status: "FAILED", completedAt: new Date(), errorMessage: app.userMessage, errorDetail: app.technicalDetail });
    logger.error("job.extend.failed", { jobId, category: app.category, detail: app.technicalDetail });
    throw app;
  }
}
