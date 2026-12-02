/**
 * Shared loaders for server components (server-only).
 */

import "server-only";

import { notFound } from "next/navigation";

import { AppError } from "@/lib/domain/errors";
import { prisma } from "@/lib/db/client";
import { getBatch } from "./batchService";

export async function loadBatchOr404(id: string) {
  const batch = await getBatch(id).catch((e) => {
    if (e instanceof AppError && e.category === "NOT_FOUND") notFound();
    throw e;
  });
  const source = await prisma.sourceDocument.findUnique({
    where: { id: batch.sourceDocumentId },
    select: { characterCount: true, condensedText: true },
  });
  const sourceChars = source?.condensedText?.length ?? source?.characterCount ?? 0;
  return { batch, sourceChars };
}

export function batchLinks(batch: { id: string; sourceDocumentId: string }) {
  return {
    create: "/",
    plans: `/batches/${batch.id}/plans`,
    generate: `/batches/${batch.id}/generate`,
    results: `/batches/${batch.id}/results`,
  };
}
