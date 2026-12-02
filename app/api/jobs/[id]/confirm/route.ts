/** POST /api/jobs/[id]/confirm { confirmed: boolean } -> confirm or un-confirm the plan. */

import { handle, ok, readJson } from "@/lib/api/handler";
import { confirmJob, unconfirmJob } from "@/lib/services/planService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>(async (request, { id }) => {
  const body = await readJson<{ confirmed?: boolean }>(request).catch(() => ({ confirmed: true }));
  return ok(body.confirmed === false ? await unconfirmJob(id) : await confirmJob(id));
});
