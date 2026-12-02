/**
 * Google Gemini Omni Flash implementation of VideoProvider (server-only).
 *
 * SDK surface used (@google/genai >= 2.3.0, the Interactions API):
 *   ai.interactions.create({ ... })       -> runs the generation, returns .output_video
 *   ai.interactions.get(id)               -> only as a fallback for legacy ids (see below)
 *   ai.files.download() or a raw base64 write -> save the MP4 to disk
 *
 * WHY GENERATION IS SYNCHRONOUS HERE (2026-09-22): the documented pattern -
 * `background: true` on create() for a pollable id, then get(id) until done -
 * broke on Google's side when Gemini API keys moved from the old `AIza`
 * Standard format to the new `AQ.` Auth format (Standard keys were cut off
 * in September 2026). With an Auth key, create({background:true}) happily
 * returns an id, but get(id) on that in-flight background interaction then
 * fails forever with "400 API key not valid" / "Request contains an invalid
 * argument" - while the same key works on every other endpoint, including a
 * plain synchronous create() that returns the finished video inline. Verified
 * endpoint-by-endpoint with a minimal repro. So instead of handing Google's
 * id to generationService's poll loop, startClip() runs create() to
 * completion as a detached promise and hands back a LOCAL handle
 * ("omni-sync:<uuid>") that getOperation() resolves from an in-memory map -
 * the poll loop, persistence and download flow stay exactly as they were.
 * Two consequences: (1) an in-flight generation does not survive a server
 * restart (getOperation reports it as retryable), unlike the durable
 * background id it replaced; (2) the REAL interaction id only becomes known
 * on completion, so it's returned as VideoOperationState.operationId and
 * generationService persists it over the local handle - later chaining
 * (extend / edit-existing) needs the real one. Revert to background+poll
 * once get(id) on background interactions works again for Auth keys.
 *
 * Extend flow: rather than uploading the previous clip as a file and
 * referencing it (Omni Flash's own docs flag that path as backend-buggy for
 * this exact case - a malformed internal "blobstore://" file uri - and it's
 * meant for extending video the model DIDN'T generate anyway), extending a
 * scene Omni Flash itself just generated uses the model's native multi-turn
 * chaining: `previous_interaction_id` set to the previous scene's own
 * operation id, with plain continuation text as the input. The model already
 * has the prior generation in context, so no video is resent at all.
 *
 * Other input shapes this provider builds, by which VideoClipRequest fields
 * are set (see lib/ai/types.ts and lib/services/generationService.ts /
 * directGenerationService.ts for who sets them):
 *   - referenceImages   -> image-to-video: 1-3 images + text, sent inline
 *                          (unlike video, inline image `data` is accepted).
 *   - editSourceVideo   -> editing a video the model did NOT itself generate:
 *                          uploaded via the Files API and referenced by uri
 *                          (Google's documented "editing uploaded videos"
 *                          pattern).
 *   - previousOperationId -> editing/extending a video Omni Flash DID
 *                          generate (one of this app's own completed jobs):
 *                          multi-turn chaining, no video resent at all.
 *   - editSourceVideo AND referenceImages together -> "extending with
 *                          reference media": introduces a new character/
 *                          element (from the reference image(s)) into an
 *                          uploaded video, per Google's documented [video,
 *                          image, text] input shape. The prompt text should
 *                          reference the image as <IMAGE_REF_0> per their
 *                          example. This is documented for the *extended*
 *                          portion only - not a confirmed way to replace
 *                          something already in the existing footage, and
 *                          not confirmed at all in combination with
 *                          previousOperationId (only with an uploaded video).
 *   None of the video-input paths above ever set an explicit `task` - Google's
 *   own examples rely on auto-detection from the input shape + prompt wording
 *   (and previous_interaction_id + an explicit task is flatly rejected -
 *   "previous_interaction_id is not allowed when video task is set").
 */

import "server-only";

import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";

import { AppError } from "@/lib/domain/errors";
import { logger } from "@/lib/logging";
import type { VideoClipRequest, VideoOperationState, VideoProvider } from "../types";
import { getGoogleClient, mapGoogleVideoError } from "./shared";

const PROVIDER_NAME = "google";

const FAILURE_STATUSES = new Set(["failed", "cancelled", "incomplete", "budget_exceeded"]);
const DONE_STATUSES = new Set(["completed", ...FAILURE_STATUSES]);

/** Prefix of the local handles startClip() hands out in place of Google's interaction id. */
const LOCAL_HANDLE_PREFIX = "omni-sync:";

