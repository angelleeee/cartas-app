import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";

export const sellersRouter = Router();

sellersRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    res.json(await prisma.seller.findMany({ orderBy: { name: "asc" } }));
  })
);

// GET /sellers/:id -> perfil con historial de compras, total gastado, precio promedio
sellersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const seller = await prisma.seller.findUniqueOrThrow({
      where: { id: req.params.id },
      include: { purchases: { include: { items: { include: { product: true } } } } },
    });

    const allItems = seller.purchases.flatMap((p) => p.items);
    const totalGastadoUsd = allItems.reduce((acc, i) => acc + i.quantity * Number(i.unitPriceUsd), 0);
    const totalComprado = allItems.reduce((acc, i) => acc + i.quantity, 0);
    const ultimaCompra = seller.purchases.sort((a, b) => b.date.getTime() - a.date.getTime())[0]?.date ?? null;

    res.json({
      ...seller,
      resumen: {
        cantidadCompras: seller.purchases.length,
        totalGastadoUsd: Math.round(totalGastadoUsd * 100) / 100,
        precioPromedioUsd: totalComprado ? Math.round((totalGastadoUsd / totalComprado) * 100) / 100 : 0,
        ultimaCompra,
      },
    });
  })
);

sellersRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    res.status(201).json(await prisma.seller.create({ data: req.body }));
  })
);

sellersRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(await prisma.seller.update({ where: { id: req.params.id }, data: req.body }));
  })
);
