import "dotenv/config";

interface AppConfig {
  NODE_ENV: "development" | "production" | "test";
  PORT: number;
  DATABASE_URL: string;
  REDIS_HOST: string;
  REDIS_PORT: number;
}

function validateEnv(): AppConfig {
  const required = ["DATABASE_URL", "REDIS_HOST", "REDIS_PORT"];

  const missing = required.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(", ")}`);
  }

  return {
    NODE_ENV: (process.env.NODE_ENV as AppConfig["NODE_ENV"]) || "development",
    PORT: parseInt(process.env.PORT || "3000", 10),
    DATABASE_URL: process.env.DATABASE_URL!,
    REDIS_HOST: process.env.REDIS_HOST!,
    REDIS_PORT: parseInt(process.env.REDIS_PORT!, 10),
  };
}

export const config = validateEnv();
