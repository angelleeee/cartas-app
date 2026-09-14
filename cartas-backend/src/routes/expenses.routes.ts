import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { toUsd, round4 } from "../services/currency.service";
import { ExpenseCategory } from "@prisma/client";

export const expensesRouter = Router();

// Tipos que admiten "gastos adicionales" (el envío más sus extras).
const CON_GASTOS_ADICIONALES: ExpenseCategory[] = [
  ExpenseCategory.ENVIO_MARITIMO,
  ExpenseCategory.ENVIO_DEPOSITO_COURIER,
];

// Rangos de días que ofrece la modal de "Recalcular".
const RANGOS_DIAS = [3, 7, 15, 30, 60];

expensesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { isPersonal, category, orderId, shipmentId } = req.query as Record<string, string>;
    res.json(
      await prisma.expense.findMany({
        where: {
          ...(isPersonal !== undefined ? { isPersonal: isPersonal === "true" } : {}),
          ...(category ? { category: category as any } : {}),
          ...(orderId ? { orderId } : {}),
          ...(shipmentId ? { shipmentId } : {}),
        },
        include: {
          seller: { select: { id: true, name: true } },
          distributions: { select: { productId: true, assignedCostUsd: true } },
          extras: { select: { id: true, description: true, amount: true }, orderBy: { createdAt: "asc" } },
        },
        orderBy: { date: "desc" },
      })
    );
  })
);

expensesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { amount, extras, currency, exchangeRate, date, sellerId, ...rest } = req.body;
    const category = rest.category as ExpenseCategory;
    const extrasBody = (extras ?? []) as { description?: string; amount: number }[];

    // Los gastos de Card Hobby van siempre asociados a un vendedor; el resto no.
    if (category === ExpenseCategory.CARDHOBBY && !sellerId) {
      throw httpError(400, "Elegí el vendedor de Card Hobby.");
    }
    // Los gastos adicionales solo aplican a los dos tipos de envío. Se ignora
    // cualquier fila vacía o sin monto.
    const adicionales = CON_GASTOS_ADICIONALES.includes(category)
      ? extrasBody
          .map((e) => ({ description: e.description?.trim() || null, amount: Number(e.amount) || 0 }))
          .filter((e) => e.amount > 0)
      : [];

    const totalOriginal = Number(amount) + adicionales.reduce((acc, e) => acc + e.amount, 0);
    const amountUsd = round4(toUsd(totalOriginal, exchangeRate ?? 1, currency));

    const expense = await prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          ...rest,
          sellerId: category === ExpenseCategory.CARDHOBBY ? sellerId : null,
          date: date ? new Date(date) : new Date(),
          amount,
          currency,
          exchangeRate,
          amountUsd,
        },
      });
      if (adicionales.length > 0) {
        await tx.expenseExtra.createMany({
          data: adicionales.map((e) => ({ ...e, expenseId: created.id })),
        });
      }
      return tx.expense.findUniqueOrThrow({ where: { id: created.id }, include: { extras: true } });
    });
    res.status(201).json(expense);
  })
);

// Límites del día (en UTC) para comparar contra fechas de compra, que se
// guardan a medianoche del día elegido.
const inicioDelDia = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const finDelDia = (d: Date) =>
  new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));

/**
 * GET /expenses/:id/distribution-candidates?days=3
 * Cartas compradas al MISMO vendedor del gasto, dentro de los últimos `days`
 * días contados hasta la fecha del gasto. Alimenta la modal de "Recalcular":
 * se eligen las cartas que entraron en ese envío y se reparte el costo.
 */
