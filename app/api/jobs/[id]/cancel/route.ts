/** POST /api/jobs/[id]/cancel */

import { handle, ok } from "@/lib/api/handler";
import { syncBatchStatus } from "@/lib/services/batchService";
import { cancelJob } from "@/lib/services/generationService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>(async (_request, { id }) => {
  const job = await cancelJob(id);
  await syncBatchStatus(job.batchId);
  return ok(job);
});
