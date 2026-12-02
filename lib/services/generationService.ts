/**
 * Job generation state machine (server-only).
 *
 *   CONFIRMED -> SCENE_PLANNING -> GENERATING -> ASSEMBLING -> COMPLETED
 *                                              \-> FAILED (stage recorded)
 *
 * `advanceJob` is called from the poll endpoints. It polls in-flight scene
 * operations (by their persisted operation ids), downloads finished clips,
 * starts the next pending scenes (bounded by VEO_SCENE_CONCURRENCY), and when
 * every scene of THIS job is done, assembles THIS job's clips into final.mp4.
 * Concurrent polls for one job share a single unit of work.
 *
 * IMPORTANT: each VideoJob is one concept and one final video. Assembly here
 * only ever concatenates the scenes of the job being advanced.
 */

import "server-only";

import fs from "node:fs/promises";

import { getVideoProvider } from "@/lib/ai";
import { isDemoOperation } from "@/lib/ai/demo/demoVideoProvider";
import type { VideoClipRequest, VideoProvider } from "@/lib/ai/types";
import { getAiMode, getSceneConcurrency } from "@/lib/config/env";
import { AppError, toAppError } from "@/lib/domain/errors";
import type { JobDto } from "@/lib/domain/dto";
import { computeRetryPlan } from "@/lib/domain/retry";
import { assertTransition, isJobActive, type FailedStage, type JobStatus, type SceneStatus } from "@/lib/domain/status";
import { jobRepository, type JobWithRelations } from "@/lib/db/repositories/jobs";
import { logger } from "@/lib/logging";
import { assembleClips } from "@/lib/video/assembler";
import { probeMedia } from "@/lib/video/ffmpeg";
import {
  absoluteFinalPath,
  absoluteReferencePath,
  absoluteScenePath,
  ensureJobDirectory,
  extensionForMimeType,
  fileExists,
  listReferenceFiles,
  publicFinalPath,
  publicScenePath,
  removeFile,
  removeJobDirectory,
  removeReferenceDirectory,
} from "@/lib/video/storage";
import type { PlanScene, VideoPlanOutput } from "@/lib/validation/schemas";
import { recordAssemblyActual, recordVeoActual, refreshJobActualTotal } from "./costService";
import { toJobDto } from "./serializers";

/** Ids currently being advanced, so concurrent polls share one unit of work. */
const inFlight = new Map<string, Promise<JobWithRelations>>();

/** A scene stuck far past any plausible Veo runtime is failed. */
const MAX_SCENE_MS = 15 * 60 * 1000;

async function loadJob(jobId: string): Promise<JobWithRelations> {
  const job = await jobRepository.findById(jobId);
  if (!job) throw new AppError("That video wasn't found.", { category: "NOT_FOUND" });
  return job;
}

async function failJob(jobId: string, stage: FailedStage, error: AppError): Promise<void> {
  await jobRepository.update(jobId, {
    status: "FAILED",
    failedStage: stage,
    errorMessage: error.userMessage,
    errorDetail: error.technicalDetail ?? null,
  });
  logger.error("job.failed", { jobId, stage, category: error.category, detail: error.technicalDetail });
}

// ---------------------------------------------------------------------------
// Start: scene planning, then kick off generation
// ---------------------------------------------------------------------------

export async function startJob(jobId: string): Promise<JobDto> {
  const job = await loadJob(jobId);
  const status = job.status as JobStatus;
  assertTransition(status, "SCENE_PLANNING");
  const plan = job.plans.find((p) => p.id === job.currentPlanId);
  if (!plan) throw new AppError("This video has no confirmed plan.", { category: "STATE" });

  await jobRepository.update(jobId, {
    status: "SCENE_PLANNING",
    failedStage: null,
    errorMessage: null,
    errorDetail: null,
    startedAt: job.startedAt ?? new Date(),
  });

  // No AI call here: the confirmed plan already carries every Veo-ready field
  // per scene (visualPrompt/camera/lighting/environment/characters/continuity),
  // generated together with the plan itself. This step just turns those into
  // VideoScene rows — by the time you confirm, planning is already finished.
  try {
    const planData = JSON.parse(plan.planJson) as VideoPlanOutput;
    await removeJobDirectory(jobId).catch(() => undefined);
    await jobRepository.deleteAssets({ videoJobId: jobId });
    await jobRepository.replaceScenes(jobId, planData.scenes.map(planSceneToRow));
    await jobRepository.update(jobId, { status: "GENERATING" });
    logger.info("job.scenes.prepared", { jobId, scenes: planData.scenes.length });
  } catch (error) {
    const app = toAppError(error, "We couldn't prepare this video's scenes from its plan.");
    await failJob(jobId, "SCENE_PLAN", app);
    return getJobDto(jobId);
  }

  // Start the first scene(s) right away so the dashboard shows movement.
  const advanced = await advanceJob(jobId);
  return toJobDto(advanced);
}

