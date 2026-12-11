import { config } from "../config/env";

export const corsOrigin: string[] | boolean = config.CORS_ORIGIN
  ? config.CORS_ORIGIN.split(",").map((o) => o.trim())
  : config.NODE_ENV !== "production";
