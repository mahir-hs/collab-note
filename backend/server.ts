import "dotenv/config";
import http from "http";
import { config } from "./src/config/env";
import app from "./src/app";
import { setupSocket } from "./src/socket/setup";
import { prisma } from "./src/lib/prisma";
import { disconnectRedis } from "./src/lib/redis";

const server = http.createServer(app);
const io = setupSocket(server);

async function start() {
  server.listen(config.PORT, () => {
    console.log(`[Server] Running on port ${config.PORT} (${config.NODE_ENV})`);
  });
}

async function shutdown() {
  console.log("[Server] Shutting down gracefully...");
  io.close();
  server.close(async () => {
    await prisma.$disconnect();
    await disconnectRedis();
    console.log("[Server] Shutdown complete");
    process.exit(0);
  });

  setTimeout(() => {
    console.error("[Server] Forced shutdown after timeout");
    process.exit(1);
  }, 10000);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

start();
