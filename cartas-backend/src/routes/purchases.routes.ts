import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { toUsd, round4 } from "../services/currency.service";
import { PurchaseItemStatus, Prisma } from "@prisma/client";
import { registerCardChecklist } from "../services/checklist.service";
import { removeIfOrphan, syncProductFromPurchase } from "../services/inventory-sync.service";
import { actualizarEnviosDeCompra, repartirGasto, repartirLote, seleccionDeGasto } from "../services/lots.service";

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
        // Envío de Card Hobby que cubre al lote sin detalle entero.
        lotShipping: { select: { expense: { select: { date: true, amount: true, currency: true } } } },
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

interface CardInput {
  player: string;
  set: string;
  insertName?: string;
  parallel?: string;
  sport: string;
}

const cardProductData = (c: CardInput) => ({
  name: c.player.trim(),
  player: c.player.trim(),
  sport: c.sport?.trim() || null,
  set: c.set?.trim() || null,
  // Sin insert = carta base.
  insertName: c.insertName?.trim() || "Base",
  parallel: c.parallel?.trim() || null,
});

function validarCarta(c: Partial<CardInput>, pre = "") {
  if (!c.player?.trim()) throw httpError(400, `${pre}cargá el nombre del jugador.`);
  if (!c.set?.trim()) throw httpError(400, `${pre}cargá la colección.`);
  if (!c.sport?.trim()) throw httpError(400, `${pre}elegí la categoría.`);
}

// Cantidad de cartas compradas en el lote: obligatoria, el precio se divide por ella.
function cantidadLote(v: unknown) {
  const n = Math.floor(Number(v));
  if (!(n >= 1)) throw httpError(400, "Cargá la cantidad de cartas del lote.");
  return n;
}

/**
 * POST /purchases/lots -> lote sin detalle: se sabe cuánto se pagó pero
 * todavía no qué cartas trae. El envío del vendedor no va acá: se carga en
 * Gastos (Card Hobby) y se reparte con Recalcular junto a sus demás cartas.
 * body: { sellerId, date, currency, exchangeRate, status?, name?, totalPrice, quantity }
 */
purchasesRouter.post(
  "/lots",
  asyncHandler(async (req, res) => {
    const { sellerId, date, currency, exchangeRate, status, name, totalPrice, quantity } = req.body;
    if (!sellerId) throw httpError(400, "Elegí un vendedor.");
    if (!(Number(totalPrice) > 0)) throw httpError(400, "Cargá el precio del lote.");
    const lotQuantity = cantidadLote(quantity);

    const lote = await prisma.purchase.create({
        data: {
          sellerId,
          date: new Date(date),
          currency,
          exchangeRate,
          status: status ?? PurchaseItemStatus.COMPRADO,
          isLot: true,
          lotName: name?.trim() || null,
          lotTotalOriginal: Number(totalPrice),
        lotQuantity,
      },
    });
    res.status(201).json(lote);
  })
);

/**
 * PUT /purchases/lots/:id -> corrige los datos del lote (precio, cantidad,
 * nombre, vendedor, fecha, tasa) y vuelve a repartir el precio y el envío que
 * lo cubre (si cambia la cantidad, cambia el divisor).
 */
purchasesRouter.put(
  "/lots/:id",
  asyncHandler(async (req, res) => {
    const { sellerId, date, currency, exchangeRate, name, totalPrice, quantity, missingQty } = req.body;
    if (!(Number(totalPrice) > 0)) throw httpError(400, "Cargá el precio del lote.");
    const lotQuantity = cantidadLote(quantity);
    const noLlegaron = missingQty === undefined ? undefined : Math.floor(Number(missingQty));
    if (noLlegaron !== undefined && !(noLlegaron >= 0)) throw httpError(400, "Las cartas que no llegaron no son válidas.");

    const lote = await prisma.$transaction(async (tx) => {
      const actual = await tx.purchase.findUniqueOrThrow({ where: { id: req.params.id } });
      if (!actual.isLot) throw httpError(400, "Esta compra no es un lote.");
      const cargadas = await tx.purchaseItem.count({ where: { purchaseId: actual.id } });
      const faltantes = noLlegaron ?? actual.lotMissingQty;
      if (lotQuantity < cargadas + faltantes) {
        throw httpError(
          400,
          `El lote tiene ${cargadas} cartas cargadas y ${faltantes} que no llegaron: la cantidad no puede ser menor a ${cargadas + faltantes}.`
        );
      }
      const purchase = await tx.purchase.update({
        where: { id: actual.id },
        data: {
          ...(sellerId ? { sellerId } : {}),
          ...(date ? { date: new Date(date) } : {}),
          ...(currency ? { currency } : {}),
          ...(exchangeRate ? { exchangeRate } : {}),
          lotName: name?.trim() || null,
          lotTotalOriginal: Number(totalPrice),
          lotQuantity,
          ...(noLlegaron !== undefined ? { lotMissingQty: noLlegaron } : {}),
        },
      });
      await repartirLote(tx, purchase.id);
      await actualizarEnviosDeCompra(tx, purchase.id);
      return purchase;
    });
    res.json(lote);
  })
);

