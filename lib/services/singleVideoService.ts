/**
 * The single-call "create exactly one video" flow (server-only).
 *
 * ONE OpenAI call replaces the old analyze -> concepts -> plan sequence (2-3
 * calls): the model reads the source once and returns a trimmed analysis,
 * the one concept it chose, and the full ready-to-render plan together (see
 * SingleVideoPlanSchema / ContentAIProvider#generateSingleVideo).
 *
 * The result is still persisted into the normal VideoConcept -> VideoBatch ->
 * VideoJob -> VideoPlan shape (no ContentAnalysis row - there was no separate
 * analysis step to record), so every other screen keeps working unchanged.
 */

import "server-only";

import { getContentProvider } from "@/lib/ai";
import { TARGET_DURATIONS, validateVideoSettings } from "@/lib/config/models";
import { getPlatformPreset, platformGuidanceFor } from "@/lib/config/platforms";
import { categoryGuidanceFor, getVideoCategory, getVideoStyle, styleGuidanceFor } from "@/lib/config/videoContext";
import { AppError, toAppError } from "@/lib/domain/errors";
import type { BatchDto } from "@/lib/domain/dto";
import { buildVideoJobDrafts } from "@/lib/domain/jobs";
import { buildSceneDurations } from "@/lib/domain/planning";
import { batchRepository } from "@/lib/db/repositories/batches";
import { conceptRepository } from "@/lib/db/repositories/concepts";
import { jobRepository } from "@/lib/db/repositories/jobs";
import { sourceRepository } from "@/lib/db/repositories/sources";
import { logger } from "@/lib/logging";
import { recordLlmActual, refreshJobEstimate } from "./costService";
import { getBatch } from "./batchService";
import { coercePlanToStructure } from "./planService";
import { getPromptOverrides } from "./promptSettingsService";
import { prepareSourceForAI } from "./sourceService";
import type { VideoPlanOutput } from "@/lib/validation/schemas";

export interface SingleVideoInput {
  context: string;
  requestedDuration: number;
  aspectRatio: string;
  resolution: string;
  videoModel: string;
  platform?: string | null;
  /** Video category id (lib/config/videoContext.ts), or null/omitted for none picked. */
  category?: string | null;
  /** Video style id (lib/config/videoContext.ts), or null/omitted for none picked. */
  style?: string | null;
}

