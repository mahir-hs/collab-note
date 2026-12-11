import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { config } from "../config/env";
import { UnauthorizedError } from "../types/errors";
import { signToken, verifyToken } from "./token";

const user = { id: "4f0c8f64-1f57-4a43-9a43-1c5b0b0f7a11", username: "alice", color: "#e6194b" };

describe("token", () => {
  it("round-trips a user", () => {
    expect(verifyToken(signToken(user))).toEqual(user);
  });

  it("expires in 7 days", () => {
    const { exp, iat } = jwt.decode(signToken(user)) as { exp: number; iat: number };
    expect(exp - iat).toBe(7 * 24 * 60 * 60);
  });

  it("rejects a tampered token", () => {
    const token = signToken(user);
    expect(() => verifyToken(token.slice(0, -2) + "xx")).toThrow(UnauthorizedError);
  });

  it("rejects garbage", () => {
    expect(() => verifyToken("not-a-token")).toThrow(UnauthorizedError);
  });

  it("rejects a token signed with another secret", () => {
    const forged = jwt.sign({ username: "alice", color: "#000" }, "another-secret-0123456789", { subject: user.id });
    expect(() => verifyToken(forged)).toThrow(UnauthorizedError);
  });

  it("rejects an expired token", () => {
    const expired = jwt.sign({ username: "alice", color: "#000" }, config.JWT_SECRET, {
      subject: user.id,
      expiresIn: -10,
    });
    expect(() => verifyToken(expired)).toThrow(UnauthorizedError);
  });
});
