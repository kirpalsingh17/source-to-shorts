/** POST /api/concepts/[id]/select -> toggles selection (max 4, never silently deselects). */

import { handle, ok } from "@/lib/api/handler";
import { toggleSelect } from "@/lib/services/analysisService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle<{ id: string }>(async (_request, { id }) => ok(await toggleSelect(id)));
