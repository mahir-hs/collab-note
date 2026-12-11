import type http from "http";
import { createAdapter } from "@socket.io/redis-adapter";
import { Server } from "socket.io";
import { verifyToken } from "../auth/token";
import { corsOrigin } from "../lib/cors";
import { getRedisClient } from "../lib/redis";
import { registerHandlers } from "./handlers";

export interface SocketLayer {
  io: Server;
  close(): Promise<void>;
}

export async function setupSocket(httpServer: http.Server): Promise<SocketLayer> {
  const pub = (await getRedisClient()).duplicate();
  const sub = pub.duplicate();
  for (const client of [pub, sub]) client.on("error", (err) => console.error("[Redis] Error:", err.message));
  await Promise.all([pub.connect(), sub.connect()]);

  const io = new Server(httpServer, {
    cors: { origin: corsOrigin },
    adapter: createAdapter(pub, sub),
  });

  io.use((socket, next) => {
    const token: unknown = socket.handshake.auth.token;
    try {
      if (typeof token !== "string") throw new Error("missing token");
      socket.data.user = verifyToken(token);
      next();
    } catch {
      next(new Error("UNAUTHORIZED"));
    }
  });

  const inflight = new Set<Promise<void>>();
  io.on("connection", (socket) => registerHandlers(io, socket, inflight));

  async function close(): Promise<void> {
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
      httpServer.closeAllConnections();
    });
    await Promise.allSettled([...inflight]);
    await Promise.all([pub.quit(), sub.quit()]);
  }

  return { io, close };
}
