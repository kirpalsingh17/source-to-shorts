/**
 * PATCH  /api/settings/prompts/[key] { value } -> saves an override (empty value resets to default)
 * DELETE /api/settings/prompts/[key]           -> resets to the built-in default
 */

import { handle, ok, readJson } from "@/lib/api/handler";
import { listPromptSlots, resetPromptOverride, setPromptOverride } from "@/lib/services/promptSettingsService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PATCH = handle<{ key: string }>(async (request, { key }) => {
  const body = await readJson<{ value?: string }>(request);
  await setPromptOverride(key, body.value ?? "");
  return ok(await listPromptSlots());
});

export const DELETE = handle<{ key: string }>(async (_request, { key }) => {
  await resetPromptOverride(key);
  return ok(await listPromptSlots());
});