/** A confirmed plan's scene -> the VideoScene row it becomes. Exported for the extend flow. */
export function planSceneToRow(s: PlanScene, i: number) {
  return {
    sceneIndex: i,
    duration: s.duration,
    narration: s.narration,
    visualPrompt: s.visualPrompt,
    camera: s.camera,
    lighting: s.lighting,
    environment: s.environment,
    characters: s.characters,
    continuity: s.continuity,
    transition: s.transition,
    status: "PENDING" as const,
  };
}

async function getJobDto(jobId: string): Promise<JobDto> {
  return toJobDto(await loadJob(jobId));
}

// ---------------------------------------------------------------------------
// Advance (called on every poll)
// ---------------------------------------------------------------------------

export async function advanceJob(jobId: string): Promise<JobWithRelations> {
  const job = await loadJob(jobId);
  if (!isJobActive(job.status as JobStatus) || job.status === "SCENE_PLANNING") return job;

  const existing = inFlight.get(jobId);
  if (existing) return existing;

  const work = advanceInternal(job).finally(() => inFlight.delete(jobId));
  inFlight.set(jobId, work);
  return work;
}

async function advanceInternal(job: JobWithRelations): Promise<JobWithRelations> {
  if (job.status === "ASSEMBLING") {
    await assembleJob(job);
    return loadJob(job.id);
  }
  if (job.status !== "GENERATING") return job;

  const provider = getVideoProvider();

  // 1. Poll every in-flight scene.
  for (const scene of job.scenes) {
    if (scene.status === "GENERATING" || scene.status === "DOWNLOADING") {
      await pollScene(job, scene, provider);
    }
  }

  // 2. Re-read and start pending scenes while under the concurrency limit.
  let fresh = await loadJob(job.id);
  if (fresh.status !== "GENERATING") return fresh;

  const failed = fresh.scenes.find((s) => s.status === "FAILED");
  if (failed) {
    await failJob(
      fresh.id,
      "GENERATION",
      new AppError(`Scene ${failed.sceneIndex + 1} failed: ${failed.errorMessage ?? "unknown error"}`, {
        category: "PROVIDER",
        technicalDetail: failed.errorDetail ?? undefined,
      }),
    );
    return loadJob(fresh.id);
  }

  const limit = getSceneConcurrency();
  let running = fresh.scenes.filter((s) => s.status === "GENERATING" || s.status === "DOWNLOADING").length;
  for (const scene of fresh.scenes) {
    if (running >= limit) break;
    if (scene.status !== "PENDING") continue;
    const ok = await startScene(fresh, scene, provider);
    if (!ok) return loadJob(fresh.id);
    running++;
  }

  // 3. Everything done? Assemble this job's clips.
  fresh = await loadJob(job.id);
  if (fresh.status === "GENERATING" && fresh.scenes.length > 0 && fresh.scenes.every((s) => s.status === "COMPLETED")) {
    await jobRepository.update(fresh.id, { status: "ASSEMBLING" });
    fresh = await loadJob(fresh.id);
    await assembleJob(fresh);
    return loadJob(fresh.id);
  }
  return fresh;
}

type SceneRow = JobWithRelations["scenes"][number];

/**
 * Extend flow: the video model continues from the PREVIOUS scene. The two
 * providers extend in completely different ways:
 *   - Veo has no memory of its own generations, so it needs the previous
 *     clip's actual bytes resent, and forces 720p regardless of the job's
 *     own settings.
 *   - Gemini Omni Flash is stateful: passing the previous scene's own
 *     operation id as `previous_interaction_id` continues that exact
 *     generation via multi-turn chaining, no file involved. (Its
 *     upload-a-file-then-reference-it path for extend currently hits a
 *     backend bug on Google's side - a malformed internal "blobstore://" URI
 *     - so this is the only extend path used for it.) No forced resolution.
 *
 * Direct-generation jobs (image-to-video, video edit - see
 * directGenerationService.ts) skip the document/plan pipeline entirely, but
 * still produce exactly one VideoScene, built here from job.creationMethod.
 */
