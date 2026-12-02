import type { Prisma } from "@prisma/client";

import { prisma } from "../client";
import { jobInclude } from "./jobs";

export const batchInclude = {
  sourceDocument: { select: { id: true, title: true, sourceName: true, sourceType: true, isDemo: true, characterCount: true, condensedText: true } },
  jobs: { orderBy: { position: "asc" as const }, include: jobInclude },
} satisfies Prisma.VideoBatchInclude;

export type BatchWithRelations = Prisma.VideoBatchGetPayload<{ include: typeof batchInclude }>;

export const batchRepository = {
  findById(id: string): Promise<BatchWithRelations | null> {
    return prisma.videoBatch.findUnique({ where: { id }, include: batchInclude });
  },

  create(data: Prisma.VideoBatchCreateInput) {
    return prisma.videoBatch.create({ data });
  },

  update(id: string, data: Prisma.VideoBatchUpdateInput) {
    return prisma.videoBatch.update({ where: { id }, data });
  },

  /**
   * Creates one job per draft. Each create is its own statement (not one
   * transaction) so a failure on job 3 never rolls back jobs 1 and 2.
   */
  async createJob(data: Prisma.VideoJobCreateInput) {
    return prisma.videoJob.create({ data });
  },

  listRecent(limit = 30) {
    return prisma.videoBatch.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        sourceDocument: { select: { id: true, title: true, sourceName: true, sourceType: true, isDemo: true } },
        jobs: {
          orderBy: { position: "asc" },
          include: { concept: { select: { title: true } }, assets: { where: { assetType: "FINAL_VIDEO" } } },
        },
      },
    });
  },

  delete(id: string) {
    return prisma.videoBatch.delete({ where: { id } });
  },
};
