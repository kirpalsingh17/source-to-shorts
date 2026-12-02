/** POST /api/jobs/[id]/retry { sceneId? } -> retries only the failed stage / scene. */

import { handle, ok, readJson } from "@/lib/api/handler";
import { syncBatchStatus } from "@/lib/services/batchService";
import { retryJob } from "@/lib/services/generationService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>(async (request, { id }) => {
  const body = await readJson<{ sceneId?: string | null }>(request).catch(() => ({ sceneId: null }));
  const job = await retryJob(id, body.sceneId ?? null);
  await syncBatchStatus(job.batchId);
  return ok(job);
});
