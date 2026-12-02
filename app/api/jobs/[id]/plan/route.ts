/**
 * POST  /api/jobs/[id]/plan -> (re)generate the plan for this job (paid; replaces current version)
 * PATCH /api/jobs/[id]/plan -> save the edited plan
 */

import { handle, ok, readJson } from "@/lib/api/handler";
import { syncBatchStatus } from "@/lib/services/batchService";
import { editPlan, generatePlanForJob } from "@/lib/services/planService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>(async (_request, { id }) => {
  const job = await generatePlanForJob(id);
  await syncBatchStatus(job.batchId);
  return ok(job);
});

export const PATCH = handle<{ id: string }>(async (request, { id }) => {
  const body = await readJson(request);
  return ok(await editPlan(id, body));
});
