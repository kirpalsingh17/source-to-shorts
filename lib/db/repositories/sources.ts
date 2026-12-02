import type { Prisma, SourceDocument } from "@prisma/client";

import { prisma } from "../client";

export const sourceRepository = {
  create(data: Prisma.SourceDocumentCreateInput): Promise<SourceDocument> {
    return prisma.sourceDocument.create({ data });
  },

  findById(id: string): Promise<SourceDocument | null> {
    return prisma.sourceDocument.findUnique({ where: { id } });
  },

  update(id: string, data: Prisma.SourceDocumentUpdateInput): Promise<SourceDocument> {
    return prisma.sourceDocument.update({ where: { id }, data });
  },

  listRecent(limit = 50) {
    return prisma.sourceDocument.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        _count: { select: { concepts: true, batches: true } },
        batches: {
          orderBy: { createdAt: "desc" },
          include: { jobs: { select: { id: true, status: true, position: true, actualCost: true, estimatedCost: true, completedAt: true } } },
        },
        analyses: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true } },
      },
    });
  },

  delete(id: string): Promise<SourceDocument> {
    return prisma.sourceDocument.delete({ where: { id } });
  },

  findWithAnalysis(id: string) {
    return prisma.sourceDocument.findUnique({
      where: { id },
      include: {
        analyses: { orderBy: { createdAt: "desc" }, take: 1 },
        _count: { select: { concepts: true, batches: true } },
        costs: true,
      },
    });
  },

  latestAnalysis(sourceDocumentId: string) {
    return prisma.contentAnalysis.findFirst({ where: { sourceDocumentId }, orderBy: { createdAt: "desc" } });
  },

  createAnalysis(data: Prisma.ContentAnalysisCreateInput) {
    return prisma.contentAnalysis.create({ data });
  },

  updateAnalysis(id: string, data: Prisma.ContentAnalysisUpdateInput) {
    return prisma.contentAnalysis.update({ where: { id }, data });
  },
};
