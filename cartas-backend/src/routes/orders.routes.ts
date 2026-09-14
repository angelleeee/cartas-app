import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";

export const ordersRouter = Router();

// GET /orders?status=&shipmentId=
ordersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { status, shipmentId } = req.query as Record<string, string>;
    const orders = await prisma.order.findMany({
      where: { ...(status ? { status } : {}), ...(shipmentId ? { shipmentId } : {}) },
      include: { purchases: { include: { items: true } } },
      orderBy: { date: "desc" },
    });

    // Totales calculados al vuelo (punto 6: total del pedido, cantidad de productos, vendedores)
    const withTotals = orders.map((o) => {
      const items = o.purchases.flatMap((p) => p.items);
      return {
        ...o,
        totalUsd: items.reduce((acc, i) => acc + i.quantity * Number(i.unitPriceUsd), 0),
        cantidadProductos: items.reduce((acc, i) => acc + i.quantity, 0),
        vendedores: [...new Set(o.purchases.map((p) => p.sellerId))],
      };
    });

    res.json(withTotals);
  })
);

ordersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(
      await prisma.order.findUniqueOrThrow({
        where: { id: req.params.id },
        include: {
          purchases: { include: { items: { include: { product: true } }, seller: true } },
          shipment: true,
        },
      })
    );
  })
);

ordersRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    res.status(201).json(await prisma.order.create({ data: req.body }));
  })
);

ordersRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(await prisma.order.update({ where: { id: req.params.id }, data: req.body }));
  })
);

// DELETE /orders/:id -> bloqueado si el pedido tiene compras asociadas.
ordersRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const compras = await prisma.purchase.count({ where: { orderId: req.params.id } });
    if (compras > 0) {
      throw httpError(
        409,
        `No se puede eliminar: el pedido tiene ${compras} compra(s) asociada(s). Quitá o reasigná esas compras primero.`
      );
    }
    await prisma.order.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
