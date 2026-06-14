import { Server, Socket } from "socket.io";
import { prisma } from "../../lib/prisma";
import { getRedisClient } from "../../lib/redis";

export function registerDocumentHandlers(io: Server, socket: Socket) {
  socket.on("document:join", async (docId: string, callback) => {
    try {
      const document = await prisma.document.findUnique({
        where: { id: docId },
      });

      if (!document) {
        callback({ error: "Document not found" });
        return;
      }

      socket.join(`doc:${docId}`);

      const redis = await getRedisClient();
      await redis.sAdd(`presence:${docId}`, socket.id);

      const presenceCount = await redis.sCard(`presence:${docId}`);

      io.to(`doc:${docId}`).emit("presence:updated", { count: presenceCount });

      callback({ success: true, document });
    } catch (err) {
      callback({ error: "Failed to join document" });
    }
  });

  socket.on("document:edit", async (data: { docId: string; content: string }, callback) => {
    try {
      const { docId, content } = data;

      const document = await prisma.document.update({
        where: { id: docId },
        data: { content, version: { increment: 1 } },
      });

      socket.to(`doc:${docId}`).emit("document:updated", {
        content: document.content,
        version: document.version,
      });

      callback({ success: true, version: document.version });
    } catch (err) {
      callback({ error: "Failed to save edit" });
    }
  });

  socket.on("document:leave", async (docId: string) => {
    socket.leave(`doc:${docId}`);

    const redis = await getRedisClient();
    await redis.sRem(`presence:${docId}`, socket.id);

    const presenceCount = await redis.sCard(`presence:${docId}`);
    io.to(`doc:${docId}`).emit("presence:updated", { count: presenceCount });
  });

  socket.on("disconnecting", async () => {
    const redis = await getRedisClient();
    for (const room of socket.rooms) {
      if (room.startsWith("doc:")) {
        const docId = room.replace("doc:", "");
        await redis.sRem(`presence:${docId}`, socket.id);
        const presenceCount = await redis.sCard(`presence:${docId}`);
        io.to(room).emit("presence:updated", { count: presenceCount });
      }
    }
  });
}
