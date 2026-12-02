import type { Prisma, VideoConcept } from "@prisma/client";

import { prisma } from "../client";

export const conceptRepository = {
  listForSource(sourceDocumentId: string): Promise<VideoConcept[]> {
    return prisma.videoConcept.findMany({ where: { sourceDocumentId }, orderBy: { displayOrder: "asc" } });
  },

  findById(id: string): Promise<VideoConcept | null> {
    return prisma.videoConcept.findUnique({ where: { id } });
  },

  findMany(ids: string[]): Promise<VideoConcept[]> {
    return prisma.videoConcept.findMany({ where: { id: { in: ids } } });
  },

  countSelected(sourceDocumentId: string): Promise<number> {
    return prisma.videoConcept.count({ where: { sourceDocumentId, selected: true } });
  },

  listSelected(sourceDocumentId: string): Promise<VideoConcept[]> {
    return prisma.videoConcept.findMany({ where: { sourceDocumentId, selected: true }, orderBy: { displayOrder: "asc" } });
  },

  /** Replaces concepts that the user has NOT edited or selected; keeps the rest. */
  async replaceGenerated(sourceDocumentId: string, rows: Prisma.VideoConceptCreateManyInput[]): Promise<VideoConcept[]> {
    await prisma.$transaction([
      prisma.videoConcept.deleteMany({
        where: { sourceDocumentId, userEdited: false, selected: false, jobs: { none: {} } },
      }),
      prisma.videoConcept.createMany({ data: rows }),
    ]);
    return this.listForSource(sourceDocumentId);
  },

  update(id: string, data: Prisma.VideoConceptUpdateInput): Promise<VideoConcept> {
    return prisma.videoConcept.update({ where: { id }, data });
  },

  clearSelection(sourceDocumentId: string) {
    return prisma.videoConcept.updateMany({ where: { sourceDocumentId }, data: { selected: false } });
  },
};
