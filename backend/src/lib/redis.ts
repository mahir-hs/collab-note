import { createClient, RedisClientType } from "redis";
import { config } from "../config/env";

let client: RedisClientType | null = null;
let connecting: Promise<RedisClientType> | null = null;

export function getRedisClient(): Promise<RedisClientType> {
  if (connecting) return connecting;

  const created = createClient({
    socket: {
      host: config.REDIS_HOST,
      port: config.REDIS_PORT,
      reconnectStrategy: (retries) => Math.min(retries * 100, 3000),
    },
  }) as RedisClientType;
  created.on("error", (err) => console.error("[Redis] Error:", err.message));

  client = created;
  connecting = created.connect().then(
    () => created,
    (err) => {
      if (client === created) {
        client = null;
        connecting = null;
      }
      throw err;
    },
  );
  return connecting;
}

export async function disconnectRedis(): Promise<void> {
  const current = client;
  client = null;
  connecting = null;
  if (current?.isOpen) {
    await current.quit();
  }
}