async function buildClipRequest(job: JobWithRelations, scene: SceneRow): Promise<VideoClipRequest> {
  const meta = { jobId: job.id, sceneId: scene.id, sceneIndex: scene.sceneIndex };

  if (job.creationMethod === "IMAGE_TO_VIDEO") {
    const files = await listReferenceFiles(job.id);
    if (files.length === 0) throw new AppError("This job is missing its reference image(s).", { category: "ASSEMBLY", retryable: false });
    const referenceImages = await Promise.all(
      files.map(async (f) => ({ base64: (await fs.readFile(f.path)).toString("base64"), mimeType: f.mimeType })),
    );
    return {
      prompt: scene.visualPrompt,
      durationSeconds: scene.duration,
      aspectRatio: job.aspectRatio,
      resolution: job.resolution,
      videoModel: job.videoModel,
      // No explicit task - with 2+ images this could be first/last-frame
      // interpolation or multi-subject reference, not plain image_to_video,
      // and Google's own docs examples for all of these rely on auto-detection
      // from the images + prompt wording rather than an explicit task.
      referenceImages,
      meta,
    };
  }

  if (job.creationMethod === "VIDEO_EDIT_UPLOAD") {
    if (!job.referenceMimeType) throw new AppError("This job is missing its source video.", { category: "ASSEMBLY", retryable: false });
    const refPath = absoluteReferencePath(job.id, extensionForMimeType(job.referenceMimeType));
    if (!(await fileExists(refPath))) throw new AppError("This job's source video is missing on disk.", { category: "ASSEMBLY", retryable: false });
    const bytes = await fs.readFile(refPath);
    // The video is always reference-1 (written by createVideoEditFromUpload);
    // an optional character reference photo, if present, is reference-2+ -
    // see "extending with reference media" in omniFlashProvider.ts.
    const [, ...characterFiles] = await listReferenceFiles(job.id);
    const referenceImages = characterFiles.length
      ? await Promise.all(characterFiles.map(async (f) => ({ base64: (await fs.readFile(f.path)).toString("base64"), mimeType: f.mimeType })))
      : undefined;
    return {
      prompt: scene.visualPrompt,
      durationSeconds: scene.duration,
      aspectRatio: job.aspectRatio,
      resolution: job.resolution,
      videoModel: job.videoModel,
      // No explicit task - Google's own "edit your own videos" example omits
      // it too, relying on the video input + revision-flavoured text alone.
      editSourceVideo: { base64: bytes.toString("base64"), mimeType: job.referenceMimeType },
      referenceImages,
      meta,
    };
  }

  if (job.creationMethod === "VIDEO_EDIT_EXISTING") {
    if (!job.editSourceOperationId) throw new AppError("This job has no recorded source scene to edit.", { category: "ASSEMBLY", retryable: false });
    // Optional character reference photo (unverified combination - see
    // directGenerationService.ts#VideoEditExistingInput#characterImage).
    const characterFiles = await listReferenceFiles(job.id);
    const referenceImages = characterFiles.length
      ? await Promise.all(characterFiles.map(async (f) => ({ base64: (await fs.readFile(f.path)).toString("base64"), mimeType: f.mimeType })))
      : undefined;
    return {
      prompt: scene.visualPrompt,
      durationSeconds: scene.duration,
      aspectRatio: job.aspectRatio,
      resolution: job.resolution,
      videoModel: job.videoModel,
      // No explicit task here - the API rejects previous_interaction_id
      // combined with a task ("previous_interaction_id is not allowed when
      // video task is set"). Edit vs. extend is inferred from the prompt
      // text alone, same as the existing extend flow already relies on.
      previousOperationId: job.editSourceOperationId,
      referenceImages,
      meta,
    };
  }

  if (!scene.isExtension) {
    return {
      prompt: scene.visualPrompt,
      durationSeconds: scene.duration,
      aspectRatio: job.aspectRatio,
      resolution: job.resolution,
      videoModel: job.videoModel,
      meta,
    };
  }

  const previousIndex = scene.sceneIndex - 1;
  const isVeo = !job.videoModel.startsWith("gemini-omni");

  if (!isVeo) {
    const previousScene = job.scenes.find((s) => s.sceneIndex === previousIndex);
    if (!previousScene?.veoOperationId) {
      throw new AppError(`Can't extend: scene ${previousIndex + 1} has no recorded operation to continue from.`, { category: "ASSEMBLY", retryable: false });
    }
    return {
      prompt: scene.visualPrompt,
      durationSeconds: scene.duration,
      aspectRatio: job.aspectRatio,
      resolution: job.resolution,
      videoModel: job.videoModel,
      previousOperationId: previousScene.veoOperationId,
      meta: { jobId: job.id, sceneId: scene.id, sceneIndex: scene.sceneIndex },
    };
  }

  const previousPath = absoluteScenePath(job.id, previousIndex);
  if (!(await fileExists(previousPath))) {
    throw new AppError(`Can't extend: the clip for scene ${previousIndex + 1} is missing on disk.`, { category: "ASSEMBLY", retryable: false });
  }
  const bytes = await fs.readFile(previousPath);
  return {
    prompt: scene.visualPrompt,
    durationSeconds: scene.duration,
    aspectRatio: job.aspectRatio,
    resolution: "720p",
    videoModel: job.videoModel,
    sourceVideo: { base64: bytes.toString("base64") },
    meta: { jobId: job.id, sceneId: scene.id, sceneIndex: scene.sceneIndex },
  };
}

