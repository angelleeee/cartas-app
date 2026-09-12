import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { calcularCostoReal } from "../services/distribution.service";

export const productsRouter = Router();

// GET /products?type=CARTA&status=DISPONIBLE&search=lebron
productsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { type, status, search } = req.query as Record<string, string>;
    const products = await prisma.product.findMany({
      where: {
        ...(type ? { type: type as any } : {}),
        ...(status ? { status: status as any } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { player: { contains: search, mode: "insensitive" } },
                { set: { contains: search, mode: "insensitive" } },
                { insertName: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(products);
  })
);

productsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findUniqueOrThrow({
      where: { id: req.params.id },
      include: { history: { orderBy: { date: "asc" } }, purchaseItems: true },
    });
    const costo = await calcularCostoReal(product.id);
    res.json({ ...product, costo });
  })
);

productsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const product = await prisma.product.create({ data: req.body });
    await prisma.productHistory.create({
      data: { productId: product.id, event: "CREADO", detail: product.name },
    });
    res.status(201).json(product);
  })
);

productsRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const product = await prisma.product.update({ where: { id: req.params.id }, data: req.body });
    res.json(product);
  })
);

productsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.product.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
