import { z } from "zod";
import { prisma } from "../lib/prisma";
import { apply, transformOps, type Op } from "../ot";

const MAX_OPS_PER_BATCH = 100;
const MAX_INSERT_LENGTH = 100_000;
const MAX_CONTENT_LENGTH = 500_000;
const MAX_VERSION_GAP = 1000;

const UNSTORABLE_TEXT = /\0|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

const position = z.number().int().min(0);

const opSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("insert"), pos: position, 
    text: z
      .string()
      .min(1)
      .max(MAX_INSERT_LENGTH)
      .refine((text) => !UNSTORABLE_TEXT.test(text), "contains characters that cannot be stored"),
  }),
  z.object({ type: z.literal("delete"), pos: position, length: z.number().int().min(1) }),
]);

export const docIdSchema = z.uuid();

export const opPayloadSchema = z.object({
  docId: docIdSchema,
  baseVersion: z.number().int().min(0),
  ops: z.array(opSchema).min(1).max(MAX_OPS_PER_BATCH),
});

export class OpRejectedError extends Error {}

export interface CommitInput {
  docId: string;
  userId: string;
  baseVersion: number;
  ops: Op[];
}

export interface CommitResult {
  version: number;
  ops: Op[];
}

export async function commitOps({ docId, userId, baseVersion, ops }: CommitInput): Promise<CommitResult> {
  return prisma.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<{ content: string; version: number }[]>`
        SELECT content, version FROM documents WHERE id = ${docId} FOR UPDATE`;
      if (rows.length === 0) throw new OpRejectedError("Document not found");
      const { content, version } = rows[0];
      if (baseVersion > version) throw new OpRejectedError("baseVersion is ahead of the server");
      if (version - baseVersion > MAX_VERSION_GAP) throw new OpRejectedError("Resync required");

      const history = await tx.documentOperation.findMany({
        where: { documentId: docId, version: { gt: baseVersion } },
        orderBy: { version: "asc" },
        select: { operation: true },
      });
      const committed = history.map((row) => row.operation as unknown as Op);
      const transformed = transformOps(ops, committed, false);
      if (transformed.length === 0) return { version, ops: [] };

      let next: string;
      try {
        next = apply(content, transformed);
      } catch (err) {
        if (err instanceof RangeError) throw new OpRejectedError("Operation is out of range");
        throw err;
      }
      if (next.length > MAX_CONTENT_LENGTH) throw new OpRejectedError("Document would exceed the size limit");

      const newVersion = version + transformed.length;
      await tx.documentOperation.createMany({
        data: transformed.map((op, i) => ({
          documentId: docId,
          userId,
          operation: op,
          version: version + i + 1,
        })),
      });
      await tx.document.update({ where: { id: docId }, data: { content: next, version: newVersion } });
      return { version: newVersion, ops: transformed };
    },
    { timeout: 15_000, maxWait: 15_000 },
  );
}