expensesRouter.get(
  "/:id/distribution-candidates",
  asyncHandler(async (req, res) => {
    const expense = await prisma.expense.findUniqueOrThrow({
      where: { id: req.params.id },
      include: { seller: { select: { id: true, name: true } }, distributions: true },
    });
    if (!expense.sellerId) {
      throw httpError(400, "Este gasto no tiene vendedor asociado, no se puede repartir entre sus cartas.");
    }

    const days = RANGOS_DIAS.includes(Number(req.query.days)) ? Number(req.query.days) : 3;
    const hasta = finDelDia(expense.date);
    const desde = inicioDelDia(new Date(expense.date.getTime() - days * 24 * 60 * 60 * 1000));

    const purchases = await prisma.purchase.findMany({
      where: { sellerId: expense.sellerId, date: { gte: desde, lte: hasta } },
      include: { items: { include: { product: true } } },
      orderBy: { date: "asc" },
    });

    const yaIncluidas = new Set(expense.distributions.map((d) => d.productId));
    const cards = purchases.flatMap((p) =>
      p.items.map((item) => ({
        productId: item.productId,
        name: item.product.name,
        player: item.product.player,
        sport: item.product.sport,
        set: item.product.set,
        insertName: item.product.insertName,
        parallel: item.product.parallel,
        quantity: item.quantity,
        purchaseDate: p.date,
        unitPriceUsd: Number(item.unitPriceUsd),
        // Si nunca se repartió, vienen todas marcadas; si ya se repartió, se
        // respeta el grupo anterior para poder re-armarlo.
        incluida: yaIncluidas.size === 0 || yaIncluidas.has(item.productId),
      }))
    );

    res.json({
      expense: {
        id: expense.id,
        date: expense.date,
        category: expense.category,
        amount: Number(expense.amount),
        currency: expense.currency,
        amountUsd: Number(expense.amountUsd),
        seller: expense.seller,
      },
      rango: { days, desde, hasta, opciones: RANGOS_DIAS },
      cards,
    });
  })
);

/**
 * POST /expenses/:id/distribute  body: { productIds: string[] }
 * Reparte el costo del gasto (en USD) entre las cartas elegidas, por cantidad.
 * Reemplaza el reparto anterior. Con productIds vacío queda sin repartir.
 */
expensesRouter.post(
  "/:id/distribute",
  asyncHandler(async (req, res) => {
    const { productIds } = req.body as { productIds: string[] };
    const expense = await prisma.expense.findUniqueOrThrow({ where: { id: req.params.id } });
    if (expense.category !== ExpenseCategory.CARDHOBBY) {
      throw httpError(400, "Solo los envíos de Card Hobby se reparten entre las cartas.");
    }
    if (!Array.isArray(productIds)) throw httpError(400, "Faltan las cartas a incluir.");

    const ids = [...new Set(productIds)];
    const items = await prisma.purchaseItem.findMany({
      where: { productId: { in: ids } },
      select: { productId: true, quantity: true },
    });
    // Peso = cantidad comprada de cada carta (mismo criterio que POR_CANTIDAD).
    const pesoPorProducto = new Map<string, number>();
    for (const item of items) {
      pesoPorProducto.set(item.productId, (pesoPorProducto.get(item.productId) ?? 0) + item.quantity);
    }
    const faltante = ids.find((id) => !pesoPorProducto.has(id));
    if (faltante) throw httpError(400, "Alguna de las cartas elegidas no tiene una compra asociada.");

    const totalUsd = Number(expense.amountUsd);
    const pesoTotal = [...pesoPorProducto.values()].reduce((a, w) => a + w, 0);

    const rows = await prisma.$transaction(async (tx) => {
      await tx.expenseDistribution.deleteMany({ where: { expenseId: expense.id } });
      if (ids.length === 0 || pesoTotal === 0) return [];
      return Promise.all(
        ids.map((productId) =>
          tx.expenseDistribution.create({
            data: {
              expenseId: expense.id,
              productId,
              assignedCostUsd: round4((pesoPorProducto.get(productId)! / pesoTotal) * totalUsd),
            },
          })
        )
      );
    });

    res.json({
      cartas: rows.length,
      totalUsd,
      porCarta: rows.length > 0 ? round4(totalUsd / pesoTotal) : 0,
    });
  })
);

expensesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.expense.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
