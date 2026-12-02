import type { Prisma } from "@prisma/client";

import { prisma } from "../client";

export const costRepository = {
  create(data: Prisma.CostRecordCreateInput) {
    return prisma.costRecord.create({ data });
  },

  listForSource(sourceDocumentId: string) {
    return prisma.costRecord.findMany({ where: { sourceDocumentId }, orderBy: { createdAt: "asc" } });
  },

  listForJob(videoJobId: string) {
    return prisma.costRecord.findMany({ where: { videoJobId }, orderBy: { createdAt: "asc" } });
  },

  /** Replaces the ESTIMATE rows for a job (estimates are recalculated, actuals are append-only). */
  async replaceJobEstimates(videoJobId: string, rows: Omit<Prisma.CostRecordCreateManyInput, "videoJobId">[]) {
    await prisma.$transaction([
      prisma.costRecord.deleteMany({ where: { videoJobId, kind: "ESTIMATE" } }),
      prisma.costRecord.createMany({ data: rows.map((r) => ({ ...r, videoJobId })) }),
    ]);
  },

  async sumActualForJob(videoJobId: string): Promise<number> {
    const agg = await prisma.costRecord.aggregate({ where: { videoJobId, kind: "ACTUAL" }, _sum: { amountUsd: true } });
    return agg._sum.amountUsd ?? 0;
  },
};

export const settingsRepository = {
  async get(key: string): Promise<string | null> {
    const row = await prisma.applicationSetting.findUnique({ where: { key } });
    return row?.value ?? null;
  },
  async set(key: string, value: string): Promise<void> {
    await prisma.applicationSetting.upsert({ where: { key }, update: { value }, create: { key, value } });
  },
  async all(): Promise<Record<string, string>> {
    const rows = await prisma.applicationSetting.findMany();
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  },
  async delete(key: string): Promise<void> {
    await prisma.applicationSetting.deleteMany({ where: { key } });
  },
};
