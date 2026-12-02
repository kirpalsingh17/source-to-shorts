/**
 * The simplified "upload + context" flow (server-only).
 *
 * One free-text box + a video count (1-4) replaces the browse-and-pick
 * concepts screen and the per-video customize screen. This file only covers
 * the concept step (analysis -> N concepts -> N VideoJobs); the caller is
 * responsible for calling analyzeSource() first if needed and
 * generatePlansForBatch() after, so the UI can show each as its own real,
 * separately-completed step instead of one opaque call — see
 * components/source/CreateVideosForm.tsx.
 *
 * Nothing here bypasses the underlying rule: one concept -> one VideoJob ->
 * one final video. createBatchFromSelection still enforces it.
 */

import "server-only";

import { getContentProvider } from "@/lib/ai";
import { MAX_VIDEOS_PER_BATCH } from "@/lib/config/models";
import { getPlatformPreset, platformGuidanceFor } from "@/lib/config/platforms";
import { AppError, toAppError } from "@/lib/domain/errors";
import type { BatchDto } from "@/lib/domain/dto";
import { conceptRepository } from "@/lib/db/repositories/concepts";
import { jobRepository } from "@/lib/db/repositories/jobs";
import { sourceRepository } from "@/lib/db/repositories/sources";
import { logger } from "@/lib/logging";
import type { ContentAnalysisOutput } from "@/lib/validation/schemas";
import { analyzeSource } from "./analysisService";
import { createBatchFromSelection, getBatch } from "./batchService";
import { recordLlmActual } from "./costService";
import { prepareSourceForAI } from "./sourceService";

export interface QuickCreateInput {
  context: string;
  videoCount: number;
  requestedDuration?: number;
  aspectRatio?: string;
  resolution?: string;
  videoModel?: string;
  /** Platform preset id from lib/config/platforms.ts, or null/omitted for "general". */
  platform?: string | null;
}

/**
 * Turns a source + free-text context into `videoCount` independent VideoJobs
 * (concepts step only — no plans yet). Analysis runs automatically if it
 * hasn't already (defence in depth; the UI normally calls analyzeSource()
 * itself first so that step is visible on its own).
 */
export async function createConceptsAndBatch(sourceId: string, input: QuickCreateInput): Promise<BatchDto> {
  const context = input.context.trim();
  if (!context) throw new AppError("Describe the video(s) you want first.", { category: "VALIDATION" });
  if (context.length > 4000) throw new AppError("That description is too long — keep it under 4000 characters.", { category: "VALIDATION" });

  const count = Math.round(input.videoCount);
  if (!Number.isFinite(count) || count < 1 || count > MAX_VIDEOS_PER_BATCH) {
    throw new AppError(`Choose between 1 and ${MAX_VIDEOS_PER_BATCH} videos.`, { category: "VALIDATION" });
  }

  if (input.platform && !getPlatformPreset(input.platform)) {
    throw new AppError("That platform isn't recognised.", { category: "VALIDATION" });
  }
  const platform = platformGuidanceFor(input.platform);

  const sourceRow = await sourceRepository.findById(sourceId);
  if (!sourceRow) throw new AppError("That source wasn't found.", { category: "NOT_FOUND" });
  if (sourceRow.status !== "READY") throw new AppError("This source hasn't finished extracting yet.", { category: "STATE" });

  // Analysis feeds concept generation; run it automatically if it hasn't happened yet.
  let analysisRow = await sourceRepository.latestAnalysis(sourceId);
  if (!analysisRow || analysisRow.status !== "READY" || !analysisRow.analysisJson) {
    await analyzeSource(sourceId);
    analysisRow = await sourceRepository.latestAnalysis(sourceId);
  }
  if (!analysisRow?.analysisJson) {
    throw new AppError("Content analysis didn't complete, so videos can't be planned yet. Please retry.", { category: "STATE" });
  }
  const analysis = JSON.parse(analysisRow.analysisJson) as ContentAnalysisOutput;

  const { source } = await prepareSourceForAI(sourceId);
  const provider = getContentProvider();

  const attemptNumber = await jobRepository.nextAttemptNumber({ sourceDocumentId: sourceId, kind: "CONCEPTS" });
  const attempt = await jobRepository.createAttempt({
    sourceDocumentId: sourceId,
    kind: "CONCEPTS",
    provider: provider.name,
    model: provider.model,
    status: "STARTED",
    attemptNumber,
    requestMetadata: JSON.stringify({ mode: "quick", count, platform: input.platform ?? null }),
  });

  try {
    const result = await provider.generateQuickConcepts({ source, analysis, context, count, platform });
    const cost = await recordLlmActual("CONCEPTS", result, "Video concepts from your description", { sourceDocumentId: sourceId, attemptId: attempt.id });
    await jobRepository.updateAttempt(attempt.id, {
      status: "COMPLETED",
      completedAt: new Date(),
      inputTokens: result.usage?.inputTokens,
      outputTokens: result.usage?.outputTokens,
      actualCost: cost,
    });

    // Replaces any stale unselected/unedited/job-less concepts and adds these,
    // pre-selected so createBatchFromSelection below picks them up directly.
    await conceptRepository.replaceGenerated(
      sourceId,
      result.data.concepts.map((c, i) => ({
        sourceDocumentId: sourceId,
        analysisId: analysisRow!.id,
        title: c.title,
        description: c.shortDescription,
        videoAngle: c.videoAngle,
        whyThisWorks: c.whyThisWorks,
        keyTopics: JSON.stringify(c.keyTopics),
        targetAudience: c.targetAudience,
        suggestedHook: c.suggestedHook,
        suggestedFormat: c.suggestedFormat,
        estimatedDuration: c.estimatedDurationSeconds,
        additionalInstructions: context,
        selected: true,
        displayOrder: i,
        promptVersion: result.promptVersion,
      })),
    );
    logger.info("quickCreate.concepts", { sourceId, count: result.data.concepts.length });
  } catch (error) {
    const app = toAppError(error, "We couldn't turn your description into video concepts.");
    await jobRepository.updateAttempt(attempt.id, { status: "FAILED", completedAt: new Date(), errorMessage: app.userMessage, errorDetail: app.technicalDetail });
    logger.error("quickCreate.concepts.failed", { sourceId, category: app.category, detail: app.technicalDetail });
    throw app;
  }

  // One VideoJob per concept, exactly like the full flow (never merged).
  const batch = await createBatchFromSelection(sourceId, {
    requestedDuration: input.requestedDuration,
    aspectRatio: input.aspectRatio,
    resolution: input.resolution,
    videoModel: input.videoModel,
  });

  // The user's own words also ride along as each job's explicit instructions,
  // reinforcing what the concept already carries. The platform id is persisted
  // too, so the plan-writing step (a later, separate call) can look up the
  // same guidance and so it stays visible on the job afterwards.
  for (const job of batch.jobs) {
    await jobRepository.update(job.id, { userInstructions: context, platform: input.platform ?? null });
  }

  // Plan generation is a separate step (POST /api/batches/:id/plans), called
  // next by the client so it shows as its own real, visible stage.
  // Re-fetch: `batch` above is a snapshot taken before the per-job update
  // loop just ran, so it would otherwise return stale userInstructions/platform.
  return getBatch(batch.id);
}
