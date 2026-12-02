/**
 * POST /api/videos/edit-upload  (multipart/form-data)
 *   file, prompt, videoModel, reformat?, requestedDuration?, aspectRatio?, resolution?, characterImage?
 *
 * Generates an edited version of a freshly uploaded video (one the model
 * didn't itself generate). See directGenerationService.ts.
 */

import { handle, ok } from "@/lib/api/handler";
import { AppError } from "@/lib/domain/errors";
import { createVideoEditFromUpload } from "@/lib/services/directGenerationService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (request) => {
  const form = await request.formData().catch(() => {
    throw new AppError("Expected a multipart upload with a 'file' field.", { category: "VALIDATION" });
  });
  const file = form.get("file");
  if (!(file instanceof File)) throw new AppError("Choose a video to upload.", { category: "VALIDATION" });

  const prompt = String(form.get("prompt") ?? "");
  const videoModel = String(form.get("videoModel") ?? "");
  const reformat = form.get("reformat") === "true";
  const requestedDuration = form.get("requestedDuration") ? Number(form.get("requestedDuration")) : undefined;
  const aspectRatio = form.get("aspectRatio") ? String(form.get("aspectRatio")) : undefined;
  const resolution = form.get("resolution") ? String(form.get("resolution")) : undefined;
  const characterImageFile = form.get("characterImage");

  const videoBuffer = Buffer.from(await file.arrayBuffer());
  const characterImage =
    characterImageFile instanceof File ? { buffer: Buffer.from(await characterImageFile.arrayBuffer()), mimeType: characterImageFile.type } : undefined;
  const batch = await createVideoEditFromUpload({
    prompt,
    videoModel,
    videoBuffer,
    videoMimeType: file.type,
    reformat,
    requestedDuration,
    aspectRatio,
    resolution,
    characterImage,
  });
  return ok(batch, 201);
});
