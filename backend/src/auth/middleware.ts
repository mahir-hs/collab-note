import type { Request, Response, NextFunction } from "express";
import { UnauthorizedError } from "../types/errors";
import type { User } from "../types/user";
import { verifyToken } from "./token";

declare module "express-serve-static-core" {
  interface Request {
    user?: User;
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    throw new UnauthorizedError("Missing bearer token");
  }
  req.user = verifyToken(header.slice("Bearer ".length));
  next();
}
