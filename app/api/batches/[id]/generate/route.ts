/**
 * POST /api/batches/[id]/generate  { jobIds?: string[] }
 * Starts every CONFIRMED job independently (scene planning + first Veo clips).
 * This is the expensive action; the UI shows the cost confirmation before it.
 */

import { handle, ok, readJson } from "@/lib/api/handler";
import { startBatch } from "@/lib/services/batchService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>(async (request, { id }) => {
  const body = await readJson<{ jobIds?: string[] }>(request).catch(() => ({ jobIds: undefined }));
  return ok(await startBatch(id, Array.isArray(body.jobIds) ? body.jobIds.map(String) : undefined));
});
