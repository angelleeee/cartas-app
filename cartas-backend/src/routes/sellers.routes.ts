import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { normalizarCardhobbyId } from "../lib/cardhobby";

export const sellersRouter = Router();

/**
 * Un vendedor se considera duplicado si tiene el MISMO nombre que otro ya
 * cargado (comparación sin distinguir mayúsculas ni espacios al borde).
 * `ignoreId` permite editar un vendedor sin que choque consigo mismo.
 */
async function findDuplicateSeller(name?: string | null, ignoreId?: string) {
  if (!name?.trim()) return null;
  return prisma.seller.findFirst({
    where: {
      name: { equals: name.trim(), mode: "insensitive" },
      ...(ignoreId ? { id: { not: ignoreId } } : {}),
    },
  });
}

/** Solo se toca el ID si vino en el pedido (al editar otra cosa no se borra). */
function conCardhobbyId(body: Record<string, unknown>) {
  if (!("cardhobbyId" in body)) return body;
  return { ...body, cardhobbyId: normalizarCardhobbyId(body.cardhobbyId) };
}

sellersRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    // `compras`: cuántas veces se le compró (los selectores ordenan por eso).
    const vendedores = await prisma.seller.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { purchases: true } } },
    });
    res.json(vendedores.map(({ _count, ...v }) => ({ ...v, compras: _count.purchases })));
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
    const { name } = req.body as { name?: string };
    const duplicado = await findDuplicateSeller(name);
    if (duplicado) {
      throw httpError(409, `Ya existe un vendedor con el nombre "${duplicado.name}".`);
    }
    res.status(201).json(await prisma.seller.create({ data: conCardhobbyId(req.body) as any }));
  })
);

sellersRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const { name } = req.body as { name?: string };
    const duplicado = await findDuplicateSeller(name, req.params.id);
    if (duplicado) {
      throw httpError(409, `Ya existe otro vendedor con el nombre "${duplicado.name}".`);
    }
    res.json(await prisma.seller.update({ where: { id: req.params.id }, data: conCardhobbyId(req.body) }));
  })
);

// DELETE /sellers/:id -> elimina un vendedor.
// No se permite borrar si el vendedor ya tiene compras cargadas (se perdería
// el historial). En ese caso se devuelve un error claro.
sellersRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const comprasAsociadas = await prisma.purchase.count({ where: { sellerId: req.params.id } });
    if (comprasAsociadas > 0) {
      throw httpError(
        409,
        `No se puede eliminar: el vendedor tiene ${comprasAsociadas} compra(s) asociada(s). Eliminá o reasigná esas compras primero.`
      );
    }
    await prisma.seller.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
