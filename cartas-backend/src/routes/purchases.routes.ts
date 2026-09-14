import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { toUsd, round4 } from "../services/currency.service";
import { PurchaseItemStatus, Prisma } from "@prisma/client";
import { registerCardChecklist } from "../services/checklist.service";
import { removeIfOrphan, syncProductFromPurchase } from "../services/inventory-sync.service";

export const purchasesRouter = Router();

purchasesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { sellerId, orderId } = req.query as Record<string, string>;
    const purchases = await prisma.purchase.findMany({
      where: { ...(sellerId ? { sellerId } : {}), ...(orderId ? { orderId } : {}) },
      include: {
        items: {
          include: {
            product: {
              include: {
                saleItems: { include: { sale: true }, orderBy: { id: "desc" } },
                // Envío repartido sobre esta carta: desde un gasto de Card
                // Hobby (Gastos -> Recalcular) o desde un envío viejo.
                expenseDistributions: { select: { assignedCostUsd: true } },
                distributions: { select: { assignedCostUsd: true } },
              },
            },
          },
        },
        seller: true,
        order: true,
      },
      orderBy: { date: "desc" },
    });

    // Cada ítem viaja con `envioUsd`: lo que le toca de envío, para poder
    // mostrar el costo de la carta ya con el envío incluido.
    res.json(
      purchases.map((p) => ({
        ...p,
        items: p.items.map(({ product, ...item }) => {
          const { expenseDistributions, distributions, ...rest } = product;
          const envioUsd = round4(
            [...expenseDistributions, ...distributions].reduce((acc, d) => acc + Number(d.assignedCostUsd), 0)
          );
          return { ...item, envioUsd, product: rest };
        }),
      }))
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
    const { sellerId, orderId, date, currency, exchangeRate, status: purchaseStatus, items } = req.body as {
      sellerId: string;
      orderId?: string;
      date: string;
      currency: "USD" | "ARS" | "CNY";
      exchangeRate: number;
      status?: PurchaseItemStatus;
      items: {
        productId?: string;
        product?: Prisma.ProductCreateInput;
        quantity: number;
        unitPriceOriginal: number;
        status?: PurchaseItemStatus;
      }[];
    };

    const result = await prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.create({
        data: {
          sellerId,
          orderId,
          date: new Date(date),
          currency,
          exchangeRate,
          status: purchaseStatus ?? PurchaseItemStatus.COMPRADO,
        },
      });

      for (const item of items) {
        const itemStatus = item.status ?? purchaseStatus ?? PurchaseItemStatus.COMPRADO;
        const productId = item.productId
          ? item.productId
          : (
              await tx.product.create({
                data: { ...(item.product ?? { type: "GENERAL", name: "Producto sin nombre" }), quantity: item.quantity },
              })
            ).id;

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
            status: itemStatus,
          },
        });

        await tx.productHistory.create({
          data: {
            productId,
            event: "COMPRADO",
            detail: `${item.quantity} x USD ${unitPriceUsd.toFixed(2)} (vendedor ${sellerId})`,
          },
        });

        // El inventario arranca con el mismo estado que la compra.
        await syncProductFromPurchase(tx, productId);

        // Autocompletar el checklist de referencia con los datos de la carta
        // (colección -> insert/paralela), para alimentar los selectores.
        if (item.product) {
          await registerCardChecklist(tx, {
            sport: (item.product as any).sport,
            set: (item.product as any).set,
            insertName: (item.product as any).insertName,
            parallel: (item.product as any).parallel,
            brand: (item.product as any).brand,
            year: (item.product as any).year,
          });
        }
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

// PUT /purchases/items/:itemId/status -> cambia el estado de UNA carta
// (No enviado / Enviando / Llegado / No llegó / etc.) desde la lista.
purchasesRouter.put(
  "/items/:itemId/status",
  asyncHandler(async (req, res) => {
    const { status } = req.body as { status: PurchaseItemStatus };
    const item = await prisma.$transaction(async (tx) => {
      const updated = await tx.purchaseItem.update({
        where: { id: req.params.itemId },
        data: { status },
      });
      await tx.productHistory.create({
        data: { productId: updated.productId, event: status, detail: "Estado actualizado manualmente" },
      });
      await syncProductFromPurchase(tx, updated.productId);
      return updated;
    });
    res.json(item);
  })
);

// DELETE /purchases/:id -> elimina la compra y sus ítems. Las cartas de esa
// compra también salen del inventario, salvo las que ya tienen una venta o
// están en otra compra: esas se conservan (se perdería info financiera) y
// queda registrado en su historial.
purchasesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.$transaction(async (tx) => {
      const items = await tx.purchaseItem.findMany({ where: { purchaseId: req.params.id } });
      for (const item of items) {
        await tx.productHistory.create({
          data: { productId: item.productId, event: "COMPRA_ANULADA", detail: null },
        });
      }
      await tx.purchaseItem.deleteMany({ where: { purchaseId: req.params.id } });
      await tx.purchase.delete({ where: { id: req.params.id } });

      for (const productId of new Set(items.map((i) => i.productId))) {
        if (!(await removeIfOrphan(tx, productId))) await syncProductFromPurchase(tx, productId);
      }
    });
    res.status(204).send();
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
      await syncProductFromPurchase(tx, item.productId);
    }
    return tx.purchase.findUniqueOrThrow({ where: { id: purchaseId }, include: { items: true } });
  });
}
