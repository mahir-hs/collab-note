import type { Request, Response, NextFunction } from "express";
import { AppError, ValidationError } from "../types/errors";

function isMalformedJson(err: unknown): boolean {
  return typeof err === "object" && err !== null && "type" in err && err.type === "entity.parse.failed";
}

function httpStatusOf(err: unknown): number | null {
  if (typeof err !== "object" || err === null) return null;
  const status = "status" in err ? err.status : "statusCode" in err ? err.statusCode : null;
  return typeof status === "number" && status >= 400 && status < 500 ? status : null;
}

const CLIENT_ERRORS: Record<number, { error: string; code: string }> = {
  413: { error: "Request body too large", code: "PAYLOAD_TOO_LARGE" },
  415: { error: "Unsupported content type", code: "UNSUPPORTED_MEDIA_TYPE" },
};

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const appError = isMalformedJson(err) ? new ValidationError("Malformed JSON body") : err;

  if (appError instanceof AppError) {
    res.status(appError.statusCode).json({ error: appError.message, code: appError.code });
    return;
  }

  const status = httpStatusOf(err);
  if (status !== null) {
    res.status(status).json(CLIENT_ERRORS[status] ?? { error: "Invalid request", code: "VALIDATION_ERROR" });
    return;
  }

  console.error(`[Error] ${req.method} ${req.path}`, err);
  res.status(500).json({ error: "Internal server error", code: "INTERNAL_ERROR" });
}