interface PendingGeneration {
  done: boolean;
  /** Google's real interaction id, known only once create() has returned. */
  interactionId?: string;
  video?: unknown;
  error?: AppError;
}

/**
 * In-flight and just-finished synchronous generations, keyed by local handle.
 * Entries are removed as soon as getOperation() reports them done - the poll
 * loop downloads in the same tick, and a retry starts a fresh generation.
 *
 * Anchored on globalThis, same as lib/db/client.ts's Prisma singleton: Next.js
 * bundles each API route separately, so a plain module-level Map here would
 * be a DIFFERENT instance in the route that starts a clip (POST .../generate)
 * than in the one that polls it (GET /api/jobs/[id]) - the poll would never
 * find the entry. globalThis is shared by every bundle in the process.
 */
const globalForOmni = globalThis as unknown as { omniFlashPendingGenerations: Map<string, PendingGeneration> | undefined };
const pendingGenerations = (globalForOmni.omniFlashPendingGenerations ??= new Map<string, PendingGeneration>());

function statusToState(status: string, outputVideo: unknown): VideoOperationState {
  if (FAILURE_STATUSES.has(status)) {
    return {
      done: true,
      errorMessage:
        status === "cancelled"
          ? "Generation was cancelled."
          : status === "budget_exceeded"
            ? "The video model could not finish this scene within its budget."
            : "The video model could not complete this scene.",
      errorDetail: `status=${status}`,
    };
  }
  if (!outputVideo) {
    return { done: true, errorMessage: "The video model finished but returned no video for this scene. Retry, or adjust the scene description." };
  }
  return { done: true, video: outputVideo };
}

/** Uploads a file's bytes via the Files API and waits for it to leave PROCESSING before returning its uri. */
async function uploadFileForInput(ai: ReturnType<typeof getGoogleClient>, base64: string, mimeType: string): Promise<string> {
  const blob = new Blob([Buffer.from(base64, "base64")], { type: mimeType });
  let file = await ai.files.upload({ file: blob, config: { mimeType } });
  const deadline = Date.now() + 60_000;
  while (file.state === "PROCESSING" && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    if (!file.name) break;
    file = await ai.files.get({ name: file.name });
  }
  if (file.state === "FAILED" || !file.uri) {
    throw new AppError("The video model couldn't process an uploaded file. Retry, or try a different file.", { category: "PROVIDER" });
  }
  return file.uri;
}

