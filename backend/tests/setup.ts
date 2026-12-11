import { afterAll, beforeEach } from "vitest";
import { prisma } from "../src/lib/prisma";
import { disconnectRedis } from "../src/lib/redis";

beforeEach(async () => {
  await prisma.$executeRaw`TRUNCATE TABLE document_operations, documents, users CASCADE`;
});

afterAll(async () => {
  await prisma.$disconnect();
  await disconnectRedis();
});
