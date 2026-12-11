import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const ot = fileURLToPath(new URL("../backend/src/ot/index.ts", import.meta.url));
const backend = "http://localhost:3000";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@ot": ot } },
  server: {
    fs: { allow: [".."] },
    proxy: {
      "/api": backend,
      "/health": backend,
      "/socket.io": { target: backend, ws: true },
    },
  },
  build: { outDir: "dist" },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
