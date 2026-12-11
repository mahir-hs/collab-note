import { PrismaClient } from "../../generated/prisma/client";
import { config } from "../config/env";

export const prisma = new PrismaClient({
  datasourceUrl: config.DATABASE_URL,
  log: config.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
});
