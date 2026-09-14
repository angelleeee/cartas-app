import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { calcularCostoReal } from "../services/distribution.service";

export const productsRouter = Router();

// GET /products?type=CARTA&status=DISPONIBLE&search=lebron
productsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { type, status, search, player, sport, set, insertName, parallel } =
      req.query as Record<string, string>;
    const products = await prisma.product.findMany({
      where: {
        ...(type ? { type: type as any } : {}),
        ...(status ? { status: status as any } : {}),
        ...(player ? { player: { equals: player, mode: "insensitive" } } : {}),
        ...(sport ? { sport: { equals: sport, mode: "insensitive" } } : {}),
        ...(set ? { set: { equals: set, mode: "insensitive" } } : {}),
        ...(insertName ? { insertName: { equals: insertName, mode: "insensitive" } } : {}),
        ...(parallel ? { parallel: { equals: parallel, mode: "insensitive" } } : {}),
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

/**
 * GET /products/facets -> valores distintos ya cargados para alimentar los
 * selectores editables del formulario de compras (deporte/categoría,
 * colección, insert, paralela, etc.). Permite "elegir de la lista o escribir
 * uno nuevo" sin una lista cerrada. Debe ir ANTES de "/:id".
 */
productsRouter.get(
  "/facets",
  asyncHandler(async (_req, res) => {
    const fields = ["sport", "set", "insertName", "parallel", "brand", "team", "year", "player"] as const;
    const facets: Record<string, string[]> = {};
    for (const field of fields) {
      const rows = (await prisma.product.findMany({
        where: { [field]: { not: null } } as any,
        distinct: [field] as any,
        select: { [field]: true } as any,
        orderBy: { [field]: "asc" } as any,
      })) as unknown as Array<Record<string, string | null>>;
      facets[field] = rows
        .map((r) => r[field])
        .filter((v): v is string => !!v && v.trim() !== "");
    }
    res.json(facets);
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

// DELETE /products/:id -> bloqueado si el producto ya está en una compra o
// una venta (se perdería info financiera). Si no, se borra junto con su
// historial y distribuciones; los gastos asociados quedan desvinculados.
productsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const [enCompras, enVentas] = await Promise.all([
      prisma.purchaseItem.count({ where: { productId: req.params.id } }),
      prisma.saleItem.count({ where: { productId: req.params.id } }),
    ]);
    if (enCompras > 0 || enVentas > 0) {
      throw httpError(
        409,
        "No se puede eliminar: el producto está asociado a una compra o venta. Eliminá esa compra/venta primero."
      );
    }
    await prisma.$transaction(async (tx) => {
      await tx.productHistory.deleteMany({ where: { productId: req.params.id } });
      await tx.shipmentDistribution.deleteMany({ where: { productId: req.params.id } });
      await tx.expense.updateMany({ where: { productId: req.params.id }, data: { productId: null } });
      await tx.product.delete({ where: { id: req.params.id } });
    });
    res.status(204).send();
  })
);
