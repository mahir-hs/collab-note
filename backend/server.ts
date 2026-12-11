import { config } from "./src/config/env";
import { createServer } from "./src/createServer";

async function main(): Promise<void> {
  const { httpServer, close } = await createServer();

  httpServer.listen(config.PORT, () => {
    console.log(`[Server] Listening on port ${config.PORT} (${config.NODE_ENV})`);
  });

  let shuttingDown = false;

  async function shutdown(): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log("[Server] Shutting down");
    setTimeout(() => process.exit(1), 10000);
    await close();
    process.exit(0);
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[Server] Failed to start:", err);
  process.exit(1);
});