/**
 * POST /purchases/lots/:id/cards  body: { cards: CardInput[], noLlegaron?: number }
 * Agrega las cartas que llegaron en el lote, les asigna su parte del precio
 * y, si el lote ya está en un envío, también su parte del envío.
 * `noLlegaron` suma cartas que no llegaron: ocupan su lugar en el lote (el
 * precio se sigue dividiendo por la cantidad comprada) pero no van al
 * inventario. Cargadas + no llegaron no puede pasar la cantidad comprada.
 */
purchasesRouter.post(
  "/lots/:id/cards",
  asyncHandler(async (req, res) => {
    const { cards = [], noLlegaron: noLlegaronRaw } = req.body as { cards?: CardInput[]; noLlegaron?: number };
    const noLlegaron = Math.max(Math.floor(Number(noLlegaronRaw) || 0), 0);
    if (!Array.isArray(cards)) throw httpError(400, "Faltan las cartas.");
    if (cards.length === 0 && noLlegaron === 0) throw httpError(400, "Cargá al menos una carta.");
    cards.forEach((c, i) => validarCarta(c, cards.length > 1 ? `Carta ${i + 1}: ` : ""));

    const lote = await prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.findUniqueOrThrow({ where: { id: req.params.id } });
      if (!purchase.isLot) throw httpError(400, "Esta compra no es un lote.");
      const cargadas = await tx.purchaseItem.count({ where: { purchaseId: purchase.id } });
      const ocupadas = cargadas + purchase.lotMissingQty;
      if (purchase.lotQuantity != null && ocupadas + cards.length + noLlegaron > purchase.lotQuantity) {
        const lugar = purchase.lotQuantity - ocupadas;
        throw httpError(
          400,
          `El lote es de ${purchase.lotQuantity} cartas y ya tiene ${cargadas} cargadas` +
            (purchase.lotMissingQty > 0 ? ` y ${purchase.lotMissingQty} que no llegaron` : "") +
            `: ${lugar === 1 ? "queda 1 lugar." : lugar > 0 ? `quedan ${lugar} lugares.` : "no quedan lugares."}`
        );
      }
      if (noLlegaron > 0) {
        await tx.purchase.update({
          where: { id: purchase.id },
          data: { lotMissingQty: { increment: noLlegaron } },
        });
      }

      for (const c of cards) {
        const product = await tx.product.create({ data: { type: "CARTA", quantity: 1, ...cardProductData(c) } });
        await tx.purchaseItem.create({
          data: {
            purchaseId: purchase.id,
            productId: product.id,
            quantity: 1,
            unitPriceOriginal: 0,
            totalPriceOriginal: 0,
            unitPriceUsd: 0,
            status: purchase.status,
          },
        });
        await tx.productHistory.create({
          data: {
            productId: product.id,
            event: "COMPRADO",
            detail: `Lote${purchase.lotName ? ` «${purchase.lotName}»` : ""} (vendedor ${purchase.sellerId})`,
          },
        });
        await syncProductFromPurchase(tx, product.id);
        await registerCardChecklist(tx, c);
      }

      await repartirLote(tx, purchase.id);
      await actualizarEnviosDeCompra(tx, purchase.id);
      return tx.purchase.findUniqueOrThrow({ where: { id: purchase.id }, include: { items: true } });
    });
    res.status(201).json(lote);
  })
);

/**
 * PUT /purchases/items/:itemId -> edita una carta (o accesorio) desde Compras.
 * body carta: { player, set, insertName, parallel, sport, unitPriceOriginal? }
 * body accesorio: { name, description, unitPriceOriginal? }
 * En los lotes el precio no se edita por carta: sale del reparto del lote.
 */
