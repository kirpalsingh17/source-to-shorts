/**
 * POST /api/batches  { sourceId, requestedDuration?, aspectRatio?, resolution?, videoModel? }
 * Creates one independent VideoJob per selected concept.
 */

import { handle, ok, readJson } from "@/lib/api/handler";
import { AppError } from "@/lib/domain/errors";
import { createBatchFromSelection } from "@/lib/services/batchService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (request) => {
  const body = await readJson<{ sourceId?: string; requestedDuration?: number; aspectRatio?: string; resolution?: string; videoModel?: string }>(request);
  if (!body.sourceId) throw new AppError("sourceId is required.", { category: "VALIDATION" });
  const batch = await createBatchFromSelection(body.sourceId, {
    requestedDuration: body.requestedDuration,
    aspectRatio: body.aspectRatio,
    resolution: body.resolution,
    videoModel: body.videoModel,
  });
  return ok(batch, 201);
});
