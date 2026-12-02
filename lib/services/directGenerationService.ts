/**
 * Direct-generation flows (server-only): a direct text prompt (no document),
 * image-to-video, and video editing.
 *
 * None of these need a document, analysis, concept or AI-written plan — the
 * user's own text IS the visual prompt, sent to Gemini Omni Flash as-is, at
 * zero content-AI cost. They still persist as a normal 1-concept
 * VideoBatch -> VideoJob shape (with a minimal synthetic
 * SourceDocument/VideoConcept/VideoPlan) purely so every other screen —
 * History, job details, cost tracking, retry — keeps working exactly as it
 * does for the document-based flow. lib/services/generationService.ts#
 * buildClipRequest reads job.creationMethod to know how to build the actual
 * video request (TEXT_DIRECT needs no special handling there at all - it's
 * exactly the same plain text_to_video request the document-based flow ends
 * up building, just skipping the OpenAI planning call that normally produces
 * the prompt).
 */

import "server-only";

import fs from "node:fs/promises";
import path from "node:path";

import { CLIP_DURATIONS, MAX_UPLOAD_BYTES, validateVideoSettings } from "@/lib/config/models";
import { getVideoCategory, getVideoStyle, videoContextPrefix } from "@/lib/config/videoContext";
import { AppError } from "@/lib/domain/errors";
import type { BatchDto } from "@/lib/domain/dto";
import { buildVideoJobDrafts } from "@/lib/domain/jobs";
import { batchRepository } from "@/lib/db/repositories/batches";
import { conceptRepository } from "@/lib/db/repositories/concepts";
import { jobRepository } from "@/lib/db/repositories/jobs";
import { sourceRepository } from "@/lib/db/repositories/sources";
import { logger } from "@/lib/logging";
import { extractFrame } from "@/lib/video/ffmpeg";
import { absoluteFinalPath, absoluteReferencePath, ensureReferenceDirectory, extensionForMimeType, fileExists, tempDirectory } from "@/lib/video/storage";
import type { VideoPlanOutput } from "@/lib/validation/schemas";
import { refreshJobEstimate } from "./costService";
import { getBatch } from "./batchService";

const IMAGE_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const VIDEO_MIME_TYPES = new Set(["video/mp4", "video/quicktime", "video/webm"]);

type CreationMethod = "TEXT_DIRECT" | "IMAGE_TO_VIDEO" | "VIDEO_EDIT_UPLOAD" | "VIDEO_EDIT_EXISTING";

const METHOD_LABEL: Record<CreationMethod, string> = {
  TEXT_DIRECT: "Direct prompt",
  IMAGE_TO_VIDEO: "Image to video",
  VIDEO_EDIT_UPLOAD: "Video edit (uploaded)",
  VIDEO_EDIT_EXISTING: "Video edit (existing video)",
};

function validatePrompt(prompt: string): string {
  const trimmed = prompt.trim();
  if (!trimmed) throw new AppError("Describe what you want first.", { category: "VALIDATION" });
  if (trimmed.length > 2000) throw new AppError("Keep the description under 2000 characters.", { category: "VALIDATION" });
  return trimmed;
}

/** No separate AI planning step here to inject category/style into, so it's validated then folded straight into the prompt sent to the video model — see videoContextPrefix. */
function applyVideoContext(prompt: string, categoryId: string | null | undefined, styleId: string | null | undefined): string {
  if (categoryId && !getVideoCategory(categoryId)) throw new AppError("That video category isn't recognised.", { category: "VALIDATION" });
  if (styleId && !getVideoStyle(styleId)) throw new AppError("That video style isn't recognised.", { category: "VALIDATION" });
  const prefix = videoContextPrefix(categoryId, styleId);
  return prefix ? `${prefix}\n\n${prompt}` : prompt;
}

/**
 * Pulls one frame from a video file to re-seed a fresh image-to-video
 * generation — used when "output it differently" needs a duration/aspect
 * ratio/resolution that edit mode's API flatly refuses to change on a
 * request that has a video in its input (see omniFlashProvider.ts).
 */
