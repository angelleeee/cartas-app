import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { rangoDelMes } from "../lib/mes";
import { ajustarPagina, leerPagina, paginado } from "../lib/paginacion";
import { toUsd, round4 } from "../services/currency.service";
import { Currency, PurchaseItemStatus, Prisma } from "@prisma/client";
import { guardarChecklistDelSet, registerCardChecklist } from "../services/checklist.service";
import { PRODUCT_STATUS_FOR, removeIfOrphan, syncProductFromPurchase } from "../services/inventory-sync.service";
import { actualizarEnviosDeCompra, repartirGasto, repartirLote, seleccionDeGasto, soltarSiSeCompleto } from "../services/lots.service";
import { TX_MARCAR, marcarCompra, marcarItem } from "../services/status.service";
import { ES_MARITIMO, repartirEnvioMaritimo } from "../services/maritimo.service";

export const purchasesRouter = Router();

/**
 * El envío marítimo elegido al cargar la compra: tiene que existir y ser
 * marítimo. Vacío = la compra todavía no tiene barco.
 */
async function envioMaritimoDe(tx: Prisma.TransactionClient, shipmentId: unknown) {
  if (typeof shipmentId !== "string" || !shipmentId) return null;
  const envio = await tx.shipment.findFirst({ where: { id: shipmentId, ...ES_MARITIMO }, select: { id: true } });
  if (!envio) throw httpError(400, "El envío marítimo elegido no existe.");
  return envio.id;
}

/**
 * GET /purchases?month=YYYY-MM&lots=true
 * Sin filtros devuelve todo, que con los años es mucho: Compras pide solo el
 * mes que está mirando (`month`) y, aparte, los lotes sin detalle de
 * cualquier mes (`lots`), que se siguen gestionando aunque sean viejos.
 */
purchasesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { sellerId, orderId, month, lots } = req.query as Record<string, string>;
    const purchases = await prisma.purchase.findMany({
      where: {
        ...(sellerId ? { sellerId } : {}),
        ...(orderId ? { orderId } : {}),
        ...(month ? { date: rangoDelMes(month) } : {}),
        ...(lots === "true" ? { isLot: true } : {}),
      },
      include: {
        items: {
          include: {
            product: {
              include: {
                saleItems: { select: { id: true } },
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
        shipment: { select: { id: true, name: true } },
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
 * GET /purchases/items?month=YYYY-MM&status=PAGADO&page=1&pageSize=50
 * La tabla de Compras: una fila por carta del mes, paginada en el servidor.
 * Cada fila trae la compra a la que pertenece (sin sus otras cartas, solo
 * cuántas tiene). Junto con la página viaja `resumen`, calculado sobre TODO
 * el mes: cuántas cartas hay en cada estado y el total del mes con envío
 * (este último respeta el filtro de estado, igual que la tabla).
 */
purchasesRouter.get(
  "/items",
  asyncHandler(async (req, res) => {
    const { month, status } = req.query as Record<string, string>;
    if (!month) throw httpError(400, "Falta el mes (month=YYYY-MM).");
    const rango = rangoDelMes(month);
    const estado = status && status !== "TODOS" ? (status as PurchaseItemStatus) : null;
    const where: Prisma.PurchaseItemWhereInput = {
      purchase: { date: rango },
      ...(estado ? { status: estado } : {}),
    };

    // --- Resumen del mes: con pocos campos, sobre todas sus compras ---
    const compras = await prisma.purchase.findMany({
      where: { date: rango },
      select: {
        currency: true,
        exchangeRate: true,
        isLot: true,
        status: true,
        lotTotalOriginal: true,
        items: { select: { status: true, quantity: true, unitPriceOriginal: true, unitPriceUsd: true, productId: true } },
      },
    });
    const idsDelMes = [...new Set(compras.flatMap((p) => p.items.map((i) => i.productId)))];
    const envioDe = await enviosRepartidos(idsDelMes);

    const counts: Partial<Record<PurchaseItemStatus, number>> = {};
    let totalMesCny = 0;
    let totalMesUsd = 0;
    for (const p of compras) {
      const tasa = Number(p.exchangeRate) || 1;
      for (const i of p.items) {
        counts[i.status] = (counts[i.status] ?? 0) + i.quantity;
        if (estado && i.status !== estado) continue;
        const envioUsd = envioDe.get(i.productId) ?? 0;
        totalMesUsd += Number(i.unitPriceUsd) * i.quantity + envioUsd;
        if (p.currency === "CNY") totalMesCny += Number(i.unitPriceOriginal) * i.quantity + envioUsd / tasa;
      }
      // Lo que falta cargar de un lote no está en ninguna fila, pero la plata
      // ya se gastó: cuenta en el total (en la moneda de la compra).
      if (p.isLot && (!estado || p.status === estado)) {
        const cargado = p.items.reduce((a, i) => a + Number(i.unitPriceOriginal) * i.quantity, 0);
        const resto = Math.max(Number(p.lotTotalOriginal ?? 0) - cargado, 0);
        if (resto > 0.001) {
          totalMesUsd += p.currency === "USD" ? resto : resto * tasa;
          if (p.currency === "CNY") totalMesCny += resto;
        }
      }
    }

    // --- La página ---
    const total = await prisma.purchaseItem.count({ where });
    const pagina = ajustarPagina(leerPagina(req.query), total);
    const filas = await prisma.purchaseItem.findMany({
      where,
      include: {
        product: { include: { saleItems: { select: { id: true } } } },
        purchase: {
          include: {
            seller: true,
            order: true,
            shipment: { select: { id: true, name: true } },
            lotShipping: { select: { expense: { select: { date: true, amount: true, currency: true } } } },
            _count: { select: { items: true } },
          },
        },
      },
      // Las compras más nuevas arriba; las cartas de una misma compra, juntas
      // y en el orden en que se cargaron.
      orderBy: [{ purchase: { date: "desc" } }, { purchase: { createdAt: "desc" } }, { purchaseId: "asc" }, { id: "asc" }],
      skip: pagina.skip,
      take: pagina.take,
    });

    res.json(
      paginado(
        filas.map(({ purchase: { _count, ...purchase }, ...item }) => ({
          ...item,
          envioUsd: round4(envioDe.get(item.productId) ?? 0),
          purchase: { ...purchase, itemsCount: _count.items },
        })),
        total,
        pagina,
        { resumen: { counts, totalMesCny: round4(totalMesCny), totalMesUsd: round4(totalMesUsd) } }
      )
    );
  })
);

/** Envío repartido sobre cada carta (de gastos de Card Hobby o de envíos viejos). */
async function enviosRepartidos(productIds: string[]) {
  const where = { productId: { in: productIds } };
  const [gastos, envios] = await Promise.all([
    prisma.expenseDistribution.groupBy({ by: ["productId"], where, _sum: { assignedCostUsd: true } }),
    prisma.shipmentDistribution.groupBy({ by: ["productId"], where, _sum: { assignedCostUsd: true } }),
  ]);
  const envioDe = new Map<string, number>();
  for (const d of [...gastos, ...envios]) {
    envioDe.set(d.productId, (envioDe.get(d.productId) ?? 0) + Number(d._sum.assignedCostUsd ?? 0));
  }
  return envioDe;
}

/**
 * GET /purchases/players -> los jugadores ya cargados alguna vez, con su
 * deporte. Alimenta las sugerencias del formulario de Compras, que antes
 * salían de tener TODAS las compras en pantalla: al pedir solo el mes, la
 * lista se habría achicado al mes.
 */
purchasesRouter.get(
  "/players",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.product.findMany({
      where: { player: { not: null }, purchaseItems: { some: {} } },
      distinct: ["player", "sport"],
      select: { player: true, sport: true },
      orderBy: { player: "asc" },
    });
    res.json(rows.filter((r) => r.player?.trim()));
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
    const { sellerId, orderId, shipmentId, date, currency, exchangeRate, status: purchaseStatus, items } = req.body as {
      sellerId: string;
      orderId?: string;
      shipmentId?: string;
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
      const envio = await envioMaritimoDe(tx, shipmentId);
      const purchase = await tx.purchase.create({
        data: {
          sellerId,
          orderId,
          shipmentId: envio,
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

      if (envio) await repartirEnvioMaritimo(tx, envio);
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
  // Número impreso en la carta. En Pokémon es parte de su identidad ("12/103"):
  // dos Meowth del mismo set solo se distinguen por acá.
  cardNumber?: string;
  // Idioma de la edición (Pokémon: Inglés, Japonés, Chino...).
  language?: string;
  insertName?: string;
  parallel?: string;
  sport: string;
}

const cardProductData = (c: CardInput) => ({
  name: c.player.trim(),
  player: c.player.trim(),
  sport: c.sport?.trim() || null,
  set: c.set?.trim() || null,
  cardNumber: c.cardNumber?.trim() || null,
  language: c.language?.trim() || null,
  // Sin insert = carta base.
  insertName: c.insertName?.trim() || "Base",
  parallel: c.parallel?.trim() || null,
});

function validarCarta(c: Partial<CardInput>, pre = "") {
  if (!c.player?.trim()) throw httpError(400, `${pre}cargá el nombre del jugador.`);
  if (!c.set?.trim()) throw httpError(400, `${pre}cargá la colección.`);
  if (!c.sport?.trim()) throw httpError(400, `${pre}elegí la categoría.`);
}

/**
 * Crea las cartas de un lote (producto + ítem + historial) y las registra en
 * el checklist. No reparte el precio: eso lo hace repartirLote al final, una
 * vez que están todas.
 *
 * Se hace en bloque (unas pocas consultas para todas las cartas): de a una,
 * un set entero como Prizm Qatar 2022 (300 cartas) eran miles de consultas y
 * la transacción se cortaba por tiempo.
 */
async function agregarCartasAlLote(
  tx: Prisma.TransactionClient,
  purchase: { id: string; lotName: string | null; sellerId: string; status: PurchaseItemStatus },
  cards: CardInput[]
) {
  if (cards.length === 0) return;
  // Una carta nueva, sin ventas, tiene el estado que corresponde a su compra
  // (lo mismo que dejaría syncProductFromPurchase).
  const status = PRODUCT_STATUS_FOR[purchase.status];
  const productos = await tx.product.createManyAndReturn({
    data: cards.map((c) => ({ type: "CARTA" as const, quantity: 1, status, ...cardProductData(c) })),
    select: { id: true },
  });
  await tx.purchaseItem.createMany({
    data: productos.map((p) => ({
      purchaseId: purchase.id,
      productId: p.id,
      quantity: 1,
      unitPriceOriginal: 0,
      totalPriceOriginal: 0,
      unitPriceUsd: 0,
      status: purchase.status,
    })),
  });
  const detail = `Lote${purchase.lotName ? ` «${purchase.lotName}»` : ""} (vendedor ${purchase.sellerId})`;
  await tx.productHistory.createMany({
    data: productos.map((p) => ({ productId: p.id, event: "COMPRADO", detail })),
  });

  // Al checklist: una vez por cada colección / insert / paralela distinta.
  const combinaciones = new Map<string, CardInput>();
  for (const c of cards) {
    const clave = [c.sport, c.set, c.insertName, c.parallel].map((v) => v?.trim().toLowerCase() ?? "").join("|");
    if (!combinaciones.has(clave)) combinaciones.set(clave, c);
  }
  for (const c of combinaciones.values()) await registerCardChecklist(tx, c);
}

// Cantidad de cartas compradas en el lote: obligatoria, el precio se divide por ella.
function cantidadLote(v: unknown) {
  const n = Math.floor(Number(v));
  if (!(n >= 1)) throw httpError(400, "Cargá la cantidad de cartas del lote.");
  return n;
}

/**
 * POST /purchases/lots -> lote: se sabe cuánto se pagó y por cuántas cartas.
 * El envío del vendedor no va acá: se carga en Gastos (Card Hobby) y se
 * reparte con Recalcular junto a sus demás cartas.
 *
 * Dos sabores, el mismo lote:
 * - "sin detalle": nombre, precio y cantidad; las cartas se cargan después.
 * - "completo": es todo el set de bases (o de un insert) de una colección, así
 *   que viaja con sport/set/insert/parallel y las cartas que se carguen ya
 *   vienen con esos datos. Si además llega la lista de jugadores, las cartas
 *   se crean en el momento y el lote nace completo. Un set puede venir con
 *   varios inserts (ej: un team set con bases y 4 inserts): cada jugador trae
 *   el suyo; el que no trae ninguno es del insert del lote.
 *
 * body: { sellerId, date, currency, exchangeRate, status?, name?, totalPrice,
 *         quantity, sport?, set?, insertName?, parallel?,
 *         players?: [{ player, number?, insertName? }], saveChecklist?, shipmentId? }
 */
purchasesRouter.post(
  "/lots",
  asyncHandler(async (req, res) => {
    const {
      sellerId,
      date,
      currency,
      exchangeRate,
      status,
      name,
      totalPrice,
      quantity,
      sport,
      set,
      insertName,
      parallel,
      players,
      saveChecklist,
      shipmentId,
    } = req.body as {
      shipmentId?: string;
      sellerId: string;
      date: string;
      currency: Currency;
      exchangeRate: number;
      status?: PurchaseItemStatus;
      name?: string;
      totalPrice: number;
      quantity: unknown;
      sport?: string;
      set?: string;
      insertName?: string;
      parallel?: string;
      players?: { player: string; number?: string; insertName?: string }[];
      saveChecklist?: boolean;
    };

    if (!sellerId) throw httpError(400, "Elegí un vendedor.");
    if (!(Number(totalPrice) > 0)) throw httpError(400, "Cargá el precio del lote.");
    const lotQuantity = cantidadLote(quantity);

    // Lote completo: la colección manda. Sin colección es un lote sin detalle.
    const esCompleto = Boolean(set?.trim());
    if (esCompleto && !sport?.trim()) throw httpError(400, "Elegí la categoría del lote.");
    const insert = insertName?.trim() || "Base";

    const jugadores = (players ?? [])
      .map((p) => ({
        player: p.player?.trim() ?? "",
        number: p.number?.trim() ?? "",
        insertName: p.insertName?.trim() || insert,
      }))
      .filter((p) => p.player);
    if (jugadores.length > 0 && !esCompleto) {
      throw httpError(400, "Para cargar los jugadores del lote elegí su colección.");
    }
    if (jugadores.length > lotQuantity) {
      throw httpError(400, `La lista trae ${jugadores.length} jugador(es) y el lote es de ${lotQuantity} cartas.`);
    }

    const lote = await prisma.$transaction(async (tx) => {
      const envio = await envioMaritimoDe(tx, shipmentId);
      const purchase = await tx.purchase.create({
        data: {
          sellerId,
          shipmentId: envio,
          date: new Date(date),
          currency,
          exchangeRate,
          status: status ?? PurchaseItemStatus.COMPRADO,
          isLot: true,
          lotName: name?.trim() || null,
          lotTotalOriginal: Number(totalPrice),
          lotQuantity,
          lotSport: esCompleto ? sport!.trim() : null,
          lotSet: esCompleto ? set!.trim() : null,
          lotInsert: esCompleto ? insert : null,
          lotParallel: esCompleto ? parallel?.trim() || null : null,
        },
      });

      if (esCompleto) {
        // La colección queda en el checklist aunque el lote todavía no tenga
        // cartas cargadas.
        // (Con cada insert que trae la lista, si es un set de varios.)
        const inserts = new Set([insert, ...jugadores.map((j) => j.insertName)]);
        for (const insertName of inserts) await registerCardChecklist(tx, { sport, set, insertName, parallel });
      }

      if (jugadores.length > 0) {
        await agregarCartasAlLote(
          tx,
          purchase,
          jugadores.map((j) => ({
            player: j.player,
            set: set!.trim(),
            insertName: j.insertName,
            parallel: parallel?.trim(),
            sport: sport!.trim(),
          }))
        );
        await repartirLote(tx, purchase.id);
        if (saveChecklist) {
          for (const insertName of new Set(jugadores.map((j) => j.insertName))) {
            const cartas = jugadores.filter((j) => j.insertName === insertName);
            await guardarChecklistDelSet(tx, set!.trim(), insertName, cartas);
          }
        }
      }

      if (envio) await repartirEnvioMaritimo(tx, envio);
      return tx.purchase.findUniqueOrThrow({ where: { id: purchase.id }, include: { items: true } });
    }, TX_MARCAR);
    res.status(201).json(lote);
  })
);

/**
 * PUT /purchases/lots/:id/price  { amount: number | null, currency: "ARS" | "USD" }
 * Anota a cuánto se ofrece el lote entero (o lo quita con amount null). Es solo
 * una referencia para vender: no cambia el costo.
 */
purchasesRouter.put(
  "/lots/:id/price",
  asyncHandler(async (req, res) => {
    const { amount, currency } = req.body as { amount?: number | string | null; currency?: string };
    const lote = await prisma.purchase.findUniqueOrThrow({ where: { id: req.params.id }, select: { isLot: true } });
    if (!lote.isLot) throw httpError(400, "Esta compra no es un lote.");
    const select = { id: true, lotSalePrice: true, lotSalePriceCurrency: true } as const;
    if (amount === null || amount === undefined || amount === "") {
      return res.json(
        await prisma.purchase.update({ where: { id: req.params.id }, data: { lotSalePrice: null, lotSalePriceCurrency: null }, select })
      );
    }
    const monto = Number(amount);
    if (!Number.isFinite(monto) || monto < 0) throw httpError(400, "El precio no es válido.");
    if (currency !== "ARS" && currency !== "USD") throw httpError(400, "La moneda tiene que ser pesos (ARS) o dólares (USD).");
    res.json(
      await prisma.purchase.update({ where: { id: req.params.id }, data: { lotSalePrice: monto, lotSalePriceCurrency: currency }, select })
    );
  })
);

/**
 * PUT /purchases/lots/:id/disassemble
 * body: { disassembled: boolean }
 * Desarma el lote (sus cartas pasan a venderse sueltas y deja de aparecer en
 * la sección de Lotes) o lo vuelve a armar. Solo cuando no le quedan cartas
 * por cargar: si no, esos lugares quedarían sin poder completarse.
 */
purchasesRouter.put(
  "/lots/:id/disassemble",
  asyncHandler(async (req, res) => {
    const desarmar = !!req.body?.disassembled;
    const actual = await prisma.purchase.findUniqueOrThrow({
      where: { id: req.params.id },
      include: { _count: { select: { items: true } } },
    });
    if (!actual.isLot) throw httpError(400, "Esta compra no es un lote.");
    const lugar = actual.lotQuantity != null ? actual.lotQuantity - actual._count.items - actual.lotMissingQty : 0;
    if (desarmar && lugar > 0) {
      throw httpError(400, `Al lote le faltan ${lugar} carta(s) por cargar: cargalas (o marcalas como que no llegaron) antes de desarmarlo.`);
    }
    const lote = await prisma.purchase.update({
      where: { id: actual.id },
      data: { lotDisassembledAt: desarmar ? new Date() : null },
      select: { id: true, lotDisassembledAt: true },
    });
    res.json(lote);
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
    const { sellerId, date, currency, exchangeRate, name, totalPrice, quantity, missingQty, sport, set, insertName, parallel } =
      req.body;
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
          ...(sport === undefined ? {} : { lotSport: sport?.trim() || null }),
          ...(set === undefined ? {} : { lotSet: set?.trim() || null }),
          ...(insertName === undefined ? {} : { lotInsert: insertName?.trim() || null }),
          ...(parallel === undefined ? {} : { lotParallel: parallel?.trim() || null }),
          ...(noLlegaron !== undefined ? { lotMissingQty: noLlegaron } : {}),
        },
      });
      await repartirLote(tx, purchase.id);
      await actualizarEnviosDeCompra(tx, purchase.id);
      await soltarSiSeCompleto(tx, purchase.id, { ...actual, cargadas });
      return tx.purchase.findUniqueOrThrow({ where: { id: purchase.id } });
    }, TX_MARCAR);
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
 * Al completarse un lote sin detalle, sus cartas pasan a ser individuales.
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

      await agregarCartasAlLote(tx, purchase, cards);

      await repartirLote(tx, purchase.id);
      await actualizarEnviosDeCompra(tx, purchase.id);
      await soltarSiSeCompleto(tx, purchase.id, { ...purchase, cargadas });
      return tx.purchase.findUniqueOrThrow({ where: { id: purchase.id }, include: { items: true } });
    }, TX_MARCAR);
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

// PUT /purchases/items/:itemId/status -> cambia el estado de UNA carta.
// La llegada de un envío se marca desde Gastos -> Llegadas; esto queda para
// los cambios sueltos (Inventario, correcciones puntuales).
purchasesRouter.put(
  "/items/:itemId/status",
  asyncHandler(async (req, res) => {
    const { status } = req.body as { status: PurchaseItemStatus };
    const item = await prisma.$transaction((tx) =>
      marcarItem(tx, req.params.itemId, status, "Estado actualizado manualmente")
    );
    res.json(item);
  })
);

// DELETE /purchases/:id -> elimina la compra y sus ítems. Las cartas de esa
// compra también salen del inventario, salvo las que ya tienen una venta o
// están en otra compra: esas se conservan (se perdería info financiera) y
// queda registrado en su historial. Los envíos que la cubrían (de Card Hobby
// y el marítimo) se vuelven a repartir entre las cartas que les quedan.
purchasesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.$transaction(async (tx) => {
      const items = await tx.purchaseItem.findMany({ where: { purchaseId: req.params.id } });
      const { shipmentId } = await tx.purchase.findUniqueOrThrow({
        where: { id: req.params.id },
        select: { shipmentId: true },
      });
      const [lote, dists] = await Promise.all([
        tx.expenseLot.findUnique({ where: { purchaseId: req.params.id } }),
        tx.expenseDistribution.findMany({
          where: { productId: { in: items.map((i) => i.productId) }, expense: { category: "CARDHOBBY" } },
          select: { expenseId: true },
          distinct: ["expenseId"],
        }),
      ]);
      const gastos = new Set([...dists.map((d) => d.expenseId), ...(lote ? [lote.expenseId] : [])]);
      // Todo en bloque: de a una carta, borrar un lote de 300 cortaba la
      // transacción por tiempo.
      const productIds = [...new Set(items.map((i) => i.productId))];
      await tx.productHistory.createMany({
        data: productIds.map((productId) => ({ productId, event: "COMPRA_ANULADA", detail: null })),
      });
      await tx.purchaseItem.deleteMany({ where: { purchaseId: req.params.id } });
      await tx.purchase.delete({ where: { id: req.params.id } });

      // Las cartas que quedaron sin compra y sin venta salen del inventario
      // (lo mismo que removeIfOrphan, pero todas juntas); las demás (vendidas,
      // o que están en otra compra) se recalculan una por una, que son pocas.
      const huerfanas = (
        await tx.product.findMany({
          where: { id: { in: productIds }, purchaseItems: { none: {} }, saleItems: { none: {} } },
          select: { id: true },
        })
      ).map((p) => p.id);
      if (huerfanas.length > 0) {
        const deEstas = { productId: { in: huerfanas } };
        await tx.productHistory.deleteMany({ where: deEstas });
        await tx.shipmentDistribution.deleteMany({ where: deEstas });
        await tx.expenseDistribution.deleteMany({ where: deEstas });
        await tx.expense.updateMany({ where: deEstas, data: { productId: null } });
        await tx.product.deleteMany({ where: { id: { in: huerfanas } } });
      }
      const borradas = new Set(huerfanas);
      for (const productId of productIds) {
        if (!borradas.has(productId)) await syncProductFromPurchase(tx, productId);
      }
      for (const expenseId of gastos) {
        await repartirGasto(tx, expenseId, await seleccionDeGasto(tx, expenseId));
      }
      if (shipmentId) await repartirEnvioMaritimo(tx, shipmentId);
    }, TX_MARCAR);
    res.status(204).send();
  })
);

async function tx_updateStatus(purchaseId: string, status: PurchaseItemStatus) {
  return prisma.$transaction(async (tx) => {
    await marcarCompra(tx, purchaseId, status);
    return tx.purchase.findUniqueOrThrow({ where: { id: purchaseId }, include: { items: true } });
  }, TX_MARCAR);
}
