/**
 * Local filesystem layout for generated files (server-only).
 *
 *   public/generated-videos/<jobId>/scene-001.mp4
 *   public/generated-videos/<jobId>/final.mp4
 *
 * Paths are always derived from server-generated ids, never from user input,
 * and every resolved path is verified to stay inside the storage root.
 * Uploaded source files and temporary audio live under storage/ (not public).
 */

import "server-only";

import fs from "node:fs/promises";
import path from "node:path";

export const GENERATED_ROOT = path.join(process.cwd(), "public", "generated-videos");
export const STORAGE_ROOT = path.join(process.cwd(), "storage");
export const PUBLIC_PREFIX = "/generated-videos";

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SAFE_FILE = /^(scene-\d{3}|final)\.mp4$/;

export function assertSafeId(id: string): void {
  if (!SAFE_ID.test(id)) throw new Error("Refusing to build a file path from an unsafe id.");
}

function inside(root: string, target: string): string {
  const resolved = path.resolve(target);
  if (!resolved.startsWith(path.resolve(root) + path.sep)) {
    throw new Error("Resolved path escaped the storage directory.");
  }
  return resolved;
}

export function jobDirectory(jobId: string): string {
  assertSafeId(jobId);
  return inside(GENERATED_ROOT, path.join(GENERATED_ROOT, jobId));
}

export async function ensureJobDirectory(jobId: string): Promise<string> {
  const dir = jobDirectory(jobId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export function sceneFileName(sceneIndex: number): string {
  return `scene-${String(sceneIndex + 1).padStart(3, "0")}.mp4`;
}

export function absoluteScenePath(jobId: string, sceneIndex: number): string {
  return inside(GENERATED_ROOT, path.join(jobDirectory(jobId), sceneFileName(sceneIndex)));
}

export function absoluteFinalPath(jobId: string): string {
  return inside(GENERATED_ROOT, path.join(jobDirectory(jobId), "final.mp4"));
}

/**
 * The reference file a direct-generation job (image-to-video, edit-upload)
 * was built from. Lives under storage/ (not public/generated-videos) - that
 * directory gets wiped and rebuilt every time a job (re)starts generation
 * (see startJob in generationService.ts), which would destroy an uploaded
 * reference sitting alongside the generated clips.
 */
const REFERENCE_ROOT = path.join(STORAGE_ROOT, "references");

function referenceDirectory(jobId: string): string {
  assertSafeId(jobId);
  return inside(REFERENCE_ROOT, path.join(REFERENCE_ROOT, jobId));
}

export async function ensureReferenceDirectory(jobId: string): Promise<string> {
  const dir = referenceDirectory(jobId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/**
 * `index` supports image-to-video's multi-image modes (first/last frame,
 * multiple subjects — up to 3 reference images per job); everything else
 * still has exactly one reference file at index 1.
 */
export function absoluteReferencePath(jobId: string, extension: string, index = 1): string {
  if (!/^[a-z0-9]{2,5}$/i.test(extension)) throw new Error("Refusing to build a reference path from an unsafe extension.");
  if (!Number.isInteger(index) || index < 1 || index > 9) throw new Error("Refusing to build a reference path with an unsafe index.");
  return inside(REFERENCE_ROOT, path.join(referenceDirectory(jobId), `reference-${index}.${extension}`));
}

/** Deletes a job's uploaded reference file(s), if any. Missing folders are fine. */
export async function removeReferenceDirectory(jobId: string): Promise<void> {
  await fs.rm(referenceDirectory(jobId), { recursive: true, force: true });
}

const REFERENCE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};
const REFERENCE_MIME_TYPES: Record<string, string> = Object.fromEntries(Object.entries(REFERENCE_EXTENSIONS).map(([mime, ext]) => [ext, mime]));

/** Mime type -> file extension for reference files (image-to-video / edit-upload). */
export function extensionForMimeType(mimeType: string): string {
  return REFERENCE_EXTENSIONS[mimeType] ?? "bin";
}

/** File extension -> mime type — the read-side inverse of extensionForMimeType. */
export function mimeTypeForExtension(extension: string): string {
  return REFERENCE_MIME_TYPES[extension.toLowerCase()] ?? "application/octet-stream";
}

/**
 * All of a job's uploaded reference files, in upload order (reference-1,
 * reference-2, ...) — image-to-video's multi-image modes read every file
 * back this way instead of assuming exactly one.
 */
export async function listReferenceFiles(jobId: string): Promise<{ path: string; mimeType: string }[]> {
  const dir = referenceDirectory(jobId);
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  return names
    .map((name) => {
      const match = /^reference-(\d+)\.([a-z0-9]+)$/i.exec(name);
      return match ? { index: Number(match[1]), name, extension: match[2] } : null;
    })
    .filter((f): f is { index: number; name: string; extension: string } => f !== null)
    .sort((a, b) => a.index - b.index)
    .map((f) => ({ path: inside(REFERENCE_ROOT, path.join(dir, f.name)), mimeType: mimeTypeForExtension(f.extension) }));
}

export function publicScenePath(jobId: string, sceneIndex: number): string {
  assertSafeId(jobId);
  return `${PUBLIC_PREFIX}/${jobId}/${sceneFileName(sceneIndex)}`;
}

export function publicFinalPath(jobId: string): string {
  assertSafeId(jobId);
  return `${PUBLIC_PREFIX}/${jobId}/final.mp4`;
}

/** Resolves a served file safely from route params. */
export function absoluteServedPath(jobId: string, fileName: string): string | null {
  if (!SAFE_ID.test(jobId) || !SAFE_FILE.test(fileName)) return null;
  try {
    return inside(GENERATED_ROOT, path.join(jobDirectory(jobId), fileName));
  } catch {
    return null;
  }
}

export async function fileExists(absolutePath: string): Promise<boolean> {
  try {
    const info = await fs.stat(absolutePath);
    return info.isFile() && info.size > 0;
  } catch {
    return false;
  }
}

/** Deletes a job's folder (scenes + final). Missing folders are fine. */
export async function removeJobDirectory(jobId: string): Promise<void> {
  const dir = jobDirectory(jobId);
  await fs.rm(dir, { recursive: true, force: true });
}

export async function removeFile(absolutePath: string): Promise<void> {
  inside(GENERATED_ROOT, absolutePath);
  await fs.rm(absolutePath, { force: true });
}

/** Scratch space for uploads and downloaded audio (outside public/). */
export async function tempDirectory(purpose: string): Promise<string> {
  const dir = path.join(STORAGE_ROOT, "tmp", `${purpose}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}
