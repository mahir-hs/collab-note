import { Router } from "express";
import { prisma } from "../lib/prisma";
import { getRedisClient } from "../lib/redis";
import { withTimeout } from "../lib/timeout";

type Status = "up" | "down";

async function check(probe: () => Promise<unknown>): Promise<Status> {
  try {
    await withTimeout(probe(), 2000);
    return "up";
  } catch {
    return "down";
  }
}

const router = Router();

router.get("/", async (_req, res) => {
  const [db, redis] = await Promise.all([
    check(() => prisma.$queryRaw`SELECT 1`),
    check(async () => (await getRedisClient()).ping()),
  ]);
  const ok = db === "up" && redis === "up";
  res.status(ok ? 200 : 503).json({ status: ok ? "ok" : "error", db, redis });
});

export default router;