/** Returns false when the job was failed as a result. */
async function startScene(job: JobWithRelations, scene: SceneRow, provider: VideoProvider): Promise<boolean> {
  const attemptNumber = await jobRepository.nextAttemptNumber({ sceneId: scene.id, kind: "VEO_CLIP" });
  const attempt = await jobRepository.createAttempt({
    job: { connect: { id: job.id } },
    scene: { connect: { id: scene.id } },
    kind: "VEO_CLIP",
    provider: provider.name,
    model: job.videoModel,
    status: "STARTED",
    attemptNumber,
    requestMetadata: JSON.stringify({ duration: scene.duration, aspectRatio: job.aspectRatio, resolution: job.resolution }),
  });
  try {
    const { operationId } = await provider.startClip(await buildClipRequest(job, scene));
    await jobRepository.updateScene(scene.id, {
      status: "GENERATING",
      veoOperationId: operationId,
      startedAt: new Date(),
      errorMessage: null,
      errorDetail: null,
    });
    await jobRepository.updateAttempt(attempt.id, { operationId });
    return true;
  } catch (error) {
    const app = toAppError(error, "We couldn't start this scene.");
    await jobRepository.updateAttempt(attempt.id, { status: "FAILED", completedAt: new Date(), errorMessage: app.userMessage, errorDetail: app.technicalDetail });
    await jobRepository.updateScene(scene.id, { status: "FAILED", errorMessage: app.userMessage, errorDetail: app.technicalDetail ?? null });
    await failJob(job.id, "GENERATION", new AppError(`Scene ${scene.sceneIndex + 1} failed: ${app.userMessage}`, { category: app.category, technicalDetail: app.technicalDetail }));
    return false;
  }
}

