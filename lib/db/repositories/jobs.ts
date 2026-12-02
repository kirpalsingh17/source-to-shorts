import type { Prisma } from "@prisma/client";

import { prisma } from "../client";

/** Everything the UI and the state machine need about one job. */
export const jobInclude = {
  concept: true,
  plans: { orderBy: { version: "desc" as const } },
  scenes: { orderBy: { sceneIndex: "asc" as const }, include: { assets: true } },
  assets: true,
  attempts: { orderBy: { startedAt: "asc" as const } },
  costs: { orderBy: { createdAt: "asc" as const } },
  batch: { select: { id: true, sourceDocumentId: true, sourceDocument: { select: { title: true, sourceName: true, sourceType: true, isDemo: true } } } },
} satisfies Prisma.VideoJobInclude;

export type JobWithRelations = Prisma.VideoJobGetPayload<{ include: typeof jobInclude }>;

export const jobRepository = {
  findById(id: string): Promise<JobWithRelations | null> {
    return prisma.videoJob.findUnique({ where: { id }, include: jobInclude });
  },

  findBasic(id: string) {
    return prisma.videoJob.findUnique({ where: { id } });
  },

  update(id: string, data: Prisma.VideoJobUpdateInput) {
    return prisma.videoJob.update({ where: { id }, data });
  },

  delete(id: string) {
    return prisma.videoJob.delete({ where: { id } });
  },

  // ---- plans ------------------------------------------------------------------

  async createPlan(jobId: string, data: Omit<Prisma.VideoPlanCreateInput, "job" | "version">) {
    const latest = await prisma.videoPlan.findFirst({ where: { videoJobId: jobId }, orderBy: { version: "desc" } });
    const version = (latest?.version ?? 0) + 1;
    return prisma.$transaction(async (tx) => {
      await tx.videoPlan.updateMany({ where: { videoJobId: jobId, status: { not: "SUPERSEDED" } }, data: { status: "SUPERSEDED" } });
      const plan = await tx.videoPlan.create({ data: { ...data, version, job: { connect: { id: jobId } } } });
      await tx.videoJob.update({ where: { id: jobId }, data: { currentPlanId: plan.id } });
      return plan;
    });
  },

  updatePlan(id: string, data: Prisma.VideoPlanUpdateInput) {
    return prisma.videoPlan.update({ where: { id }, data });
  },

  findPlan(id: string) {
    return prisma.videoPlan.findUnique({ where: { id } });
  },

  // ---- scenes ---------------------------------------------------------------

  async replaceScenes(jobId: string, rows: Omit<Prisma.VideoSceneCreateManyInput, "videoJobId">[]) {
    await prisma.$transaction([
      prisma.videoScene.deleteMany({ where: { videoJobId: jobId } }),
      prisma.videoScene.createMany({ data: rows.map((r) => ({ ...r, videoJobId: jobId })) }),
    ]);
    return prisma.videoScene.findMany({ where: { videoJobId: jobId }, orderBy: { sceneIndex: "asc" } });
  },

  updateScene(id: string, data: Prisma.VideoSceneUpdateInput) {
    return prisma.videoScene.update({ where: { id }, data });
  },

  /** Appends one scene (extend flow) without touching existing scenes. */
  createScene(data: Prisma.VideoSceneUncheckedCreateInput) {
    return prisma.videoScene.create({ data });
  },

  listScenes(jobId: string) {
    return prisma.videoScene.findMany({ where: { videoJobId: jobId }, orderBy: { sceneIndex: "asc" }, include: { assets: true } });
  },

  // ---- attempts ----------------------------------------------------------------

  async createAttempt(data: Prisma.GenerationAttemptCreateInput) {
    return prisma.generationAttempt.create({ data });
  },

  updateAttempt(id: string, data: Prisma.GenerationAttemptUpdateInput) {
    return prisma.generationAttempt.update({ where: { id }, data });
  },

  async nextAttemptNumber(where: { videoJobId?: string; sceneId?: string; sourceDocumentId?: string; kind: string }) {
    const count = await prisma.generationAttempt.count({ where });
    return count + 1;
  },

  // ---- assets --------------------------------------------------------------------

  createAsset(data: Prisma.VideoAssetCreateInput) {
    return prisma.videoAsset.create({ data });
  },

  deleteAssets(where: Prisma.VideoAssetWhereInput) {
    return prisma.videoAsset.deleteMany({ where });
  },
};
