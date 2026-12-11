import type { Server, Socket } from "socket.io";
import { prisma } from "../lib/prisma";
import type { User } from "../types/user";
import { commitOps, docIdSchema, OpRejectedError, opPayloadSchema } from "./applyOps";
import { TimeoutError, withTimeout } from "../lib/timeout";
import { addPresence, listPresence, removePresence } from "./presence";

type Ack = (response: object) => void;

const roomOf = (docId: string): string => `doc:${docId}`;
const failure = (error: string): { ok: false; error: string } => ({ ok: false, error });

export const PRESENCE_TIMEOUT_MS = 3000;

const docRefSchema = opPayloadSchema.pick({ docId: true });

export function registerHandlers(io: Server, socket: Socket, inflight: Set<Promise<void>>): void {
  const user = socket.data.user as User;

  function run(task: () => Promise<void>): void {
    const promise: Promise<void> = task()
      .catch((err: unknown) => console.error("[Socket] Handler error:", err))
      .finally(() => inflight.delete(promise));
    inflight.add(promise);
  }

  function on(event: string, handler: (payload: unknown) => Promise<object>): void {
    socket.on(event, (payload: unknown, ack: unknown) => {
      const reply: Ack = typeof ack === "function" ? (ack as Ack) : () => undefined;
      run(async () => {
        try {
          reply(await handler(payload));
        } catch (err) {
          console.error(`[Socket] ${event} failed:`, err);
          reply(failure(err instanceof TimeoutError ? "Presence service unavailable" : "Internal error"));
        }
      });
    });
  }

  async function broadcastPresence(docId: string): Promise<void> {
    const users = await withTimeout(listPresence(docId), PRESENCE_TIMEOUT_MS);
    io.to(roomOf(docId)).emit("presence", { docId, users });
  }

  on("doc:join", async (payload) => {
    const parsed = docRefSchema.safeParse(payload);
    if (!parsed.success) return failure("Invalid document id");
    const { docId } = parsed.data;

    const room = roomOf(docId);
    await socket.join(room);
    let users: User[];
    try {
      await withTimeout(addPresence(docId, socket.id, user), PRESENCE_TIMEOUT_MS);
      if (!socket.connected) {
        await withTimeout(removePresence(docId, socket.id), PRESENCE_TIMEOUT_MS);
        return failure("Disconnected");
      }
      users = await withTimeout(listPresence(docId), PRESENCE_TIMEOUT_MS);
    } catch (err) {
      await socket.leave(room);
      void withTimeout(removePresence(docId, socket.id), PRESENCE_TIMEOUT_MS).catch(() => undefined);
      throw err;
    }

    const doc = await prisma.document.findUnique({
      where: { id: docId },
      select: { id: true, title: true, content: true, version: true },
    });
    if (!doc) {
      await socket.leave(room);
      await withTimeout(removePresence(docId, socket.id), PRESENCE_TIMEOUT_MS);
      return failure("Document not found");
    }

    io.to(room).emit("presence", { docId, users });
    return { ok: true, doc, users };
  });

  on("doc:leave", async (payload) => {
    const parsed = docRefSchema.safeParse(payload);
    if (!parsed.success) return failure("Invalid document id");
    const { docId } = parsed.data;

    await socket.leave(roomOf(docId));
    await withTimeout(removePresence(docId, socket.id), PRESENCE_TIMEOUT_MS);
    await broadcastPresence(docId);
    return { ok: true };
  });

  on("doc:op", async (payload) => {
    const parsed = opPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return failure(`Invalid payload: ${issue.path.join(".") || "root"} ${issue.message}`);
    }
    const { docId, baseVersion, ops } = parsed.data;
    if (!socket.rooms.has(roomOf(docId))) return failure("Join the document first");

    let result;
    try {
      result = await commitOps({ docId, userId: user.id, baseVersion, ops });
    } catch (err) {
      if (err instanceof OpRejectedError) return failure(err.message);
      throw err;
    }

    if (result.ops.length > 0) {
      socket.to(roomOf(docId)).emit("doc:op", { docId, ops: result.ops, version: result.version, userId: user.id });
    }
    return { ok: true, version: result.version, count: result.ops.length };
  });

  socket.on("disconnecting", () => {
    const docIds = [...socket.rooms]
      .filter((room) => room.startsWith("doc:"))
      .map((room) => room.slice("doc:".length))
      .filter((id) => docIdSchema.safeParse(id).success);
    for (const docId of docIds) {
      run(async () => {
        await withTimeout(removePresence(docId, socket.id), PRESENCE_TIMEOUT_MS);
        await broadcastPresence(docId);
      });
    }
  });
}
