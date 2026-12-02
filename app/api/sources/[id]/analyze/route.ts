/** POST /api/sources/[id]/analyze -> explicit, paid content analysis. */

import { handle, ok } from "@/lib/api/handler";
import { analyzeSource } from "@/lib/services/analysisService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>(async (_request, { id }) => ok(await analyzeSource(id)));
