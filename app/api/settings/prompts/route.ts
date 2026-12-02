/** GET /api/settings/prompts -> every editable prompt slot, its default and any saved override. */

import { handle, ok } from "@/lib/api/handler";
import { listPromptSlots } from "@/lib/services/promptSettingsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(async () => ok(await listPromptSlots()));