async function pollScene(job: JobWithRelations, scene: SceneRow, provider: VideoProvider): Promise<void> {
  const operationId = scene.veoOperationId;
  const attempt = [...job.attempts].reverse().find((a) => a.sceneId === scene.id && a.kind === "VEO_CLIP" && a.status === "STARTED");

  const fail = async (app: AppError) => {
    if (attempt) {
      await jobRepository.updateAttempt(attempt.id, { status: "FAILED", completedAt: new Date(), errorMessage: app.userMessage, errorDetail: app.technicalDetail });
    }
    await jobRepository.updateScene(scene.id, { status: "FAILED", errorMessage: app.userMessage, errorDetail: app.technicalDetail ?? null, completedAt: new Date() });
    logger.warn("scene.failed", { jobId: job.id, sceneId: scene.id, sceneIndex: scene.sceneIndex, operationId, category: app.category, detail: app.technicalDetail });
  };

  if (!operationId) {
    await fail(new AppError("This scene has no generation operation recorded.", { category: "STATE" }));
    return;
  }

  // Never let a demo operation be polled by Veo, or vice versa.
  const demoOp = isDemoOperation(operationId);
  if (demoOp !== (getAiMode() === "demo")) {
    await fail(
      new AppError(
        demoOp
          ? "This scene was started in demo mode. Switch AI_MODE=demo to finish it, or retry the scene in real mode."
          : "This scene was started in real mode. Switch AI_MODE=real to finish it, or retry the scene in demo mode.",
        { category: "CONFIGURATION" },
      ),
    );
    return;
  }

  if (scene.startedAt && Date.now() - scene.startedAt.getTime() > MAX_SCENE_MS) {
    await fail(new AppError("This scene took too long to generate and was stopped. Retry the scene.", { category: "TIMEOUT" }));
    return;
  }

  const request = await buildClipRequest(job, scene);
  let state;
  try {
    state = await provider.getOperation(operationId, request);
  } catch (error) {
    const app = toAppError(error);
    // Transient polling problems (rate limits, network blips) keep the scene
    // alive so the next poll can retry. Anything the provider has already
    // told us won't change on retry (bad config, a rejected/malformed
    // request) fails the scene now instead of polling the same failure
    // forever - see the "keeps showing generating" bug this fixed.
    if (app.category === "CONFIGURATION" || app.retryable === false) await fail(app);
    else logger.warn("scene.poll.transient", { jobId: job.id, sceneId: scene.id, category: app.category, detail: app.technicalDetail });
    return;
  }

  if (!state.done) return;
  if (state.errorMessage || !state.video) {
    await fail(new AppError(state.errorMessage ?? "Veo returned no clip for this scene.", { category: "PROVIDER", technicalDetail: state.errorDetail }));
    return;
  }

  await jobRepository.updateScene(scene.id, { status: "DOWNLOADING" });
  try {
    await ensureJobDirectory(job.id);
    const destination = absoluteScenePath(job.id, scene.sceneIndex);
    await removeFile(destination).catch(() => undefined);
    await provider.download(state.video, destination, request);
    const info = await probeMedia(destination);
    const isDemo = provider.name === "demo";
    const asset = await jobRepository.createAsset({
      job: { connect: { id: job.id } },
      scene: { connect: { id: scene.id } },
      assetType: "SCENE",
      filePath: publicScenePath(job.id, scene.sceneIndex),
      duration: info.duration,
      width: info.width,
      height: info.height,
      fileSize: info.fileSize,
      status: "READY",
      isDemo,
    });
    const cost = await recordVeoActual({
      videoJobId: job.id,
      sceneId: scene.id,
      attemptId: attempt?.id,
      videoModel: job.videoModel,
      resolution: request.resolution,
      generatedSeconds: info.duration ?? scene.duration,
      isDemo,
    });
    // A provider that ran the generation behind a local handle (Omni Flash -
    // see omniFlashProvider.ts) only learns Google's real interaction id at
    // completion. Persist THAT over the handle: extend / edit-existing chain
    // from scene.veoOperationId via previous_interaction_id, which must be
    // the real generation, not our placeholder.
    const durableOperationId = state.operationId ?? operationId;
    await jobRepository.updateScene(scene.id, { status: "COMPLETED", assetId: asset.id, completedAt: new Date(), veoOperationId: durableOperationId });
    if (attempt) {
      await jobRepository.updateAttempt(attempt.id, { status: "COMPLETED", completedAt: new Date(), actualCost: cost, operationId: durableOperationId });
    }
    await refreshJobActualTotal(job.id);
    logger.info("scene.completed", {
      jobId: job.id,
      sceneId: scene.id,
      sceneIndex: scene.sceneIndex,
      operationId: durableOperationId,
      seconds: info.duration,
      provider: provider.name,
    });
  } catch (error) {
    await fail(toAppError(error, "We couldn't save the finished clip. Retry the scene."));
  }
}

// ---------------------------------------------------------------------------
// Assembly (within ONE job only)
// ---------------------------------------------------------------------------

