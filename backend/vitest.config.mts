import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          env: {
            NODE_ENV: "test",
            TEST_DATABASE_URL: "postgresql://unused:unused@localhost:5432/unused",
            REDIS_HOST: "localhost",
            REDIS_PORT: "6379",
            JWT_SECRET: "unit-test-secret-0123456789",
            DATABASE_URL: "postgresql://unused:unused@localhost:5432/unused",
          },
        },
      },
      {
        test: {
          name: "integration",
          include: ["tests/**/*.test.ts"],
          globalSetup: ["tests/globalSetup.ts"],
          setupFiles: ["tests/setup.ts"],
          env: { NODE_ENV: "test" },
          fileParallelism: false,
          testTimeout: 15000,
        },
      },
    ],
  },
});
