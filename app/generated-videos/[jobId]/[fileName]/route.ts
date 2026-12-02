/**
 * GET /generated-videos/<jobId>/<scene-001|final>.mp4
 *
 * Streams a generated file from public/generated-videos with HTTP range
 * support so the player can seek. Exists because Next.js snapshots `public/`
 * at build time: files written at runtime would 404 under `next start`.
 * In development the static file shadows this route; the URL is identical.
 */

import fs from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

import { absoluteServedPath } from "@/lib/video/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ jobId: string; fileName: string }> }) {
  const { jobId, fileName } = await params;
  const absolutePath = absoluteServedPath(jobId, fileName);
  if (!absolutePath) return new Response("Not found", { status: 404 });

  let size: number;
  try {
    const info = await stat(absolutePath);
    if (!info.isFile()) return new Response("Not found", { status: 404 });
    size = info.size;
  } catch {
    return new Response("Not found", { status: 404 });
  }

  const headers: Record<string, string> = {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=0, must-revalidate",
  };

  const range = request.headers.get("range");
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (match) {
      const [, rawStart, rawEnd] = match;
      let start: number;
      let end: number;
      if (rawStart === "") {
        const suffix = Number(rawEnd);
        if (!Number.isFinite(suffix) || suffix <= 0) return unsatisfiable(size);
        start = Math.max(0, size - suffix);
        end = size - 1;
      } else {
        start = Number(rawStart);
        end = rawEnd === "" ? size - 1 : Number(rawEnd);
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return unsatisfiable(size);
      end = Math.min(end, size - 1);
      const stream = Readable.toWeb(fs.createReadStream(absolutePath, { start, end })) as ReadableStream<Uint8Array>;
      return new Response(stream, {
        status: 206,
        headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
      });
    }
  }

  const stream = Readable.toWeb(fs.createReadStream(absolutePath)) as ReadableStream<Uint8Array>;
  return new Response(stream, { status: 200, headers: { ...headers, "Content-Length": String(size) } });
}

function unsatisfiable(size: number): Response {
  return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
}
