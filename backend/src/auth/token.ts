import jwt from "jsonwebtoken";
import { z } from "zod";
import { config } from "../config/env";
import { UnauthorizedError } from "../types/errors";
import type { User } from "../types/user";

const payloadSchema = z.object({
  sub: z.string(),
  username: z.string(),
  color: z.string(),
});

export function signToken(user: User): string {
  return jwt.sign({ username: user.username, color: user.color }, config.JWT_SECRET, {
    algorithm: "HS256",
    subject: user.id,
    expiresIn: "7d",
  });
}

export function verifyToken(token: string): User {
  try {
    const payload = payloadSchema.parse(
      jwt.verify(token, config.JWT_SECRET, { algorithms: ["HS256"] }),
    );
    return { id: payload.sub, username: payload.username, color: payload.color };
  } catch {
    throw new UnauthorizedError("Invalid or expired token");
  }
}
