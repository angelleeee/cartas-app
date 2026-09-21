import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { toUsd, round4 } from "../services/currency.service";
import { ExpenseCategory, Prisma } from "@prisma/client";
import { divisorLote, repartirGasto, seleccionDeGasto } from "../services/lots.service";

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
          lots: {
            select: {
              purchase: { select: { lotName: true, lotQuantity: true, _count: { select: { items: true } } } },
            },
          },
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
 * Cartas y lotes comprados al MISMO vendedor del gasto, desde la fecha del
 * gasto hasta `days` días después. Alimenta la modal de "Recalcular": se
 * eligen las cartas que entraron en ese envío y se reparte el costo.
 * Lo que ya está en el reparto aparece siempre, aunque quede fuera del rango,
 * para no perderlo al volver a guardar.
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
    const desde = inicioDelDia(expense.date);
    const hasta = finDelDia(new Date(expense.date.getTime() + days * 24 * 60 * 60 * 1000));

    const purchases = await prisma.purchase.findMany({
      where: {
        sellerId: expense.sellerId,
        OR: [
          { date: { gte: desde, lte: hasta } },
          // Ya incluidas en este envío (cartas sueltas o lotes enteros).
          { items: { some: { productId: { in: expense.distributions.map((d) => d.productId) } } } },
          { lotShipping: { expenseId: expense.id } },
        ],
      },
      include: {
        // Envío de OTRO gasto que ya cubre al lote: no se puede volver a incluir.
        lotShipping: { select: { expense: { select: { id: true, date: true, amount: true, currency: true } } } },
        items: {
          include: {
            product: {
              include: {
                // Envío de OTRO gasto ya repartido sobre la carta: no se puede
                // volver a incluir (se sumaría el envío dos veces).
                expenseDistributions: {
                  where: { expenseId: { not: expense.id }, expense: { category: ExpenseCategory.CARDHOBBY } },
                  select: { expense: { select: { id: true, date: true, amount: true, currency: true } } },
                },
              },
            },
          },
        },
      },
      orderBy: { date: "asc" },
    });

    const [lotesDelGasto, cartasDelGasto] = [
      new Set((await prisma.expenseLot.findMany({ where: { expenseId: expense.id } })).map((l) => l.purchaseId)),
      new Set(expense.distributions.map((d) => d.productId)),
    ];
    // Si nunca se repartió, vienen todas marcadas (menos las que ya tienen
    // otro envío); si ya se repartió, se respeta el grupo anterior.
    const sinReparto = lotesDelGasto.size === 0 && cartasDelGasto.size === 0;
    const envio = (e: { id: string; date: Date; amount: Prisma.Decimal; currency: string } | undefined) =>
      e && e.id !== expense.id ? { id: e.id, date: e.date, amount: Number(e.amount), currency: e.currency } : null;

    // Cartas sueltas (las de un lote se eligen con el lote entero).
    const cards = purchases
      .filter((p) => !p.isLot)
      .flatMap((p) =>
        p.items.map((item) => {
          const otroEnvio = envio(item.product.expenseDistributions[0]?.expense);
          return {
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
            otroEnvio,
            incluida: !otroEnvio && (sinReparto || cartasDelGasto.has(item.productId)),
          };
        })
      );

    // Lotes sin detalle: cuentan enteros por su cantidad comprada, tengan o no
    // cartas cargadas.
    const lotes = purchases
      .filter((p) => p.isLot)
      .map((p) => {
        const otroEnvio = envio(p.lotShipping?.expense);
        const cargadas = p.items.reduce((a, i) => a + i.quantity, 0);
        return {
          purchaseId: p.id,
          name: p.lotName || "Lote sin nombre",
          purchaseDate: p.date,
          cantidad: divisorLote(cargadas, p.lotQuantity),
          cargadas,
          noLlegaron: p.lotMissingQty,
          otroEnvio,
          incluido: !otroEnvio && (sinReparto || lotesDelGasto.has(p.id)),
        };
      });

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
      lotes,
    });
  })
);

/**
 * POST /expenses/:id/distribute  body: { productIds: string[], lotIds: string[] }
 * Reparte el envío entre las cartas sueltas y los lotes elegidos: envío /
 * cantidad total de cartas (un lote cuenta por su cantidad comprada). Reemplaza
 * el reparto anterior. Sin nada elegido queda sin repartir.
 */
expensesRouter.post(
  "/:id/distribute",
  asyncHandler(async (req, res) => {
    const { productIds, lotIds } = req.body as { productIds: string[]; lotIds?: string[] };
    const expense = await prisma.expense.findUniqueOrThrow({ where: { id: req.params.id } });
    if (expense.category !== ExpenseCategory.CARDHOBBY) {
      throw httpError(400, "Solo los envíos de Card Hobby se reparten entre las cartas.");
    }
    if (!Array.isArray(productIds)) throw httpError(400, "Faltan las cartas a incluir.");

    const r = await prisma.$transaction((tx) => repartirGasto(tx, expense.id, { productIds, lotIds: lotIds ?? [] }));
    res.json(r);
  })
);

/**
 * PUT /expenses/:id
 * Corregir un gasto ya cargado: monto, descripcion, fecha y los gastos
 * adicionales. La moneda y la tasa no se tocan (para eso conviene rehacerlo).
 *
 * Si es un envio de Card Hobby que ya estaba repartido, se rehace el reparto
 * con la MISMA seleccion de cartas y lotes: el monto por carta sale de
 * `amountUsd`, asi que sin esto quedarian con el envio viejo.
 */
expensesRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const { amount, extras, description, date } = req.body as {
      amount: number;
      extras?: { description?: string; amount: number }[];
      description?: string | null;
      date?: string;
    };

    const actual = await prisma.expense.findUniqueOrThrow({ where: { id: req.params.id } });

    const monto = Number(amount);
    if (!Number.isFinite(monto) || monto <= 0) throw httpError(400, "El monto tiene que ser mayor a 0.");

    const adicionales = CON_GASTOS_ADICIONALES.includes(actual.category)
      ? (extras ?? [])
          .map((e) => ({ description: e.description?.trim() || null, amount: Number(e.amount) || 0 }))
          .filter((e) => e.amount > 0)
      : [];

    const totalOriginal = monto + adicionales.reduce((acc, e) => acc + e.amount, 0);
    const amountUsd = round4(toUsd(totalOriginal, Number(actual.exchangeRate) || 1, actual.currency));

    const expense = await prisma.$transaction(async (tx) => {
      await tx.expense.update({
        where: { id: actual.id },
        data: {
          amount: monto,
          amountUsd,
          description: description === undefined ? undefined : description || null,
          ...(date ? { date: new Date(date) } : {}),
        },
      });

      // Los adicionales se reemplazan enteros: son pocos y no tienen historia.
      await tx.expenseExtra.deleteMany({ where: { expenseId: actual.id } });
      if (adicionales.length > 0) {
        await tx.expenseExtra.createMany({
          data: adicionales.map((e) => ({ ...e, expenseId: actual.id })),
        });
      }

      if (actual.category === ExpenseCategory.CARDHOBBY) {
        const sel = await seleccionDeGasto(tx, actual.id);
        if (sel.productIds.length > 0 || sel.lotIds.length > 0) {
          await repartirGasto(tx, actual.id, sel);
        }
      }

      return tx.expense.findUniqueOrThrow({ where: { id: actual.id }, include: { extras: true } });
    });

    res.json(expense);
  })
);

expensesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.expense.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
