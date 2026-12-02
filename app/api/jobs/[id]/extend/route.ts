/** POST /api/jobs/[id]/extend { instructions? } -> adds one more scene to a completed video and resumes generation. */

import { handle, ok, readJson } from "@/lib/api/handler";
import { syncBatchStatus } from "@/lib/services/batchService";
import { extendJob } from "@/lib/services/extendService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>(async (request, { id }) => {
  const body = await readJson<{ instructions?: string | null }>(request).catch(() => ({ instructions: null }));
  const job = await extendJob(id, body.instructions?.trim() || null);
  await syncBatchStatus(job.batchId);
  return ok(job);
});
