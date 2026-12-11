import { Router } from "express";
import { z } from "zod";
import { signToken } from "../auth/token";
import { requireAuth } from "../auth/middleware";
import { colorFor } from "../lib/colors";
import { prisma } from "../lib/prisma";
import { parseBody } from "../lib/validate";
import type { User } from "../types/user";

const loginSchema = z.object({
  username: z
    .string()
    .regex(/^[A-Za-z0-9_-]{2,24}$/, "Username must be 2-24 characters: letters, digits, _ or -"),
});

const router = Router();

router.post("/login", async (req, res) => {
  const { username } = parseBody(loginSchema, req.body);
  const user: User = await prisma.user.upsert({
    where: { username },
    update: {},
    create: { username, color: colorFor(username) },
    select: { id: true, username: true, color: true },
  });
  res.json({ token: signToken(user), user });
});

router.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;
