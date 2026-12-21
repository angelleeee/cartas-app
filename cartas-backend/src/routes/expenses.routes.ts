import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { ajustarPagina, leerPagina, paginado, pidePagina } from "../lib/paginacion";
import { toUsd, round4 } from "../services/currency.service";
import { Currency, ExpenseCategory, Prisma } from "../generated/prisma/client";
import { GASTOS_REPARTIBLES, divisorLote, repartirGasto, seleccionDeGasto } from "../services/lots.service";
import { ESTADOS_LLEGADA, TX_MARCAR, esEstadoDeLlegada, marcarCompra, marcarItems } from "../services/status.service";
import { ES_MARITIMO, repartirEnvioMaritimo } from "../services/maritimo.service";

export const expensesRouter = Router();

// Tipos que admiten "gastos adicionales" (el envío más sus extras).
const CON_GASTOS_ADICIONALES: ExpenseCategory[] = [
  ExpenseCategory.ENVIO_MARITIMO,
  ExpenseCategory.ENVIO_CHINA_ARGENTINA,
  ExpenseCategory.ENVIO_DEPOSITO_COURIER,
];

// Tipos de gasto que se anotan dentro de un envío marítimo: los tramos del
// viaje y lo que se paga para armarlo (embalaje, aduana u otros).
export const GASTOS_DE_ENVIO_MARITIMO: ExpenseCategory[] = [
  ExpenseCategory.ENVIO_MARITIMO,
  ExpenseCategory.ENVIO_CHINA_ARGENTINA,
  ExpenseCategory.ENVIO_DEPOSITO_COURIER,
  ExpenseCategory.EMBALAJE,
  ExpenseCategory.ADUANA,
  ExpenseCategory.OTROS,
];

type ExtraBody = { description?: string; amount: number; currency?: Currency; exchangeRate?: number };

/**
 * Los gastos adicionales que valen, cada uno con su moneda (si no trae, la del
 * envío) y su total en dólares. Se ignora cualquier fila vacía o sin monto.
 */
function leerAdicionales(extras: ExtraBody[] | undefined, padre: { currency: Currency; exchangeRate: number }) {
  const adicionales = (extras ?? [])
    .map((e) => {
      const currency = e.currency ?? padre.currency;
      if (!["USD", "ARS", "CNY"].includes(currency)) throw httpError(400, "Moneda no válida en un gasto adicional.");
      const exchangeRate = currency === "USD" ? 1 : currency === padre.currency && !e.exchangeRate ? padre.exchangeRate : Number(e.exchangeRate);
      return { description: e.description?.trim() || null, amount: Number(e.amount) || 0, currency, exchangeRate };
    })
    .filter((e) => e.amount > 0);
  for (const e of adicionales) {
    if (!(e.exchangeRate > 0)) throw httpError(400, `Falta la cotización de ${e.currency} en un gasto adicional.`);
  }
  const usd = adicionales.reduce((acc, e) => acc + toUsd(e.amount, e.exchangeRate, e.currency), 0);
  return { adicionales, usd };
}

async function validarEnvioMaritimo(shipmentId: string, category: ExpenseCategory) {
  const envio = await prisma.shipment.findFirst({ where: { id: shipmentId, ...ES_MARITIMO }, select: { id: true } });
  if (!envio) throw httpError(400, "El envío marítimo no existe.");
  if (!GASTOS_DE_ENVIO_MARITIMO.includes(category)) {
    throw httpError(400, "Ese tipo de gasto no se puede anotar en un envío marítimo.");
  }
}

// Rangos de días que ofrece la modal de "Recalcular".
const RANGOS_DIAS = [3, 7, 15, 30, 60];

expensesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { isPersonal, category, excludeCategory, orderId, shipmentId, focus } = req.query as Record<string, string>;
    const where: Prisma.ExpenseWhereInput = {
      ...(isPersonal !== undefined ? { isPersonal: isPersonal === "true" } : {}),
      ...(category ? { category: category as any } : excludeCategory ? { category: { not: excludeCategory as any } } : {}),
      ...(orderId ? { orderId } : {}),
      ...(shipmentId ? { shipmentId } : {}),
    };

    // Con `page`: solo esa página, el total ya filtrado y el total del negocio
    // (de todos los gastos, no solo de los que se ven). Con `focus` además se
    // salta a la página donde está ese gasto (al llegar desde «Ver envío»).
    const paginar = pidePagina(req.query);
    let pagina = leerPagina(req.query);
    let total = 0;
    let totalNegocioUsd = 0;
    if (paginar) {
      const [cuenta, negocio, foco] = await Promise.all([
        prisma.expense.count({ where }),
        prisma.expense.aggregate({ where: { isPersonal: false }, _sum: { amountUsd: true } }),
        focus ? prisma.expense.findFirst({ where: { AND: [where, { id: focus }] }, select: { id: true, date: true } }) : null,
      ]);
      total = cuenta;
      totalNegocioUsd = round4(Number(negocio._sum.amountUsd ?? 0));
      if (foco) {
        const antes = await prisma.expense.count({
          where: { AND: [where, { OR: [{ date: { gt: foco.date } }, { date: foco.date, id: { lt: foco.id } }] }] },
        });
        const page = Math.floor(antes / pagina.pageSize) + 1;
        pagina = { ...pagina, page, skip: (page - 1) * pagina.pageSize };
      }
      pagina = ajustarPagina(pagina, total);
    }

    const expenses = await prisma.expense.findMany({
      where,
      ...(paginar ? { skip: pagina.skip, take: pagina.take } : {}),
      include: {
        seller: { select: { id: true, name: true } },
        shipment: { select: { id: true, name: true } },
        distributions: { select: { productId: true, assignedCostUsd: true } },
        extras: {
          select: { id: true, description: true, amount: true, currency: true, exchangeRate: true },
          orderBy: { createdAt: "asc" },
        },
        lots: {
          select: {
            purchase: { select: { lotName: true, lotQuantity: true, _count: { select: { items: true } } } },
          },
        },
      },
      // El id desempata gastos del mismo día (y es lo que usa `focus`).
      orderBy: [{ date: "desc" }, { id: "asc" }],
    });
    res.json(paginar ? paginado(expenses, total, pagina, { resumen: { totalNegocioUsd } }) : expenses);
  })
);

expensesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { amount, extras, currency, exchangeRate, date, sellerId, trackingCode, shipmentId, ...rest } = req.body;
    const category = rest.category as ExpenseCategory;
    const envioId = typeof shipmentId === "string" && shipmentId ? shipmentId : null;
    if (envioId) await validarEnvioMaritimo(envioId, category);

    // Los gastos de Card Hobby van siempre asociados a un vendedor; el resto no.
    if (category === ExpenseCategory.CARDHOBBY && !sellerId) {
      throw httpError(400, "Elegí el vendedor de Card Hobby.");
    }
    // Los gastos adicionales solo aplican a los tipos de envío; cada uno puede
    // ir en su moneda.
    const { adicionales, usd: adicionalesUsd } = CON_GASTOS_ADICIONALES.includes(category)
      ? leerAdicionales(extras, { currency, exchangeRate: Number(exchangeRate ?? 1) })
      : { adicionales: [], usd: 0 };

    const amountUsd = round4(toUsd(Number(amount), exchangeRate ?? 1, currency) + adicionalesUsd);

    const expense = await prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          ...rest,
          sellerId: category === ExpenseCategory.CARDHOBBY ? sellerId : null,
          shipmentId: envioId,
          trackingCode: typeof trackingCode === "string" && trackingCode.trim() ? trackingCode.trim() : null,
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
      // Un gasto del barco se reparte enseguida entre sus cartas.
      if (envioId) await repartirEnvioMaritimo(tx, envioId);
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
 * Cartas y lotes comprados al MISMO vendedor del gasto (Card Hobby) o a
 * cualquier vendedor (Página amarilla, que no tiene vendedor), dentro de una
 * ventana de `days` días ANTES y DESPUÉS de la fecha del gasto: el envío se suele
 * pagar después de comprar las cartas, así que mirar solo hacia adelante
 * dejaba afuera justamente a las candidatas. Alimenta la modal de
 * "Recalcular": se eligen las cartas que entraron en ese envío y se reparte
 * el costo.
 * Lo que ya está en el reparto aparece siempre, aunque quede fuera del rango,
 * para no perderlo al volver a guardar. Lo que ya tiene el envío de OTRO
 * gasto no se lista: no se puede elegir, así que solo ensucia la lista.
 */
