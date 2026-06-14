import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { NotFoundError, ValidationError } from "../types/errors";

const router = Router();

router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const documents = await prisma.document.findMany({
      orderBy: { updatedAt: "desc" },
      select: { id: true, title: true, updatedAt: true, createdAt: true },
    });
    res.json(documents);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const document = await prisma.document.findUnique({
      where: { id: req.params.id },
    });
    if (!document) throw new NotFoundError("Document");
    res.json(document);
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { title } = req.body;
    if (!title || typeof title !== "string" || title.trim() === "") {
      throw new ValidationError("Title is required");
    }
    const document = await prisma.document.create({
      data: { title: title.trim() },
    });
    res.status(201).json(document);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { title, content } = req.body;
    const existing = await prisma.document.findUnique({
      where: { id: req.params.id },
    });
    if (!existing) throw new NotFoundError("Document");
    const document = await prisma.document.update({
      where: { id: req.params.id },
      data: {
        ...(title !== undefined && { title }),
        ...(content !== undefined && { content }),
      },
    });
    res.json(document);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const existing = await prisma.document.findUnique({
      where: { id: req.params.id },
    });
    if (!existing) throw new NotFoundError("Document");
    await prisma.document.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export default router;
