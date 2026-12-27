import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: path("../site"),
  base: "/collab-note/",
  resolve: { alias: { "@ot": path("../backend/src/ot/index.ts") } },
  server: { fs: { allow: [path("..")] } },
  build: { outDir: path("../site/dist"), emptyOutDir: true },
});
