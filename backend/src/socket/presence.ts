import { getRedisClient } from "../lib/redis";
import type { User } from "../types/user";

// Safety net for entries orphaned by a crashed instance; refreshed on join only, not on activity.
const PRESENCE_TTL_SECONDS = 6 * 60 * 60;

const key = (docId: string): string => `presence:${docId}`;

export async function addPresence(docId: string, socketId: string, user: User): Promise<void> {
  const redis = await getRedisClient();
  await redis.hSet(key(docId), socketId, JSON.stringify(user));
  await redis.expire(key(docId), PRESENCE_TTL_SECONDS);
}

export async function removePresence(docId: string, socketId: string): Promise<void> {
  const redis = await getRedisClient();
  await redis.hDel(key(docId), socketId);
}

export async function listPresence(docId: string): Promise<User[]> {
  const redis = await getRedisClient();
  const entries = await redis.hGetAll(key(docId));
  const byId = new Map<string, User>();
  for (const value of Object.values(entries)) {
    const user = JSON.parse(value) as User;
    byId.set(user.id, user);
  }
  return [...byId.values()];
}
