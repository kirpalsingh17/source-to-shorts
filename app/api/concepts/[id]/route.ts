/** PATCH /api/concepts/[id] -> saves user edits (they become the source of truth). */

import { handle, ok, readJson } from "@/lib/api/handler";
import type { ConceptEditInput } from "@/lib/domain/dto";
import { AppError } from "@/lib/domain/errors";
import { editConcept } from "@/lib/services/analysisService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const PATCH = handle<{ id: string }>(async (request, { id }) => {
  const body = await readJson<Partial<ConceptEditInput>>(request);
  const required = ["title", "description", "videoAngle", "targetAudience", "suggestedHook"] as const;
  for (const key of required) {
    if (typeof body[key] !== "string") throw new AppError(`Missing field: ${key}`, { category: "VALIDATION" });
  }
  if (!Array.isArray(body.keyTopics)) throw new AppError("keyTopics must be a list.", { category: "VALIDATION" });
  return ok(
    await editConcept(id, {
      title: String(body.title),
      description: String(body.description),
      videoAngle: String(body.videoAngle),
      targetAudience: String(body.targetAudience),
      suggestedHook: String(body.suggestedHook),
      keyTopics: body.keyTopics.map(String),
      estimatedDuration: Number(body.estimatedDuration),
      additionalInstructions: typeof body.additionalInstructions === "string" ? body.additionalInstructions : null,
    }),
  );
});
