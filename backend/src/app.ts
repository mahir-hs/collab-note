import fs from "fs";
import path from "path";
import express from "express";
import cors from "cors";
import { corsOrigin } from "./lib/cors";
import { servesIndex } from "./lib/spa";
import authRoutes from "./routes/auth";
import documentRoutes from "./routes/documents";
import healthRoutes from "./routes/health";
import { errorHandler } from "./middleware/errorHandler";
import { notFound } from "./middleware/notFound";

const frontendDist = path.resolve(process.cwd(), "../frontend/dist");

export function createApp(): express.Express {
  const app = express();

  app.use(cors({ origin: corsOrigin }));
  app.use(express.json());

  app.use("/health", healthRoutes);
  app.use("/api/v1/auth", authRoutes);
  app.use("/api/v1/documents", documentRoutes);

  if (fs.existsSync(frontendDist)) {
    app.use(express.static(frontendDist));
    app.get(/.*/, (req, res, next) => {
      if (!servesIndex(req.path)) return next();
      res.sendFile(path.join(frontendDist, "index.html"));
    });
  }

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