expensesRouter.get(
  "/:id/distribution-candidates",
  asyncHandler(async (req, res) => {
    const expense = await prisma.expense.findUniqueOrThrow({
      where: { id: req.params.id },
      include: { seller: { select: { id: true, name: true } }, distributions: true },
    });
    if (!GASTOS_REPARTIBLES.includes(expense.category)) {
      throw httpError(400, "Solo los envíos de Card Hobby y de Página amarilla se reparten entre las cartas.");
    }
    // Card Hobby busca entre las compras de su vendedor; Página amarilla, entre
    // todas las de esas fechas.
    const porVendedor = expense.category === ExpenseCategory.CARDHOBBY;
    if (porVendedor && !expense.sellerId) {
      throw httpError(400, "Este gasto no tiene vendedor asociado, no se puede repartir entre sus cartas.");
    }

    const days = RANGOS_DIAS.includes(Number(req.query.days)) ? Number(req.query.days) : 3;
    const ventanaMs = days * 24 * 60 * 60 * 1000;
    const desde = inicioDelDia(new Date(expense.date.getTime() - ventanaMs));
    const hasta = finDelDia(new Date(expense.date.getTime() + ventanaMs));

    const purchases = await prisma.purchase.findMany({
      where: {
        ...(porVendedor && expense.sellerId ? { sellerId: expense.sellerId } : {}),
        OR: [
          { date: { gte: desde, lte: hasta } },
          // Ya incluidas en este envío (cartas sueltas o lotes enteros).
          { items: { some: { productId: { in: expense.distributions.map((d) => d.productId) } } } },
          { lotShipping: { expenseId: expense.id } },
        ],
      },
      include: {
        seller: { select: { name: true } },
        // Envío de OTRO gasto que ya cubre al lote: no se puede volver a incluir.
        lotShipping: { select: { expense: { select: { id: true, date: true, amount: true, currency: true } } } },
        items: {
          include: {
            product: {
              include: {
                // Envío de OTRO gasto ya repartido sobre la carta: no se puede
                // volver a incluir (se sumaría el envío dos veces).
                expenseDistributions: {
                  where: { expenseId: { not: expense.id }, expense: { category: { in: GASTOS_REPARTIBLES } } },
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
    // otro envío); si ya se repartió, se respeta el grupo anterior. En Página
    // amarilla la lista trae compras de todos los vendedores, así que de
    // entrada no viene ninguna marcada: se eligen a mano.
    const sinReparto = porVendedor && lotesDelGasto.size === 0 && cartasDelGasto.size === 0;
    const envio = (e: { id: string; date: Date; amount: Prisma.Decimal; currency: string } | undefined) =>
      e && e.id !== expense.id ? { id: e.id, date: e.date, amount: Number(e.amount), currency: e.currency } : null;

    // Cartas sueltas (las de un lote se eligen con el lote entero). Las que
    // ya tienen el envío de otro gasto quedan afuera: sumarles este envío
    // sería cobrarles dos veces.
    const cards = purchases
      .filter((p) => !p.isLot)
      .flatMap((p) =>
        p.items
          .filter((item) => !envio(item.product.expenseDistributions[0]?.expense))
          .map((item) => ({
            productId: item.productId,
            name: item.product.name,
            player: item.product.player,
            sport: item.product.sport,
            set: item.product.set,
            insertName: item.product.insertName,
            parallel: item.product.parallel,
            quantity: item.quantity,
            purchaseDate: p.date,
            vendedor: p.seller?.name ?? null,
            unitPriceUsd: Number(item.unitPriceUsd),
            incluida: sinReparto || cartasDelGasto.has(item.productId),
          }))
      );

    // Lotes sin detalle: cuentan enteros por su cantidad comprada, tengan o no
    // cartas cargadas.
    const lotes = purchases
      .filter((p) => p.isLot && !envio(p.lotShipping?.expense))
      .map((p) => {
        const cargadas = p.items.reduce((a, i) => a + i.quantity, 0);
        return {
          purchaseId: p.id,
          name: p.lotName || "Lote sin nombre",
          purchaseDate: p.date,
          vendedor: p.seller?.name ?? null,
          cantidad: divisorLote(cargadas, p.lotQuantity),
          cargadas,
          noLlegaron: p.lotMissingQty,
          incluido: sinReparto || lotesDelGasto.has(p.id),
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
    if (!GASTOS_REPARTIBLES.includes(expense.category)) {
      throw httpError(400, "Solo los envíos de Card Hobby y de Página amarilla se reparten entre las cartas.");
    }
    if (!Array.isArray(productIds)) throw httpError(400, "Faltan las cartas a incluir.");

    const r = await prisma.$transaction((tx) => repartirGasto(tx, expense.id, { productIds, lotIds: lotIds ?? [] }));
    res.json(r);
  })
);

/**
 * Qué cartas y lotes cubre un envío de Card Hobby o de Página amarilla: lo que quedó
 * tildado en "Recalcular". Es el grupo que viajó junto, así que es el grupo
 * cuya llegada se marca junta.
 */
async function contenidoDelEnvio(expense: {
  id: string;
  sellerId: string | null;
  distributions: { productId: string }[];
  lots: { purchaseId: string }[];
}) {
  const productIds = expense.distributions.map((d) => d.productId);
  const lotIds = expense.lots.map((l) => l.purchaseId);

  // Cartas sueltas: las del reparto, sin las que entraron por un lote (esas
  // se marcan con el lote entero).
  const items =
    productIds.length === 0
      ? []
      : await prisma.purchaseItem.findMany({
          where: {
            productId: { in: productIds },
            purchase: { isLot: false, ...(expense.sellerId ? { sellerId: expense.sellerId } : {}) },
          },
          include: {
            product: {
              select: { name: true, player: true, sport: true, set: true, insertName: true, parallel: true },
            },
            purchase: { select: { date: true } },
          },
        });

  const lotes =
    lotIds.length === 0
      ? []
      : await prisma.purchase.findMany({
          where: { id: { in: lotIds } },
          include: { items: { include: { product: { select: { name: true, player: true } } } } },
          orderBy: { date: "asc" },
        });

  return {
    cards: items
      .map((i) => ({
        itemId: i.id,
        productId: i.productId,
        name: i.product.name,
        player: i.product.player,
        sport: i.product.sport,
        set: i.product.set,
        insertName: i.product.insertName,
        parallel: i.product.parallel,
        quantity: i.quantity,
        purchaseDate: i.purchase.date,
        status: i.status,
      }))
      .sort(
        (a, b) =>
          +new Date(a.purchaseDate) - +new Date(b.purchaseDate) ||
          (a.player ?? a.name).localeCompare(b.player ?? b.name, "es")
      ),
    lotes: lotes.map((p) => {
      const cargadas = p.items.reduce((a, i) => a + i.quantity, 0);
      return {
        purchaseId: p.id,
        name: p.lotName || "Lote sin nombre",
        purchaseDate: p.date,
        cantidad: divisorLote(cargadas, p.lotQuantity),
        cargadas,
        noLlegaron: p.lotMissingQty,
        status: p.status,
      };
    }),
  };
}

/**
 * GET /expenses/:id/arrivals
 * Las cartas y lotes que cubre el envío, con el estado de cada uno, para la
 * ventana de "Llegadas".
 */
expensesRouter.get(
  "/:id/arrivals",
  asyncHandler(async (req, res) => {
    const expense = await prisma.expense.findUniqueOrThrow({
      where: { id: req.params.id },
      include: {
        seller: { select: { id: true, name: true } },
        distributions: { select: { productId: true } },
        lots: { select: { purchaseId: true } },
      },
    });
    if (!GASTOS_REPARTIBLES.includes(expense.category)) {
      throw httpError(400, "Solo los envíos de Card Hobby y de Página amarilla tienen cartas para marcar.");
    }

    const { cards, lotes } = await contenidoDelEnvio(expense);
    res.json({
      expense: {
        id: expense.id,
        arrivalsCompletedAt: expense.arrivalsCompletedAt,
        date: expense.date,
        amount: Number(expense.amount),
        currency: expense.currency,
        amountUsd: Number(expense.amountUsd),
        category: expense.category,
        seller: expense.seller,
      },
      cards,
      lotes,
    });
  })
);

/**
 * PUT /expenses/:id/arrivals
 * body: { cards: [{ itemId, status }], lotes: [{ purchaseId, status }] }
 * Marca qué llegó y qué no del envío. Solo acepta los tres estados de llegada
 * y solo sobre lo que ese envío cubre; una carta ya vendida no se toca.
 */
expensesRouter.put(
  "/:id/arrivals",
  asyncHandler(async (req, res) => {
    const { cards = [], lotes = [] } = req.body as {
      cards?: { itemId: string; status: string }[];
      lotes?: { purchaseId: string; status: string }[];
    };

    const expense = await prisma.expense.findUniqueOrThrow({
      where: { id: req.params.id },
      include: {
        distributions: { select: { productId: true } },
        lots: { select: { purchaseId: true } },
      },
    });
    if (!GASTOS_REPARTIBLES.includes(expense.category)) {
      throw httpError(400, "Solo los envíos de Card Hobby y de Página amarilla tienen cartas para marcar.");
    }
    if ([...cards, ...lotes].some((x) => !esEstadoDeLlegada(x.status))) {
      throw httpError(400, `Estado inválido: se espera ${ESTADOS_LLEGADA.join(", ")}.`);
    }

    // Solo se puede marcar lo que este envío cubre: lo que venga de más se
    // ignora en vez de tocar cartas de otro envío.
    const contenido = await contenidoDelEnvio(expense);
    const delEnvio = new Map(contenido.cards.map((c) => [c.itemId, c.status]));
    const lotesDelEnvio = new Set(contenido.lotes.map((l) => l.purchaseId));

    const cambios = cards.filter((c) => delEnvio.has(c.itemId) && delEnvio.get(c.itemId) !== "VENDIDO");
    const cambiosLotes = lotes.filter((l) => lotesDelEnvio.has(l.purchaseId));

    await prisma.$transaction(async (tx) => {
      // Las cartas sueltas, en bloque por estado (llegó / no llegó / en camino).
      for (const estado of ESTADOS_LLEGADA) {
        const ids = cambios.filter((c) => c.status === estado).map((c) => c.itemId);
        await marcarItems(tx, ids, estado, "Llegada marcada desde Gastos");
      }
      for (const l of cambiosLotes) {
        await marcarCompra(tx, l.purchaseId, l.status as any, "Llegada marcada desde Gastos");
      }
    }, TX_MARCAR);

    const cuenta = (status: string) =>
      cambios.filter((c) => c.status === status).length + cambiosLotes.filter((l) => l.status === status).length;
    res.json({
      actualizados: cambios.length + cambiosLotes.length,
      llegaron: cuenta("RECIBIDO_DEPOSITO"),
      noLlegaron: cuenta("NO_LLEGADO"),
      enCamino: cuenta("ENVIADO_DEPOSITO"),
    });
  })
);

/**
 * PUT /expenses/:id/arrivals/completed
 * body: { completed: boolean }
 * Da por terminado (o vuelve a abrir) el envío desde la ventana de Llegadas.
 */
expensesRouter.put(
  "/:id/arrivals/completed",
  asyncHandler(async (req, res) => {
    const expense = await prisma.expense.update({
      where: { id: req.params.id },
      data: { arrivalsCompletedAt: req.body?.completed ? new Date() : null },
      select: { id: true, arrivalsCompletedAt: true },
    });
    res.json(expense);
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
    const { amount, extras, description, date, trackingCode } = req.body as {
      amount: number;
      extras?: ExtraBody[];
      description?: string | null;
      date?: string;
      trackingCode?: string | null;
    };

    const actual = await prisma.expense.findUniqueOrThrow({ where: { id: req.params.id } });

    const monto = Number(amount);
    if (!Number.isFinite(monto) || monto <= 0) throw httpError(400, "El monto tiene que ser mayor a 0.");

    const tasa = Number(actual.exchangeRate) || 1;
    const { adicionales, usd: adicionalesUsd } = CON_GASTOS_ADICIONALES.includes(actual.category)
      ? leerAdicionales(extras, { currency: actual.currency, exchangeRate: tasa })
      : { adicionales: [], usd: 0 };

    const amountUsd = round4(toUsd(monto, tasa, actual.currency) + adicionalesUsd);

    const expense = await prisma.$transaction(async (tx) => {
      await tx.expense.update({
        where: { id: actual.id },
        data: {
          amount: monto,
          amountUsd,
          description: description === undefined ? undefined : description || null,
          trackingCode: trackingCode === undefined ? undefined : trackingCode?.trim() || null,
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

      if (GASTOS_REPARTIBLES.includes(actual.category)) {
        const sel = await seleccionDeGasto(tx, actual.id);
        if (sel.productIds.length > 0 || sel.lotIds.length > 0) {
          await repartirGasto(tx, actual.id, sel);
        }
      }
      if (actual.shipmentId) await repartirEnvioMaritimo(tx, actual.shipmentId);

      return tx.expense.findUniqueOrThrow({ where: { id: actual.id }, include: { extras: true } });
    });

    res.json(expense);
  })
);

/**
 * PUT /expenses/:id/tracking  body: { trackingCode }
 * El código de seguimiento se completa después de pagar el envío, así que se
 * edita suelto desde la lista: vacío lo borra. No toca el monto ni el reparto.
 */
expensesRouter.put(
  "/:id/tracking",
  asyncHandler(async (req, res) => {
    const { trackingCode } = req.body as { trackingCode?: string | null };
    const expense = await prisma.expense.update({
      where: { id: req.params.id },
      data: { trackingCode: trackingCode?.trim() || null },
      select: { id: true, trackingCode: true },
    });
    res.json(expense);
  })
);

/**
 * PUT /expenses/:id/shipment  body: { shipmentId: string | null }
 * Mete un gasto ya cargado en un envío marítimo (o lo saca). Sirve para los
 * envíos marítimos que se anotaron en Gastos antes de que existieran los
 * envíos. Se rehace el reparto del envío de origen y del de destino.
 */
expensesRouter.put(
  "/:id/shipment",
  asyncHandler(async (req, res) => {
    const { shipmentId } = req.body as { shipmentId?: string | null };
    const actual = await prisma.expense.findUniqueOrThrow({ where: { id: req.params.id } });
    if (GASTOS_REPARTIBLES.includes(actual.category)) {
      throw httpError(400, "Los envíos de Card Hobby y de Página amarilla se reparten desde Gastos, no van en un envío marítimo.");
    }
    if (shipmentId) await validarEnvioMaritimo(shipmentId, actual.category);

    await prisma.$transaction(async (tx) => {
      await tx.expense.update({ where: { id: actual.id }, data: { shipmentId: shipmentId || null } });
      // Fuera de un envío el gasto no se reparte entre cartas.
      if (!shipmentId) await tx.expenseDistribution.deleteMany({ where: { expenseId: actual.id } });
      for (const id of new Set([actual.shipmentId, shipmentId])) {
        if (id) await repartirEnvioMaritimo(tx, id);
      }
    });
    res.status(204).send();
  })
);

expensesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.expense.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