purchasesRouter.put(
  "/items/:itemId",
  asyncHandler(async (req, res) => {
    const body = req.body as Partial<CardInput> & { name?: string; description?: string; unitPriceOriginal?: number };

    const item = await prisma.$transaction(async (tx) => {
      const actual = await tx.purchaseItem.findUniqueOrThrow({
        where: { id: req.params.itemId },
        include: { product: true, purchase: true },
      });

      if (actual.product.type === "CARTA") {
        validarCarta(body);
        const card = body as CardInput;
        await tx.product.update({ where: { id: actual.productId }, data: cardProductData(card) });
        await registerCardChecklist(tx, card);
      } else {
        if (!body.name?.trim()) throw httpError(400, "Cargá el nombre del producto.");
        await tx.product.update({
          where: { id: actual.productId },
          data: { name: body.name.trim(), description: body.description?.trim() || null },
        });
      }

      if (body.unitPriceOriginal !== undefined && !actual.purchase.isLot) {
        const precio = Number(body.unitPriceOriginal);
        if (!(precio >= 0)) throw httpError(400, "El precio no es válido.");
        await tx.purchaseItem.update({
          where: { id: actual.id },
          data: {
            unitPriceOriginal: precio,
            totalPriceOriginal: round4(precio * actual.quantity),
            unitPriceUsd: toUsd(precio, Number(actual.purchase.exchangeRate), actual.purchase.currency),
          },
        });
      }

      await tx.productHistory.create({
        data: { productId: actual.productId, event: "EDITADO", detail: "Datos editados desde Compras" },
      });
      return tx.purchaseItem.findUniqueOrThrow({ where: { id: actual.id }, include: { product: true } });
    });
    res.json(item);
  })
);

/**
 * DELETE /purchases/items/:itemId -> quita una carta de su compra (y del
 * inventario). Si era de un lote, se vuelve a repartir entre las que quedan;
 * su parte del envío se reparte entre las demás cartas de ese envío.
 * No se puede si la carta ya tiene una venta.
 */
purchasesRouter.delete(
  "/items/:itemId",
  asyncHandler(async (req, res) => {
    await prisma.$transaction(async (tx) => {
      const item = await tx.purchaseItem.findUniqueOrThrow({
        where: { id: req.params.itemId },
        include: { purchase: { select: { isLot: true } } },
      });
      if ((await tx.saleItem.count({ where: { productId: item.productId } })) > 0) {
        throw httpError(409, "No se puede quitar: la carta ya tiene una venta. Cancelá la venta primero.");
      }
      await tx.purchaseItem.delete({ where: { id: item.id } });
      await tx.productHistory.create({
        data: { productId: item.productId, event: "COMPRA_ANULADA", detail: "Quitada de la compra" },
      });

      await actualizarEnviosDeCompra(tx, item.purchaseId, { quitar: item.productId });
      if (item.purchase.isLot) {
        await repartirLote(tx, item.purchaseId);
      } else if ((await tx.purchaseItem.count({ where: { purchaseId: item.purchaseId } })) === 0) {
        // Una compra común sin cartas no tiene sentido; un lote sí (se vuelven a cargar).
        await tx.purchase.delete({ where: { id: item.purchaseId } });
      }

      if (!(await removeIfOrphan(tx, item.productId))) await syncProductFromPurchase(tx, item.productId);
    });
    res.status(204).send();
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
// queda registrado en su historial. Los envíos que la cubrían se vuelven a
// repartir entre las cartas que les quedan.
purchasesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.$transaction(async (tx) => {
      const items = await tx.purchaseItem.findMany({ where: { purchaseId: req.params.id } });
      const [lote, dists] = await Promise.all([
        tx.expenseLot.findUnique({ where: { purchaseId: req.params.id } }),
        tx.expenseDistribution.findMany({
          where: { productId: { in: items.map((i) => i.productId) }, expense: { category: "CARDHOBBY" } },
          select: { expenseId: true },
          distinct: ["expenseId"],
        }),
      ]);
      const gastos = new Set([...dists.map((d) => d.expenseId), ...(lote ? [lote.expenseId] : [])]);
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
      for (const expenseId of gastos) {
        await repartirGasto(tx, expenseId, await seleccionDeGasto(tx, expenseId));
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