async function extractFrameFromVideoFile(videoPath: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const dir = await tempDirectory("reformat-frame");
  try {
    const framePath = path.join(dir, "frame.jpg");
    await extractFrame(videoPath, framePath);
    return { buffer: await fs.readFile(framePath), mimeType: "image/jpeg" };
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Same as extractFrameFromVideoFile, for a video that only exists as an in-memory upload so far. */
async function extractFrameFromVideoBuffer(videoBuffer: Buffer, mimeType: string): Promise<{ buffer: Buffer; mimeType: string }> {
  const dir = await tempDirectory("reformat-upload");
  try {
    const videoPath = path.join(dir, `source.${extensionForMimeType(mimeType)}`);
    await fs.writeFile(videoPath, videoBuffer);
    return await extractFrameFromVideoFile(videoPath);
  } finally {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Validates the output settings for a "reformat" (frame + fresh generation) request. */
function validateReformatSettings(videoModel: string, aspectRatio: string, resolution: string, requestedDuration: number): void {
  const settingsIssues = validateVideoSettings({ videoModel, aspectRatio, resolution });
  if (settingsIssues.length) throw new AppError(settingsIssues[0].message, { category: "VALIDATION" });
  if (!(CLIP_DURATIONS as readonly number[]).includes(requestedDuration)) {
    throw new AppError(`Choose one of the offered lengths: ${CLIP_DURATIONS.join(", ")} seconds.`, { category: "VALIDATION" });
  }
}

interface PersistInput {
  sourceId: string;
  title: string;
  prompt: string;
  requestedDuration: number;
  aspectRatio: string;
  resolution: string;
  videoModel: string;
  creationMethod: CreationMethod;
  editSourceOperationId?: string | null;
  referenceMimeType?: string | null;
}

/** Shared persistence: one synthetic concept -> one batch -> one job -> one single-scene plan. */
async function persistDirectJob(input: PersistInput): Promise<BatchDto> {
  const [concept] = await conceptRepository.replaceGenerated(input.sourceId, [
    {
      sourceDocumentId: input.sourceId,
      analysisId: null,
      title: input.title,
      description: input.prompt,
      videoAngle: METHOD_LABEL[input.creationMethod],
      whyThisWorks: "Directly generated — this mode skips content analysis.",
      keyTopics: JSON.stringify([]),
      targetAudience: "N/A",
      suggestedHook: input.prompt.slice(0, 120),
      suggestedFormat: METHOD_LABEL[input.creationMethod],
      estimatedDuration: input.requestedDuration,
      additionalInstructions: input.prompt,
      selected: true,
      displayOrder: 0,
      promptVersion: null,
    },
  ]);

  const [draft] = buildVideoJobDrafts([{ id: concept.id }], {
    requestedDuration: input.requestedDuration,
    aspectRatio: input.aspectRatio,
    resolution: input.resolution,
    videoModel: input.videoModel,
  });

  const batch = await batchRepository.create({
    sourceDocument: { connect: { id: input.sourceId } },
    selectedCount: 1,
    status: "DRAFT",
  });

  const job = await batchRepository.createJob({
    batch: { connect: { id: batch.id } },
    concept: { connect: { id: concept.id } },
    position: draft.position,
    status: "DRAFT",
    userInstructions: input.prompt,
    requestedDuration: draft.requestedDuration,
    aspectRatio: draft.aspectRatio,
    resolution: draft.resolution,
    videoModel: draft.videoModel,
    creationMethod: input.creationMethod,
    editSourceOperationId: input.editSourceOperationId ?? null,
    referenceMimeType: input.referenceMimeType ?? null,
  });

  const plan: VideoPlanOutput = {
    title: input.title,
    objective: `Directly generate one video via ${METHOD_LABEL[input.creationMethod]}.`,
    targetAudience: "N/A",
    tone: "As described in the prompt",
    visualStyle: "As generated",
    hook: input.prompt.slice(0, 120),
    narrative: input.prompt,
    script: "",
    cta: "",
    visualDirection: input.prompt,
    styleBible: "Single generated clip — no cross-scene style constraints.",
    scenes: [
      {
        id: "scene_1",
        duration: input.requestedDuration,
        title: input.title,
        narration: "",
        visualDirection: input.prompt,
        onScreenText: null,
        transition: "cut",
        visualPrompt: input.prompt,
        camera: "As generated",
        lighting: "As generated",
        environment: "As generated",
        characters: "As generated",
        continuity: "Single clip — no continuity constraints.",
      },
    ],
  };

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
    provider: null,
    model: null,
    promptVersion: null,
  });
  await jobRepository.update(job.id, { status: "PLAN_READY" });
  await refreshJobEstimate({
    jobId: job.id,
    videoModel: input.videoModel,
    resolution: input.resolution,
    sceneDurations: plan.scenes.map((s) => s.duration),
    sourceChars: 0,
  });

  logger.info("directGeneration.created", { sourceId: input.sourceId, batchId: batch.id, jobId: job.id, method: input.creationMethod });
  return getBatch(batch.id);
}

export interface TextToVideoInput {
  prompt: string;
  requestedDuration: number;
  aspectRatio: string;
  resolution: string;
  videoModel: string;
  /** Video category id (lib/config/videoContext.ts), or null/omitted for none picked. */
  category?: string | null;
  /** Video style id (lib/config/videoContext.ts), or null/omitted for none picked. */
  style?: string | null;
}

/** Creates a video directly from a text prompt — no document, no OpenAI call at all. */
export async function createTextToVideo(input: TextToVideoInput): Promise<BatchDto> {
  const prompt = validatePrompt(input.prompt);
  const settingsIssues = validateVideoSettings({ videoModel: input.videoModel, aspectRatio: input.aspectRatio, resolution: input.resolution });
  if (settingsIssues.length) throw new AppError(settingsIssues[0].message, { category: "VALIDATION" });
  if (!(CLIP_DURATIONS as readonly number[]).includes(input.requestedDuration)) {
    throw new AppError(`Choose one of the offered lengths: ${CLIP_DURATIONS.join(", ")} seconds.`, { category: "VALIDATION" });
  }
  const framedPrompt = applyVideoContext(prompt, input.category, input.style);

  const source = await sourceRepository.create({ sourceType: "TEXT", sourceName: "Direct prompt", extractedText: "", status: "READY" });

  return persistDirectJob({
    sourceId: source.id,
    title: prompt.slice(0, 60) || "Direct prompt",
    prompt: framedPrompt,
    requestedDuration: input.requestedDuration,
    aspectRatio: input.aspectRatio,
    resolution: input.resolution,
    videoModel: input.videoModel,
    creationMethod: "TEXT_DIRECT",
  });
}

export type ImageToVideoMode = "single" | "interpolation" | "reference";

const IMAGE_MODE_LABEL: Record<ImageToVideoMode, string> = {
  single: "Image to video",
  interpolation: "Image to video — first/last frame",
  reference: "Image to video — multiple subjects",
};

export interface ImageToVideoInput {
  prompt: string;
  requestedDuration: number;
  aspectRatio: string;
  resolution: string;
  videoModel: string;
  /**
   * 1 image = a starting/style frame (plain image-to-video). 2 images with
   * mode "interpolation" = first frame then last frame — the model animates
   * the transition between them. 2-3 images with mode "reference" = distinct
   * subjects to combine in one scene. Which behaviour actually happens is
   * inferred by the model from the images + prompt wording, same as every
   * other auto-detected mode in this app - `mode` only affects the label
   * shown in History/job details, not the request sent to the model.
   */
  images: { buffer: Buffer; mimeType: string }[];
  mode: ImageToVideoMode;
  /** Video category id (lib/config/videoContext.ts), or null/omitted for none picked. */
  category?: string | null;
  /** Video style id (lib/config/videoContext.ts), or null/omitted for none picked. */
  style?: string | null;
}

/** Creates a video generated from one or more reference images + prompt. */
export async function createImageToVideo(input: ImageToVideoInput): Promise<BatchDto> {
  const prompt = validatePrompt(input.prompt);
  if (input.images.length < 1 || input.images.length > 3) {
    throw new AppError("Upload between 1 and 3 images.", { category: "VALIDATION" });
  }
  for (const img of input.images) {
    if (!IMAGE_MIME_TYPES.has(img.mimeType)) {
      throw new AppError("Unsupported image type. Upload JPEG, PNG or WEBP files.", { category: "VALIDATION" });
    }
    if (img.buffer.byteLength === 0 || img.buffer.byteLength > MAX_UPLOAD_BYTES) {
      throw new AppError("Each image must be non-empty and under the 20 MB limit for this POC.", { category: "VALIDATION" });
    }
  }
  const settingsIssues = validateVideoSettings({ videoModel: input.videoModel, aspectRatio: input.aspectRatio, resolution: input.resolution });
  if (settingsIssues.length) throw new AppError(settingsIssues[0].message, { category: "VALIDATION" });
  if (!(CLIP_DURATIONS as readonly number[]).includes(input.requestedDuration)) {
    throw new AppError(`Choose one of the offered lengths: ${CLIP_DURATIONS.join(", ")} seconds.`, { category: "VALIDATION" });
  }
  const framedPrompt = applyVideoContext(prompt, input.category, input.style);

  const source = await sourceRepository.create({ sourceType: "IMAGE", sourceName: IMAGE_MODE_LABEL[input.mode], extractedText: "", status: "READY" });

  const batch = await persistDirectJob({
    sourceId: source.id,
    title: prompt.slice(0, 60) || IMAGE_MODE_LABEL[input.mode],
    prompt: framedPrompt,
    requestedDuration: input.requestedDuration,
    aspectRatio: input.aspectRatio,
    resolution: input.resolution,
    videoModel: input.videoModel,
    creationMethod: "IMAGE_TO_VIDEO",
  });

  const jobId = batch.jobs[0].id;
  await ensureReferenceDirectory(jobId);
  await Promise.all(input.images.map((img, i) => fs.writeFile(absoluteReferencePath(jobId, extensionForMimeType(img.mimeType), i + 1), img.buffer)));

  return batch;
}

export interface VideoEditUploadInput {
  prompt: string;
  videoModel: string;
  videoBuffer: Buffer;
  videoMimeType: string;
  /**
   * false/omitted (default) = true edit mode: output keeps the source's own
   * length/shape, no format fields below apply. true = "output it
   * differently" — edit mode's API rejects an explicit duration/aspect_ratio
   * whenever a video is in the input, so instead a frame is pulled from the
   * source and used to seed a fresh image-to-video generation at the
   * settings below (mechanically identical to createImageToVideo).
   */
  reformat?: boolean;
  requestedDuration?: number;
  aspectRatio?: string;
  resolution?: string;
  /**
   * Optional photo of a character to introduce into the video, per Omni
   * Flash's documented "extending with reference media" pattern: sent
   * alongside the video as [video, image, text] input, with the prompt
   * referencing it as <IMAGE_REF_0>. This is documented for the NEW footage
   * the model adds, not a confirmed way to replace someone already in the
   * existing clip - and not compatible with `reformat` (that path never
   * sends the video to the model at all, only an extracted frame).
   */
  characterImage?: { buffer: Buffer; mimeType: string } | null;
}

/** Creates an edited version of a freshly uploaded video (not one this app generated). */
export async function createVideoEditFromUpload(input: VideoEditUploadInput): Promise<BatchDto> {
  const prompt = validatePrompt(input.prompt);
  if (!VIDEO_MIME_TYPES.has(input.videoMimeType)) {
    throw new AppError("Unsupported video type. Upload an MP4, MOV or WEBM file.", { category: "VALIDATION" });
  }
  if (input.videoBuffer.byteLength === 0 || input.videoBuffer.byteLength > MAX_UPLOAD_BYTES) {
    throw new AppError("That video is empty or larger than the 20 MB limit for this POC.", { category: "VALIDATION" });
  }
  if (input.characterImage) {
    if (input.reformat) {
      throw new AppError("A character photo isn't supported together with \"output it differently\" yet — turn that off to add a character.", { category: "VALIDATION" });
    }
    if (!IMAGE_MIME_TYPES.has(input.characterImage.mimeType)) {
      throw new AppError("Unsupported character photo type. Upload a JPEG, PNG or WEBP file.", { category: "VALIDATION" });
    }
    if (input.characterImage.buffer.byteLength === 0 || input.characterImage.buffer.byteLength > MAX_UPLOAD_BYTES) {
      throw new AppError("The character photo must be non-empty and under the 20 MB limit for this POC.", { category: "VALIDATION" });
    }
  }

  if (input.reformat) {
    const aspectRatio = input.aspectRatio ?? "16:9";
    const resolution = input.resolution ?? "720p";
    const requestedDuration = input.requestedDuration ?? 8;
    validateReformatSettings(input.videoModel, aspectRatio, resolution, requestedDuration);
    const frame = await extractFrameFromVideoBuffer(input.videoBuffer, input.videoMimeType);
    return createImageToVideo({
      prompt,
      requestedDuration,
      aspectRatio,
      resolution,
      videoModel: input.videoModel,
      images: [frame],
      mode: "single",
    });
  }

  const settingsIssues = validateVideoSettings({ videoModel: input.videoModel, aspectRatio: "16:9", resolution: "720p" });
  if (settingsIssues.length) throw new AppError(settingsIssues[0].message, { category: "VALIDATION" });

  const source = await sourceRepository.create({ sourceType: "VIDEO_EDIT", sourceName: "Video edit", extractedText: "", status: "READY" });

  // Edit mode ignores duration/aspect_ratio (the output follows the input
  // video) - these are just bookkeeping defaults for cost estimates.
  const finalPrompt = input.characterImage ? `${prompt}\n\nIntroduce the character shown in <IMAGE_REF_0> into the video.` : prompt;
  const batch = await persistDirectJob({
    sourceId: source.id,
    title: prompt.slice(0, 60) || "Video edit",
    prompt: finalPrompt,
    requestedDuration: 8,
    aspectRatio: "16:9",
    resolution: "720p",
    videoModel: input.videoModel,
    creationMethod: "VIDEO_EDIT_UPLOAD",
    referenceMimeType: input.videoMimeType,
  });

  const jobId = batch.jobs[0].id;
  await ensureReferenceDirectory(jobId);
  await fs.writeFile(absoluteReferencePath(jobId, extensionForMimeType(input.videoMimeType)), input.videoBuffer);
  if (input.characterImage) {
    await fs.writeFile(absoluteReferencePath(jobId, extensionForMimeType(input.characterImage.mimeType), 2), input.characterImage.buffer);
  }

  return batch;
}

export interface VideoEditExistingInput {
  prompt: string;
  sourceJobId: string;
  videoModel: string;
  /** See VideoEditUploadInput#reformat — same "output it differently" escape hatch, sourced from this job's own final.mp4 instead of an upload. */
  reformat?: boolean;
  requestedDuration?: number;
  aspectRatio?: string;
  resolution?: string;
  /**
   * Optional photo of a character to introduce into the video — same idea
   * as VideoEditUploadInput#characterImage, but combined with
   * previous_interaction_id chaining instead of an uploaded video, since
   * this path never re-uploads a video this app already generated. Google's
   * docs only show reference images combined with an uploaded video, never
   * with chained interactions - this combination is UNVERIFIED, live-tested
   * on a case-by-case basis rather than assumed to work.
   */
  characterImage?: { buffer: Buffer; mimeType: string } | null;
}

/** Creates an edited version of a video already completed in this app, via multi-turn chaining (no re-upload). */
export async function createVideoEditFromExisting(input: VideoEditExistingInput): Promise<BatchDto> {
  const prompt = validatePrompt(input.prompt);

  if (input.characterImage) {
    if (input.reformat) {
      throw new AppError("A character photo isn't supported together with \"output it differently\" yet — turn that off to add a character.", { category: "VALIDATION" });
    }
    if (!IMAGE_MIME_TYPES.has(input.characterImage.mimeType)) {
      throw new AppError("Unsupported character photo type. Upload a JPEG, PNG or WEBP file.", { category: "VALIDATION" });
    }
    if (input.characterImage.buffer.byteLength === 0 || input.characterImage.buffer.byteLength > MAX_UPLOAD_BYTES) {
      throw new AppError("The character photo must be non-empty and under the 20 MB limit for this POC.", { category: "VALIDATION" });
    }
  }

  const sourceJob = await jobRepository.findById(input.sourceJobId);
  if (!sourceJob) throw new AppError("That video wasn't found.", { category: "NOT_FOUND" });
  if (sourceJob.status !== "COMPLETED") throw new AppError("Only a completed video can be edited.", { category: "STATE", retryable: false });

  if (input.reformat) {
    const aspectRatio = input.aspectRatio ?? sourceJob.aspectRatio;
    const resolution = input.resolution ?? sourceJob.resolution;
    const requestedDuration = input.requestedDuration ?? 8;
    validateReformatSettings(input.videoModel, aspectRatio, resolution, requestedDuration);
    const finalPath = absoluteFinalPath(sourceJob.id);
    if (!(await fileExists(finalPath))) throw new AppError("This video's file is missing on disk.", { category: "ASSEMBLY", retryable: false });
    const frame = await extractFrameFromVideoFile(finalPath);
    return createImageToVideo({
      prompt,
      requestedDuration,
      aspectRatio,
      resolution,
      videoModel: input.videoModel,
      images: [frame],
      mode: "single",
    });
  }

  const lastScene = [...sourceJob.scenes].sort((a, b) => b.sceneIndex - a.sceneIndex)[0];
  if (!lastScene?.veoOperationId) {
    throw new AppError("This video has no recorded generation to edit — it may have been made with a different model.", { category: "STATE", retryable: false });
  }

  const settingsIssues = validateVideoSettings({ videoModel: input.videoModel, aspectRatio: sourceJob.aspectRatio, resolution: sourceJob.resolution });
  if (settingsIssues.length) throw new AppError(settingsIssues[0].message, { category: "VALIDATION" });

  const source = await sourceRepository.create({
    sourceType: "VIDEO_EDIT",
    sourceName: `Edit of "${sourceJob.concept.title}"`,
    extractedText: "",
    status: "READY",
  });

  const finalPrompt = input.characterImage ? `${prompt}\n\nIntroduce the character shown in <IMAGE_REF_0> into the video.` : prompt;
  const batch = await persistDirectJob({
    sourceId: source.id,
    title: `Edit: ${sourceJob.concept.title}`,
    prompt: finalPrompt,
    requestedDuration: lastScene.duration,
    aspectRatio: sourceJob.aspectRatio,
    resolution: sourceJob.resolution,
    videoModel: input.videoModel,
    creationMethod: "VIDEO_EDIT_EXISTING",
    editSourceOperationId: lastScene.veoOperationId,
  });

  if (input.characterImage) {
    const jobId = batch.jobs[0].id;
    await ensureReferenceDirectory(jobId);
    await fs.writeFile(absoluteReferencePath(jobId, extensionForMimeType(input.characterImage.mimeType)), input.characterImage.buffer);
  }

  return batch;
}
