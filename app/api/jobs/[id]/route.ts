/**
 * GET    /api/jobs/[id]  -> JobDto (advances the job first: poll endpoint)
 * PATCH  /api/jobs/[id]  -> instructions + format settings (before generation)
 * DELETE /api/jobs/[id]  -> removes the job and its files
 */

import { handle, ok, readJson } from "@/lib/api/handler";
import { updateJobSettings, syncBatchStatus, type JobSettingsInput } from "@/lib/services/batchService";
import { advanceJob, deleteJob } from "@/lib/services/generationService";
import { getJob } from "@/lib/services/planService";
import { toJobDto } from "@/lib/services/serializers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle<{ id: string }>(async (_request, { id }) => {
  const job = await advanceJob(id);
  await syncBatchStatus(job.batchId);
  return ok(toJobDto(job));
});

export const PATCH = handle<{ id: string }>(async (request, { id }) => {
  const body = await readJson<JobSettingsInput>(request);
  const job = await updateJobSettings(id, {
    userInstructions: body.userInstructions,
    requestedDuration: body.requestedDuration === undefined ? undefined : Number(body.requestedDuration),
    aspectRatio: body.aspectRatio,
    resolution: body.resolution,
    videoModel: body.videoModel,
  });
  return ok(job);
});

export const DELETE = handle<{ id: string }>(async (_request, { id }) => {
  const job = await getJob(id);
  await deleteJob(id);
  await syncBatchStatus(job.batchId);
  return ok({ deleted: true });
});