/** Creates the ONE video this flow produces: one OpenAI call, one concept, one job, one plan. */
export async function createSingleVideo(sourceId: string, input: SingleVideoInput): Promise<BatchDto> {
  const context = input.context.trim();
  if (!context) throw new AppError("Describe the video you want first.", { category: "VALIDATION" });
  if (context.length > 4000) throw new AppError("That description is too long — keep it under 4000 characters.", { category: "VALIDATION" });

  const sourceRow = await sourceRepository.findById(sourceId);
  if (!sourceRow) throw new AppError("That source wasn't found.", { category: "NOT_FOUND" });
  if (sourceRow.status !== "READY") throw new AppError("This source hasn't finished extracting yet.", { category: "STATE" });

  if (input.platform && !getPlatformPreset(input.platform)) {
    throw new AppError("That platform isn't recognised.", { category: "VALIDATION" });
  }
  const platform = platformGuidanceFor(input.platform ?? null);

  if (input.category && !getVideoCategory(input.category)) {
    throw new AppError("That video category isn't recognised.", { category: "VALIDATION" });
  }
  if (input.style && !getVideoStyle(input.style)) {
    throw new AppError("That video style isn't recognised.", { category: "VALIDATION" });
  }
  const category = categoryGuidanceFor(input.category ?? null);
  const style = styleGuidanceFor(input.style ?? null);

  const settings = { videoModel: input.videoModel, aspectRatio: input.aspectRatio, resolution: input.resolution };
  const settingsIssues = validateVideoSettings(settings);
  if (settingsIssues.length) throw new AppError(settingsIssues[0].message, { category: "VALIDATION" });
  if (!(TARGET_DURATIONS as readonly number[]).includes(input.requestedDuration)) {
    throw new AppError(`Choose one of the offered target durations: ${TARGET_DURATIONS.join(", ")} seconds.`, { category: "VALIDATION" });
  }

  const structure = buildSceneDurations(input.requestedDuration, input.resolution);
  const { source } = await prepareSourceForAI(sourceId);
  const provider = getContentProvider();
  const overrides = await getPromptOverrides();

  const attemptNumber = await jobRepository.nextAttemptNumber({ sourceDocumentId: sourceId, kind: "SINGLE_VIDEO" });
  const attempt = await jobRepository.createAttempt({
    sourceDocumentId: sourceId,
    kind: "SINGLE_VIDEO",
    provider: provider.name,
    model: provider.model,
    status: "STARTED",
    attemptNumber,
    requestMetadata: JSON.stringify({ requestedDuration: input.requestedDuration, platform: input.platform ?? null, category: input.category ?? null, style: input.style ?? null }),
  });

  let result;
  try {
    result = await provider.generateSingleVideo({
      source,
      context,
      requirements: {
        targetDuration: structure.targetSeconds,
        sceneDurations: structure.durations,
        aspectRatio: input.aspectRatio,
        resolution: input.resolution,
        videoModel: input.videoModel,
      },
      platform,
      category,
      style,
      overrides,
    });
  } catch (error) {
    const app = toAppError(error, "We couldn't create this video.");
    await jobRepository.updateAttempt(attempt.id, { status: "FAILED", completedAt: new Date(), errorMessage: app.userMessage, errorDetail: app.technicalDetail });
    logger.error("singleVideo.failed", { sourceId, category: app.category, detail: app.technicalDetail });
    throw app;
  }

  const cost = await recordLlmActual("VIDEO_PLAN", result, "Single-call video (analysis + concept + plan)", { sourceDocumentId: sourceId, attemptId: attempt.id });
  await jobRepository.updateAttempt(attempt.id, {
    status: "COMPLETED",
    completedAt: new Date(),
    inputTokens: result.usage?.inputTokens,
    outputTokens: result.usage?.outputTokens,
    actualCost: cost,
  });

  const data = result.data;

  // ---- persist as a normal 1-concept batch/job, so every other screen (job details, plan editor, cost tracking) works unchanged ----

  const [concept] = await conceptRepository.replaceGenerated(sourceId, [
    {
      sourceDocumentId: sourceId,
      analysisId: null,
      title: data.title,
      description: data.description,
      videoAngle: data.videoAngle,
      whyThisWorks: data.whyThisWorks,
      keyTopics: JSON.stringify(data.keyTopics),
      targetAudience: data.targetAudience,
      suggestedHook: data.suggestedHook,
      suggestedFormat: data.suggestedFormat,
      estimatedDuration: input.requestedDuration,
      additionalInstructions: context,
      selected: true,
      displayOrder: 0,
      promptVersion: result.promptVersion,
    },
  ]);

  const [draft] = buildVideoJobDrafts([{ id: concept.id }], {
    requestedDuration: input.requestedDuration,
    aspectRatio: input.aspectRatio,
    resolution: input.resolution,
    videoModel: input.videoModel,
  });

  const batch = await batchRepository.create({
    sourceDocument: { connect: { id: sourceId } },
    selectedCount: 1,
    status: "DRAFT",
  });

  const job = await batchRepository.createJob({
    batch: { connect: { id: batch.id } },
    concept: { connect: { id: concept.id } },
    position: draft.position,
    status: "DRAFT",
    userInstructions: context,
    requestedDuration: draft.requestedDuration,
    aspectRatio: draft.aspectRatio,
    resolution: draft.resolution,
    videoModel: draft.videoModel,
    platform: input.platform ?? null,
    category: input.category ?? null,
    style: input.style ?? null,
  });

  const plan: VideoPlanOutput = coercePlanToStructure(
    {
      title: data.title,
      objective: data.objective,
      targetAudience: data.targetAudience,
      tone: data.tone,
      visualStyle: data.visualStyle,
      hook: data.hook,
      narrative: data.narrative,
      script: data.script,
      cta: data.cta,
      visualDirection: data.visualDirection,
      styleBible: data.styleBible,
      scenes: data.scenes,
    },
    structure.durations,
  );

  await jobRepository.createPlan(job.id, {
    planJson: JSON.stringify(plan),
    title: plan.title,
    objective: plan.objective,
    targetAudience: plan.targetAudience,
    duration: plan.scenes.reduce((s, sc) => s + sc.duration, 0),
    tone: plan.tone,
    visualStyle: plan.visualStyle,
    hook: plan.hook,
    script: plan.script,
    cta: plan.cta,
    status: "DRAFT",
    userEdited: false,
    provider: result.provider,
    model: result.model,
    promptVersion: result.promptVersion,
  });
  await jobRepository.update(job.id, { status: "PLAN_READY" });
  await refreshJobEstimate({
    jobId: job.id,
    videoModel: input.videoModel,
    resolution: input.resolution,
    sceneDurations: plan.scenes.map((s) => s.duration),
    sourceChars: source.text.length,
  });

  logger.info("singleVideo.created", { sourceId, batchId: batch.id, jobId: job.id, scenes: plan.scenes.length });
  return getBatch(batch.id);
}
