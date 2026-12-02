/**
 * POST /api/videos/text-to-video  { prompt, requestedDuration, aspectRatio, resolution, videoModel, category?, style? }
 *
 * Generates one video directly from a text prompt — no document, no
 * analysis, no OpenAI call at all. See directGenerationService.ts.
 */

import { handle, ok, readJson } from "@/lib/api/handler";
import { AppError } from "@/lib/domain/errors";
import { createTextToVideo } from "@/lib/services/directGenerationService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (request) => {
  const body = await readJson<{
    prompt?: string;
    requestedDuration?: number;
    aspectRatio?: string;
    resolution?: string;
    videoModel?: string;
    category?: string | null;
    style?: string | null;
  }>(request);
  if (typeof body.prompt !== "string" || !body.prompt.trim()) {
    throw new AppError("Describe the video you want first.", { category: "VALIDATION" });
  }
  if (!body.requestedDuration || !body.aspectRatio || !body.resolution || !body.videoModel) {
    throw new AppError("Missing required video settings.", { category: "VALIDATION" });
  }
  const batch = await createTextToVideo({
    prompt: body.prompt,
    requestedDuration: body.requestedDuration,
    aspectRatio: body.aspectRatio,
    resolution: body.resolution,
    videoModel: body.videoModel,
    category: body.category ?? null,
    style: body.style ?? null,
  });
  return ok(batch, 201);
});
