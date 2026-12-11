import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../auth/middleware";
import { prisma } from "../lib/prisma";
import { parseBody } from "../lib/validate";
import { NotFoundError } from "../types/errors";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const titleSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(100, "Title must be at most 100 characters"),
});

const router = Router();

router.use(requireAuth);

router.param("id", (_req, _res, next, id: string) => {
  if (!UUID.test(id)) throw new NotFoundError("Document");
  next();
});

router.get("/", async (_req, res) => {
  const documents = await prisma.document.findMany({
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true, createdAt: true, updatedAt: true },
  });
  res.json(documents);
});

router.post("/", async (req, res) => {
  const { title } = parseBody(titleSchema, req.body);
  const document = await prisma.document.create({ data: { title } });
  res.status(201).json(document);
});

router.get("/:id", async (req, res) => {
  const document = await prisma.document.findUnique({ where: { id: req.params.id } });
  if (!document) throw new NotFoundError("Document");
  res.json(document);
});

router.patch("/:id", async (req, res) => {
  const { title } = parseBody(titleSchema.strict(), req.body);
  const document = await prisma.document
    .update({ where: { id: req.params.id }, data: { title } })
    .catch(rethrowMissing);
  res.json(document);
});

router.delete("/:id", async (req, res) => {
  await prisma.document.delete({ where: { id: req.params.id } }).catch(rethrowMissing);
  res.status(204).send();
});

function rethrowMissing(err: unknown): never {
  if (typeof err === "object" && err !== null && "code" in err && err.code === "P2025") {
    throw new NotFoundError("Document");
  }
  throw err;
}

export default router;
