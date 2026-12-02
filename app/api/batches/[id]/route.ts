/**
 * GET    /api/batches/[id] -> BatchDto. Advances every active job first (poll endpoint).
 * DELETE /api/batches/[id] -> deletes the batch, its jobs and generated files.
 */

import { handle, ok } from "@/lib/api/handler";
import { batchRepository } from "@/lib/db/repositories/batches";
import { AppError } from "@/lib/domain/errors";
import { isJobActive, type JobStatus } from "@/lib/domain/status";
import { deleteBatch, getBatch, syncBatchStatus } from "@/lib/services/batchService";
import { advanceJob } from "@/lib/services/generationService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle<{ id: string }>(async (_request, { id }) => {
  const batch = await batchRepository.findById(id);
  if (!batch) throw new AppError("That batch was not found.", { category: "NOT_FOUND" });
  const active = batch.jobs.filter((j) => isJobActive(j.status as JobStatus));
  if (active.length) {
    await Promise.allSettled(active.map((j) => advanceJob(j.id)));
    await syncBatchStatus(id);
  }
  return ok(await getBatch(id));
});

export const DELETE = handle<{ id: string }>(async (_request, { id }) => {
  await deleteBatch(id);
  return ok({ deleted: true });
});
