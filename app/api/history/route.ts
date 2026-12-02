/** GET /api/history -> recent sources and batches (read-only, from SQLite). */

import { handle, ok } from "@/lib/api/handler";
import { listHistory } from "@/lib/services/historyService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => ok(await listHistory()));