async function assembleJob(job: JobWithRelations): Promise<void> {
  const attemptNumber = await jobRepository.nextAttemptNumber({ videoJobId: job.id, kind: "ASSEMBLY" });
  const attempt = await jobRepository.createAttempt({
    job: { connect: { id: job.id } },
    kind: "ASSEMBLY",
    provider: "ffmpeg",
    status: "STARTED",
    attemptNumber,
  });
  try {
    const scenes = [...job.scenes].sort((a, b) => a.sceneIndex - b.sceneIndex);
    const clipPaths: string[] = [];
    for (const scene of scenes) {
      const p = absoluteScenePath(job.id, scene.sceneIndex);
      if (!(await fileExists(p))) {
        throw new AppError(`The clip for scene ${scene.sceneIndex + 1} is missing on disk. Retry that scene.`, { category: "ASSEMBLY" });
      }
      clipPaths.push(p);
    }
    const output = absoluteFinalPath(job.id);
    await removeFile(output).catch(() => undefined);
    const result = await assembleClips({
      jobId: job.id,
      clipPaths,
      outputPath: output,
      aspectRatio: job.aspectRatio,
      resolution: job.resolution,
    });
    await jobRepository.deleteAssets({ videoJobId: job.id, assetType: "FINAL_VIDEO" });
    const asset = await jobRepository.createAsset({
      job: { connect: { id: job.id } },
      assetType: "FINAL_VIDEO",
      filePath: publicFinalPath(job.id),
      duration: result.duration,
      width: result.width,
      height: result.height,
      fileSize: result.fileSize,
      status: "READY",
      isDemo: job.scenes.some((s) => s.assets.some((a) => a.isDemo)),
    });
    await recordAssemblyActual(job.id);
    await jobRepository.updateAttempt(attempt.id, { status: "COMPLETED", completedAt: new Date(), actualCost: 0 });
    await jobRepository.update(job.id, {
      status: "COMPLETED",
      finalAssetId: asset.id,
      completedAt: new Date(),
      errorMessage: null,
      errorDetail: null,
      failedStage: null,
    });
    await refreshJobActualTotal(job.id);
    logger.info("job.completed", { jobId: job.id, clips: clipPaths.length, seconds: result.duration });
  } catch (error) {
    const app = toAppError(error, "Final assembly failed.");
    await jobRepository.updateAttempt(attempt.id, { status: "FAILED", completedAt: new Date(), errorMessage: app.userMessage, errorDetail: app.technicalDetail });
    await failJob(job.id, "ASSEMBLY", app);
  }
}

// ---------------------------------------------------------------------------
// Retry / cancel / delete
// ---------------------------------------------------------------------------

export async function retryJob(jobId: string, sceneId?: string | null): Promise<JobDto> {
  const job = await loadJob(jobId);
  const plan = computeRetryPlan(
    { status: job.status as JobStatus, failedStage: (job.failedStage as FailedStage | null) ?? null },
    job.scenes.map((s) => ({ id: s.id, status: s.status as SceneStatus })),
    sceneId,
  );
  logger.info("job.retry", { jobId, sceneId, next: plan.nextStatus, resets: plan.resetSceneIds.length });

  if (plan.nextStatus === "PLAN_GENERATING") {
    const { generatePlanForJob } = await import("./planService");
    return generatePlanForJob(jobId);
  }
  if (plan.nextStatus === "SCENE_PLANNING") {
    await jobRepository.update(jobId, { status: "CONFIRMED", failedStage: null, errorMessage: null, errorDetail: null });
    return startJob(jobId);
  }

  for (const id of plan.resetSceneIds) {
    await jobRepository.updateScene(id, {
      status: "PENDING",
      veoOperationId: null,
      assetId: null,
      errorMessage: null,
      errorDetail: null,
      startedAt: null,
      completedAt: null,
    });
    await jobRepository.deleteAssets({ sceneId: id });
  }
  await jobRepository.update(jobId, { status: plan.nextStatus, failedStage: null, errorMessage: null, errorDetail: null });
  const advanced = await advanceJob(jobId);
  return toJobDto(advanced);
}

export async function cancelJob(jobId: string): Promise<JobDto> {
  const job = await loadJob(jobId);
  assertTransition(job.status as JobStatus, "CANCELLED");
  await jobRepository.update(jobId, { status: "CANCELLED", errorMessage: null, errorDetail: null, completedAt: new Date() });
  logger.info("job.cancelled", { jobId });
  return getJobDto(jobId);
}

export async function deleteJob(jobId: string): Promise<void> {
  const job = await loadJob(jobId);
  await removeJobDirectory(jobId).catch((error) => logger.warn("job.delete.files", { jobId, detail: String(error) }));
  await removeReferenceDirectory(jobId).catch((error) => logger.warn("job.delete.reference", { jobId, detail: String(error) }));
  await jobRepository.delete(jobId);
  logger.info("job.deleted", { jobId, batchId: job.batchId });
}

