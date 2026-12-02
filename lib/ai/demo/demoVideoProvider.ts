/**
 * DEMO implementation of VideoProvider. No network, no cost.
 *
 * Instead of calling Veo it renders a placeholder clip with FFmpeg (colour
 * field, scene label, soft tone) at the requested duration/format, after a
 * short simulated wait so polling and state transitions are exercised.
 * Assets it produces are flagged isDemo=true and the UI labels them.
 *
 * Operation ids carry the prefix DEMO_OPERATION_PREFIX; the real Veo provider
 * refuses them, so demo and real generations can never be confused.
 */

import "server-only";

import { renderDemoClip } from "@/lib/video/demoClip";
import type { VideoClipRequest, VideoOperationState, VideoProvider } from "../types";

export const DEMO_PROVIDER_NAME = "demo";
export const DEMO_OPERATION_PREFIX = "demo-op:";

/** Simulated render time so the dashboard shows real stage progression. */
const DEMO_RENDER_MS = 7_000;

export function isDemoOperation(operationId: string | null | undefined): boolean {
  return Boolean(operationId?.startsWith(DEMO_OPERATION_PREFIX));
}

export function createDemoVideoProvider(): VideoProvider {
  return {
    name: DEMO_PROVIDER_NAME,

    async startClip(request: VideoClipRequest) {
      return { operationId: `${DEMO_OPERATION_PREFIX}${request.meta.sceneId}:${Date.now()}` };
    },

    async getOperation(operationId: string): Promise<VideoOperationState> {
      if (!isDemoOperation(operationId)) {
        return { done: true, errorMessage: "This scene was started by a different provider and can't be polled in demo mode." };
      }
      const startedAt = Number(operationId.split(":").pop());
      if (!Number.isFinite(startedAt)) return { done: true, errorMessage: "Invalid demo operation id." };
      if (Date.now() - startedAt < DEMO_RENDER_MS) return { done: false };
      return { done: true, video: { demo: true } };
    },

    async download(_video: unknown, absoluteDestination: string, request: VideoClipRequest) {
      await renderDemoClip({
        destination: absoluteDestination,
        durationSeconds: request.durationSeconds,
        aspectRatio: request.aspectRatio,
        resolution: request.resolution,
        label: request.sourceVideo ? `DEMO · Extend (scene ${request.meta.sceneIndex + 1})` : `DEMO · Scene ${request.meta.sceneIndex + 1}`,
        seed: request.meta.sceneIndex,
      });
    },
  };
}
