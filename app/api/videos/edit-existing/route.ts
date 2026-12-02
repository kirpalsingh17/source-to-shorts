/**
 * POST /api/videos/edit-existing  (multipart/form-data)
 *   prompt, sourceJobId, videoModel, reformat?, requestedDuration?, aspectRatio?, resolution?, characterImage?
 *
 * Generates an edited version of a video already completed in this app, via
 * Gemini Omni Flash's multi-turn chaining (no re-upload). See
 * directGenerationService.ts. Multipart (not JSON) so an optional character
 * reference photo can ride along with the rest of the fields.
 */

import { handle, ok } from "@/lib/api/handler";
import { AppError } from "@/lib/domain/errors";
import { createVideoEditFromExisting } from "@/lib/services/directGenerationService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (request) => {
  const form = await request.formData().catch(() => {
    throw new AppError("Expected a multipart request.", { category: "VALIDATION" });
  });
  const sourceJobId = form.get("sourceJobId");
  if (typeof sourceJobId !== "string" || !sourceJobId) throw new AppError("Choose a video to edit.", { category: "VALIDATION" });

  const prompt = String(form.get("prompt") ?? "");
  const videoModel = String(form.get("videoModel") ?? "");
  const reformat = form.get("reformat") === "true";
  const requestedDuration = form.get("requestedDuration") ? Number(form.get("requestedDuration")) : undefined;
  const aspectRatio = form.get("aspectRatio") ? String(form.get("aspectRatio")) : undefined;
  const resolution = form.get("resolution") ? String(form.get("resolution")) : undefined;
  const characterImageFile = form.get("characterImage");

  const characterImage =
    characterImageFile instanceof File ? { buffer: Buffer.from(await characterImageFile.arrayBuffer()), mimeType: characterImageFile.type } : undefined;
  const batch = await createVideoEditFromExisting({
    prompt,
    sourceJobId,
    videoModel,
    reformat,
    requestedDuration,
    aspectRatio,
    resolution,
    characterImage,
  });
  return ok(batch, 201);
});
