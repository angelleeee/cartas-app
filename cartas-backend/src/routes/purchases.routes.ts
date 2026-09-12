import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { toUsd } from "../services/currency.service";
import { PurchaseItemStatus } from "@prisma/client";

export const purchasesRouter = Router();

purchasesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { sellerId, orderId } = req.query as Record<string, string>;
    res.json(
      await prisma.purchase.findMany({
        where: { ...(sellerId ? { sellerId } : {}), ...(orderId ? { orderId } : {}) },
        include: { items: { include: { product: true } }, seller: true },
        orderBy: { date: "desc" },
      })
    );
  })
);

/**
 * Flujo "Agregar compra" rápido (punto 24 del brief):
 * body: {
 *   sellerId, orderId?, date, currency, exchangeRate,
 *   items: [{ product: {...datos del producto...}, quantity, unitPriceOriginal }]
 * }
 * Crea el/los producto(s) si no existen (productId ausente), la compra,
 * los items, y deja todo asociado al pedido en un solo request.
 */
purchasesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { sellerId, orderId, date, currency, exchangeRate, items } = req.body as {
      sellerId: string;
      orderId?: string;
      date: string;
      currency: "USD" | "ARS" | "CNY";
      exchangeRate: number;
      items: {
        productId?: string;
        product?: Record<string, any>;
        quantity: number;
        unitPriceOriginal: number;
      }[];
    };

    const result = await prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.create({
        data: { sellerId, orderId, date: new Date(date), currency, exchangeRate },
      });

      for (const item of items) {
        const productId = item.productId
          ? item.productId
          : (await tx.product.create({ data: item.product ?? { type: "GENERAL", name: "Producto sin nombre" } })).id;

        const unitPriceUsd = toUsd(item.unitPriceOriginal, exchangeRate, currency);
        const totalPriceOriginal = item.unitPriceOriginal * item.quantity;

        await tx.purchaseItem.create({
          data: {
            purchaseId: purchase.id,
            productId,
            quantity: item.quantity,
            unitPriceOriginal: item.unitPriceOriginal,
            totalPriceOriginal,
            unitPriceUsd,
            status: PurchaseItemStatus.COMPRADO,
          },
        });

        await tx.productHistory.create({
          data: {
            productId,
            event: "COMPRADO",
            detail: `${item.quantity} x USD ${unitPriceUsd.toFixed(2)} (vendedor ${sellerId})`,
          },
        });
      }

      return tx.purchase.findUniqueOrThrow({
        where: { id: purchase.id },
        include: { items: { include: { product: true } } },
      });
    });

    res.status(201).json(result);
  })
);

purchasesRouter.put(
  "/:id/status",
  asyncHandler(async (req, res) => {
    const { status } = req.body as { status: PurchaseItemStatus };
    const purchase = await tx_updateStatus(req.params.id, status);
    res.json(purchase);
  })
);

async function tx_updateStatus(purchaseId: string, status: PurchaseItemStatus) {
  return prisma.$transaction(async (tx) => {
    await tx.purchase.update({ where: { id: purchaseId }, data: { status } });
    const items = await tx.purchaseItem.findMany({ where: { purchaseId } });
    for (const item of items) {
      await tx.purchaseItem.update({ where: { id: item.id }, data: { status } });
      await tx.productHistory.create({
        data: { productId: item.productId, event: status, detail: null },
      });
    }
    return tx.purchase.findUniqueOrThrow({ where: { id: purchaseId }, include: { items: true } });
  });
}