export function createOmniFlashProvider(): VideoProvider {
  return {
    name: PROVIDER_NAME,

    async startClip(request: VideoClipRequest) {
      const ai = getGoogleClient();

      // Any mode with a VIDEO in the input (chained via previous_interaction_id,
      // or an uploaded video to revise) doesn't accept duration/aspect_ratio -
      // the output follows the input video's own length and shape. Sending
      // them anyway is what produced "Edited video duration ... does not
      // match config duration ...". Google's own docs examples never set an
      // explicit task for these paths either (and previous_interaction_id +
      // an explicit task is flatly rejected - "previous_interaction_id is
      // not allowed when video task is set") - edit vs. extend is inferred
      // from the prompt text alone in both cases, so this app never sets
      // task for them (see buildClipRequest in generationService.ts).
      const isEdit = Boolean(request.previousOperationId) || Boolean(request.editSourceVideo);
      const hasVideo = Boolean(request.editSourceVideo);
      const hasImages = Boolean(request.referenceImages?.length);

      // Uploads stay awaited here (not inside the detached generation) so a
      // bad file still surfaces immediately as "couldn't start this scene".
      let input: Parameters<typeof ai.interactions.create>[0]["input"];
      try {
        // When a video is also present, Google's own "extending with
        // reference media" example uploads the reference image via the
        // Files API too and references it by uri - NOT inline `data` (which
        // is what plain image-to-video uses, and still does below). Mixing
        // an inline image with a file-uri video produced a malformed
        // "blobstore://" uri error identical to the known re-upload bug, so
        // this app now follows the documented shape exactly whenever a
        // video is in the input.
        const imageBlocks = hasVideo
          ? await Promise.all(
              (request.referenceImages ?? []).map(async (img) => ({ type: "image" as const, uri: await uploadFileForInput(ai, img.base64, img.mimeType) })),
            )
          : (request.referenceImages ?? []).map((img) => ({ type: "image" as const, data: img.base64, mime_type: img.mimeType }));

        input =
          hasVideo || hasImages
            ? [
                ...(request.editSourceVideo
                  ? [{ type: "video" as const, uri: await uploadFileForInput(ai, request.editSourceVideo.base64, request.editSourceVideo.mimeType) }]
                  : []),
                ...imageBlocks,
                { type: "text" as const, text: request.prompt },
              ]
            : request.prompt;
      } catch (error) {
        throw mapGoogleVideoError(error);
      }

      const handle = `${LOCAL_HANDLE_PREFIX}${randomUUID()}`;
      const entry: PendingGeneration = { done: false };
      pendingGenerations.set(handle, entry);

      const log = { jobId: request.meta.jobId, sceneId: request.meta.sceneId, handle };
      logger.info("omniFlash.started", {
        ...log,
        model: request.videoModel,
        duration: request.durationSeconds,
        resolution: request.resolution,
        aspectRatio: request.aspectRatio,
        task: request.task ?? null,
        chained: Boolean(request.previousOperationId),
        hasVideoInput: hasVideo,
        referenceImageCount: request.referenceImages?.length ?? 0,
      });

      // Synchronous generation, deliberately NOT awaited - see the file header.
      // No `background: true` and no `delivery: "uri"`: the finished video
      // comes back inline on this same response, which is exactly what
      // download() already handles via `data`.
      void (async () => {
        try {
          const interaction = await ai.interactions.create({
            model: request.videoModel,
            input,
            ...(request.previousOperationId ? { previous_interaction_id: request.previousOperationId } : {}),
            ...(request.task ? { generation_config: { video_config: { task: request.task } } } : {}),
            response_format: {
              type: "video",
              resolution: request.resolution,
              ...(isEdit ? {} : { aspect_ratio: request.aspectRatio, duration: `${request.durationSeconds}s` }),
            },
          });
          entry.interactionId = interaction.id;
          const state = statusToState(interaction.status, interaction.output_video);
          if (state.errorMessage) {
            entry.error = new AppError(state.errorMessage, { category: "PROVIDER", technicalDetail: state.errorDetail });
            logger.warn("omniFlash.failed", { ...log, operationId: interaction.id, status: interaction.status });
          } else {
            entry.video = state.video;
            logger.info("omniFlash.completed", { ...log, operationId: interaction.id });
          }
        } catch (error) {
          entry.error = mapGoogleVideoError(error);
          logger.warn("omniFlash.failed", { ...log, category: entry.error.category, detail: entry.error.technicalDetail });
        } finally {
          entry.done = true;
        }
      })();

      return { operationId: handle };
    },

    async getOperation(operationId: string): Promise<VideoOperationState> {
      if (operationId.startsWith(LOCAL_HANDLE_PREFIX)) {
        const entry = pendingGenerations.get(operationId);
        if (!entry) {
          // Only happens if the server restarted mid-generation: the detached
          // promise (and its result) lived in this process's memory.
          return {
            done: true,
            errorMessage: "This scene's generation was interrupted by a server restart before it finished. Retry the scene.",
            errorDetail: `no in-memory generation for ${operationId}`,
          };
        }
        if (!entry.done) return { done: false };
        pendingGenerations.delete(operationId);
        if (entry.error) return { done: true, errorMessage: entry.error.userMessage, errorDetail: entry.error.technicalDetail };
        return { done: true, video: entry.video, operationId: entry.interactionId };
      }

      // A real Google interaction id persisted before the synchronous
      // workaround (an already in-flight job across the change). get() does
      // work for completed interactions, so let it try.
      const ai = getGoogleClient();
      let interaction;
      try {
        interaction = await ai.interactions.get(operationId);
      } catch (error) {
        throw mapGoogleVideoError(error);
      }
      if (!DONE_STATUSES.has(interaction.status)) return { done: false };
      return statusToState(interaction.status, interaction.output_video);
    },

    async download(video: unknown, absoluteDestination: string) {
      const content = video as { data?: string; uri?: string };
      try {
        if (content.uri) {
          const ai = getGoogleClient();
          const fileName = content.uri.match(/files\/[a-zA-Z0-9_-]+/)?.[0] ?? content.uri;
          await ai.files.download({ file: fileName, downloadPath: absoluteDestination });
          return;
        }
        if (content.data) {
          await fs.writeFile(absoluteDestination, Buffer.from(content.data, "base64"));
          return;
        }
        throw new AppError("The video model returned no downloadable content for this clip.", { category: "PROVIDER" });
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw mapGoogleVideoError(error, "We couldn't save the finished clip. Retry the scene.");
      }
    },
  };
}
