import { createClient, RedisClientType } from "redis";

let client: RedisClientType | null = null;

export async function getRedisClient(): Promise<RedisClientType> {
  if (client?.isReady) {
    return client;
  }

  client = createClient({
    socket: {
      host: process.env.REDIS_HOST || "localhost",
      port: parseInt(process.env.REDIS_PORT || "6379", 10),
      reconnectStrategy: (retries) => Math.min(retries * 100, 3000),
    },
  }) as RedisClientType;

  client.on("error", (err) => console.error("[Redis] Error:", err));
  client.on("reconnecting", () => console.warn("[Redis] Reconnecting..."));
  client.on("ready", () => console.log("[Redis] Connected"));

  await client.connect();
  return client;
}

export async function disconnectRedis(): Promise<void> {
  if (client?.isOpen) {
    await client.quit();
  }
}
