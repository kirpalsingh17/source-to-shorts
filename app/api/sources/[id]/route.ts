/**
 * GET    /api/sources/[id]  -> SourceDto (with latest analysis)
 * DELETE /api/sources/[id]  -> removes the source, its concepts, batches, jobs and files
 */

import { handle, ok } from "@/lib/api/handler";
import { deleteSource, getSource } from "@/lib/services/sourceService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle<{ id: string }>(async (_request, { id }) => ok(await getSource(id)));

export const DELETE = handle<{ id: string }>(async (_request, { id }) => {
  await deleteSource(id);
  return ok({ deleted: true });
});
