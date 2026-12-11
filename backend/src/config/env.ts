import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(0).default(3000),
  DATABASE_URL: z.string().min(1),
  TEST_DATABASE_URL: z.string().optional(),
  REDIS_HOST: z.string().min(1),
  REDIS_PORT: z.coerce.number().int().positive(),
  JWT_SECRET: z.string().min(16),
  CORS_ORIGIN: z.string().optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const keys = [...new Set(parsed.error.issues.map((i) => i.path.join(".")))];
  throw new Error(`Invalid environment variables: ${keys.join(", ")}`);
}

const env = parsed.data;

if (env.NODE_ENV === "test") {
  if (!env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required in test");
  env.DATABASE_URL = env.TEST_DATABASE_URL;
  process.env.DATABASE_URL = env.DATABASE_URL;
}

export const config = {
  NODE_ENV: env.NODE_ENV,
  PORT: env.PORT,
  DATABASE_URL: env.DATABASE_URL,
  REDIS_HOST: env.REDIS_HOST,
  REDIS_PORT: env.REDIS_PORT,
  JWT_SECRET: env.JWT_SECRET,
  CORS_ORIGIN: env.CORS_ORIGIN || undefined,
};
