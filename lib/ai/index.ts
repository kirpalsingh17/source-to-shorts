/**
 * Provider factory (server-only). The ONLY place that decides which concrete
 * implementation backs each interface.
 *
 *   AI_MODE=real  -> OpenAI content + OpenAI transcription + Google Veo
 *   AI_MODE=demo  -> demo content + demo transcription + demo video
 *
 * Modes never mix: a demo run cannot call a paid API, and a real run never
 * fabricates output.
 */

import "server-only";

import {
  getAiMode,
  getContentProviderName,
  getTranscriptionProviderName,
  getVideoProviderName,
} from "@/lib/config/env";
import { AppError } from "@/lib/domain/errors";
import { createDemoContentProvider } from "./demo/demoContentProvider";
import { createDemoTranscriptionProvider } from "./demo/demoTranscriptionProvider";
import { createDemoVideoProvider } from "./demo/demoVideoProvider";
import { createOmniFlashProvider } from "./google/omniFlashProvider";
import { createVeoProvider } from "./google/veoProvider";
import { createOpenAiContentProvider } from "./openai/contentProvider";
import { createOpenAiTranscriptionProvider } from "./openai/transcriptionProvider";
import type { ContentAIProvider, TranscriptionProvider, VideoClipRequest, VideoProvider } from "./types";

export function getContentProvider(): ContentAIProvider {
  if (getAiMode() === "demo") return createDemoContentProvider();
  const name = getContentProviderName();
  if (name === "openai") return createOpenAiContentProvider();
  throw new AppError(`Unknown CONTENT_AI_PROVIDER "${name}". Supported: openai (or AI_MODE=demo).`, {
    category: "CONFIGURATION",
  });
}

export function getTranscriptionProvider(): TranscriptionProvider {
  if (getAiMode() === "demo") return createDemoTranscriptionProvider();
  const name = getTranscriptionProviderName();
  if (name === "openai") return createOpenAiTranscriptionProvider();
  throw new AppError(`Unknown TRANSCRIPTION_PROVIDER "${name}". Supported: openai (or AI_MODE=demo).`, {
    category: "CONFIGURATION",
  });
}

/**
 * "google" covers two real APIs that don't share a wire format: Veo's
 * long-running-operation models/operations pair, and Gemini Omni Flash's
 * newer Interactions API. Both are selectable per-job as "video models" (see
 * lib/config/models.ts), so this returns one VideoProvider that dispatches
 * each call by request.videoModel - every VideoClipRequest already carries
 * the job's chosen model, and a job's model never changes mid-generation, so
 * an operation id is only ever polled by the provider that minted it.
 */
export function getVideoProvider(): VideoProvider {
  if (getAiMode() === "demo") return createDemoVideoProvider();
  const name = getVideoProviderName();
  if (name === "google") return createGoogleVideoDispatcher();
  throw new AppError(`Unknown VIDEO_PROVIDER "${name}". Supported: google (or AI_MODE=demo).`, {
    category: "CONFIGURATION",
  });
}

function createGoogleVideoDispatcher(): VideoProvider {
  const veo = createVeoProvider();
  const omniFlash = createOmniFlashProvider();
  const pick = (videoModel: string) => (videoModel.startsWith("gemini-omni") ? omniFlash : veo);
  return {
    name: "google",
    startClip: (request: VideoClipRequest) => pick(request.videoModel).startClip(request),
    getOperation: (operationId: string, request: VideoClipRequest) => pick(request.videoModel).getOperation(operationId, request),
    download: (video: unknown, absoluteDestination: string, request: VideoClipRequest) =>
      pick(request.videoModel).download(video, absoluteDestination, request),
  };
}
