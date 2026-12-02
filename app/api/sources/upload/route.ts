/**
 * POST /api/sources/upload  (multipart/form-data, field "file")
 * Creates a DOCUMENT source and extracts its text. No AI is triggered.
 */

import { handle, ok } from "@/lib/api/handler";
import { AppError } from "@/lib/domain/errors";
import { ACCEPTED_EXTENSIONS, MAX_UPLOAD_BYTES } from "@/lib/extraction/document";
import { createSourceFromUpload } from "@/lib/services/sourceService";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = handle(async (request) => {
  const form = await request.formData().catch(() => {
    throw new AppError("Expected a multipart upload with a 'file' field.", { category: "VALIDATION" });
  });
  const file = form.get("file");
  if (!(file instanceof File)) {
    throw new AppError("Choose a file to upload.", { category: "VALIDATION" });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new AppError("That file is larger than the 20 MB limit for this POC.", { category: "VALIDATION" });
  }
  const lower = file.name.toLowerCase();
  if (!ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
    throw new AppError("Unsupported file type. Upload a PDF, DOCX, TXT or Markdown file.", { category: "VALIDATION" });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  const source = await createSourceFromUpload({ buffer, fileName: file.name });
  return ok(source, 201);
});
