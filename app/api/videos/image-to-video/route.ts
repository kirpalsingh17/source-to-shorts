/**
 * POST /api/videos/image-to-video  (multipart/form-data)
 *   images (1-3 files, repeated field), prompt, mode, requestedDuration, aspectRatio, resolution, videoModel
 *
 * Generates one video directly from 1-3 reference images + prompt — no
 * document, no analysis, no AI-written plan. `mode` picks the label shown
 * in History (single / interpolation / reference) — the model infers which
 * behaviour to actually perform from the images + prompt wording.
 * See directGenerationService.ts.
 */

import { handle, ok } from "@/lib/api/handler";
import { AppError } from "@/lib/domain/errors";
import { createImageToVideo, type ImageToVideoMode } from "@/lib/services/directGenerationService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MODES = new Set<ImageToVideoMode>(["single", "interpolation", "reference"]);

export const POST = handle(async (request) => {
  const form = await request.formData().catch(() => {
    throw new AppError("Expected a multipart upload with an 'images' field.", { category: "VALIDATION" });
  });
  const files = form.getAll("images").filter((f): f is File => f instanceof File);
  if (files.length === 0) throw new AppError("Choose at least one image to upload.", { category: "VALIDATION" });

  const prompt = String(form.get("prompt") ?? "");
  const modeRaw = String(form.get("mode") ?? "single");
  const mode: ImageToVideoMode = MODES.has(modeRaw as ImageToVideoMode) ? (modeRaw as ImageToVideoMode) : "single";
  const requestedDuration = Number(form.get("requestedDuration"));
  const aspectRatio = String(form.get("aspectRatio") ?? "");
  const resolution = String(form.get("resolution") ?? "");
  const videoModel = String(form.get("videoModel") ?? "");
  const category = form.get("category") ? String(form.get("category")) : null;
  const style = form.get("style") ? String(form.get("style")) : null;

  const images = await Promise.all(files.map(async (file) => ({ buffer: Buffer.from(await file.arrayBuffer()), mimeType: file.type })));
  const batch = await createImageToVideo({
    prompt,
    requestedDuration,
    aspectRatio,
    resolution,
    videoModel,
    images,
    mode,
    category,
    style,
  });
  return ok(batch, 201);
});
