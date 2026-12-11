import http from "http";
import type { Server } from "socket.io";
import { createApp } from "./app";
import { prisma } from "./lib/prisma";
import { disconnectRedis } from "./lib/redis";
import { setupSocket } from "./socket/setup";

export interface AppServer {
  httpServer: http.Server;
  io: Server;
  close(): Promise<void>;
}

export async function createServer(): Promise<AppServer> {
  const httpServer = http.createServer(createApp());
  const socketLayer = await setupSocket(httpServer);

  async function close(): Promise<void> {
    await socketLayer.close();
    await prisma.$disconnect();
    await disconnectRedis();
  }

  return { httpServer, io: socketLayer.io, close };
}
