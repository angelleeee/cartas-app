import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";

export const customersRouter = Router();

customersRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    res.json(await prisma.customer.findMany({ orderBy: { name: "asc" } }));
  })
);

customersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(
      await prisma.customer.findUniqueOrThrow({
        where: { id: req.params.id },
        include: { sales: { include: { items: { include: { product: true } } } } },
      })
    );
  })
);

customersRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    res.status(201).json(await prisma.customer.create({ data: req.body }));
  })
);
