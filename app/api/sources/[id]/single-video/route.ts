/**
 * POST /api/sources/[id]/single-video
 *   { context, requestedDuration, aspectRatio, resolution, videoModel, platform?, category?, style? }
 *
 * Creates the ONE video this flow produces with a SINGLE OpenAI call: the
 * model reads the source, picks the concept, and writes the full scene plan
 * together (see lib/services/singleVideoService.ts). Returns the batch with
 * its one job already at PLAN_READY, ready for plan review.
 */

import { handle, ok, readJson } from "@/lib/api/handler";
import { AppError } from "@/lib/domain/errors";
import { createSingleVideo } from "@/lib/services/singleVideoService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>(async (request, { id }) => {
  const body = await readJson<{
    context?: string;
    requestedDuration?: number;
    aspectRatio?: string;
    resolution?: string;
    videoModel?: string;
    platform?: string | null;
    category?: string | null;
    style?: string | null;
  }>(request);
  if (typeof body.context !== "string" || !body.context.trim()) {
    throw new AppError("Describe the video you want first.", { category: "VALIDATION" });
  }
  if (!body.requestedDuration || !body.aspectRatio || !body.resolution || !body.videoModel) {
    throw new AppError("Missing required video settings.", { category: "VALIDATION" });
  }
  const batch = await createSingleVideo(id, {
    context: body.context,
    requestedDuration: body.requestedDuration,
    aspectRatio: body.aspectRatio,
    resolution: body.resolution,
    videoModel: body.videoModel,
    platform: body.platform ?? null,
    category: body.category ?? null,
    style: body.style ?? null,
  });
  return ok(batch, 201);
});
