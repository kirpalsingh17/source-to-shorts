/**
 * Google Veo implementation of VideoProvider (server-only).
 *
 * SDK surface used (@google/genai):
 *   ai.models.generateVideos()          -> long-running operation
 *   ai.operations.getVideosOperation()  -> poll by operation name
 *   ai.files.download()                 -> write the MP4 to disk
 *
 * Only the scene's visual prompt reaches Veo - never the source document.
 * Errors are mapped to human-readable messages with a sanitised technical
 * detail; the API key is never logged or echoed.
 */

import "server-only";

import { GenerateVideosOperation } from "@google/genai";

import { AppError, sanitizeDetail } from "@/lib/domain/errors";
import { logger } from "@/lib/logging";
import type { VideoClipRequest, VideoOperationState, VideoProvider } from "../types";
import { getGoogleClient, mapGoogleVideoError } from "./shared";

const PROVIDER_NAME = "google";
const getClient = getGoogleClient;

/** Optional params some API versions reject; dropped on a single retry. */
const OPTIONAL_PARAMS = ["enhancePrompt", "enhance_prompt", "personGeneration", "person_generation"];

function looksLikeUnsupportedParam(error: unknown): boolean {
  const text = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return OPTIONAL_PARAMS.some((p) => text.includes(p.toLowerCase()));
}

export function createVeoProvider(): VideoProvider {
  return {
    name: PROVIDER_NAME,

    async startClip(request: VideoClipRequest) {
      const ai = getClient();
      // Extend flow: continuing a previous clip means passing its bytes as
      // the source video. Bytes only - the SDK maps a mimeType here onto a
      // wire field ("encoding") the API rejects, so it is deliberately omitted.
      const source = request.sourceVideo
        ? { prompt: request.prompt, video: { videoBytes: request.sourceVideo.base64 } }
        : { prompt: request.prompt };
      const start = (withOptional: boolean) =>
        ai.models.generateVideos({
          model: request.videoModel,
          source,
          config: {
            numberOfVideos: 1,
            durationSeconds: request.durationSeconds,
            aspectRatio: request.aspectRatio,
            resolution: request.resolution,
            // Veo 3.1 always renders native audio on the Gemini Developer API;
            // `generateAudio` is rejected there, so it is intentionally omitted.
            ...(withOptional ? { enhancePrompt: false } : {}),
          },
        });

      let operation: GenerateVideosOperation;
      try {
        operation = await start(true);
      } catch (error) {
        if (looksLikeUnsupportedParam(error)) {
          logger.warn("veo.optional-param-rejected", { jobId: request.meta.jobId, sceneId: request.meta.sceneId });
          try {
            operation = await start(false);
          } catch (retryError) {
            throw mapVeoError(retryError);
          }
        } else {
          throw mapVeoError(error);
        }
      }

      if (!operation?.name) {
        throw new AppError("Veo didn't return an operation for this scene. Please retry.", { category: "PROVIDER" });
      }
      logger.info("veo.started", {
        jobId: request.meta.jobId,
        sceneId: request.meta.sceneId,
        model: request.videoModel,
        operationId: operation.name,
        duration: request.durationSeconds,
        resolution: request.resolution,
        aspectRatio: request.aspectRatio,
      });
      return { operationId: operation.name };
    },

    async getOperation(operationId: string): Promise<VideoOperationState> {
      const ai = getClient();
      const handle = new GenerateVideosOperation();
      handle.name = operationId;

      let operation: GenerateVideosOperation;
      try {
        operation = await ai.operations.getVideosOperation({ operation: handle });
      } catch (error) {
        throw mapVeoError(error);
      }

      if (!operation.done) return { done: false };

      if (operation.error) {
        const message = typeof operation.error.message === "string" ? operation.error.message : "Veo could not complete this scene.";
        return { done: true, errorMessage: humanizeOperationError(message), errorDetail: sanitizeDetail(message) };
      }

      const generated = operation.response?.generatedVideos?.[0];
      if (!generated?.video) {
        const filtered = operation.response?.raiMediaFilteredReasons?.[0];
        return {
          done: true,
          errorMessage: filtered
            ? "Veo filtered this scene for safety reasons. Edit the scene description and retry."
            : "Veo finished but returned no video for this scene. Retry, or adjust the scene description.",
          errorDetail: sanitizeDetail(filtered ?? JSON.stringify(operation.response ?? {})),
        };
      }
      return { done: true, video: generated.video };
    },

    async download(video: unknown, absoluteDestination: string) {
      const ai = getClient();
      try {
        await ai.files.download({
          file: video as { uri?: string; videoBytes?: string; mimeType?: string },
          downloadPath: absoluteDestination,
        });
      } catch (error) {
        throw mapVeoError(error, "We couldn't save the finished clip. Retry the scene.");
      }
    },
  };
}

function humanizeOperationError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("safety") || lower.includes("blocked") || lower.includes("prohibited")) {
    return "Veo blocked this scene for safety reasons. Edit the scene description and retry.";
  }
  return `Veo could not complete this scene: ${sanitizeDetail(message, 200)}`;
}

const mapVeoError = mapGoogleVideoError;
