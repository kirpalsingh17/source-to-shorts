/**
 * POST /api/sources/[id]/quick-create
 *   { context, videoCount, platform?, requestedDuration?, aspectRatio?, resolution?, videoModel? }
 *
 * Turns the user's context into `videoCount` independent concepts and
 * creates that many VideoJobs (DRAFT, no plans yet). This is the "concepts"
 * step of the simplified flow; the client calls this after (optionally)
 * POST /api/sources/[id]/analyze and follows it with
 * POST /api/batches/[id]/plans, so each real step shows on its own instead
 * of behind one opaque action.
 */

import { handle, ok, readJson } from "@/lib/api/handler";
import { AppError } from "@/lib/domain/errors";
import { createConceptsAndBatch } from "@/lib/services/quickCreateService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>(async (request, { id }) => {
  const body = await readJson<{
    context?: string;
    videoCount?: number;
    platform?: string | null;
    requestedDuration?: number;
    aspectRatio?: string;
    resolution?: string;
    videoModel?: string;
  }>(request);
  if (typeof body.context !== "string" || !body.context.trim()) {
    throw new AppError("Describe the video(s) you want first.", { category: "VALIDATION" });
  }
  const batch = await createConceptsAndBatch(id, {
    context: body.context,
    videoCount: Number(body.videoCount) || 1,
    platform: body.platform ?? null,
    requestedDuration: body.requestedDuration,
    aspectRatio: body.aspectRatio,
    resolution: body.resolution,
    videoModel: body.videoModel,
  });
  return ok(batch, 201);
});
