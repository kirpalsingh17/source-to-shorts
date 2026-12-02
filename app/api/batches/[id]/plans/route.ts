/** POST /api/batches/[id]/plans -> one independent plan generation per job (paid). */

import { handle, ok } from "@/lib/api/handler";
import { generatePlansForBatch } from "@/lib/services/batchService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>(async (_request, { id }) => ok(await generatePlansForBatch(id)));
