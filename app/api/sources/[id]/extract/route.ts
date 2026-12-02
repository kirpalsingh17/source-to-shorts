/** POST /api/sources/[id]/extract -> re-runs extraction for a failed URL source. */

import { handle, ok } from "@/lib/api/handler";
import { retryExtraction } from "@/lib/services/sourceService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>(async (_request, { id }) => ok(await retryExtraction(id)));
