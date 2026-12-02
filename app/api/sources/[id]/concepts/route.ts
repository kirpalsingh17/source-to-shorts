/**
 * GET  /api/sources/[id]/concepts -> ConceptDto[]
 * POST /api/sources/[id]/concepts -> explicit, paid concept generation
 */

import { handle, ok } from "@/lib/api/handler";
import { generateConcepts, listConcepts } from "@/lib/services/analysisService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle<{ id: string }>(async (_request, { id }) => ok(await listConcepts(id)));
export const POST = handle<{ id: string }>(async (_request, { id }) => ok(await generateConcepts(id)));
