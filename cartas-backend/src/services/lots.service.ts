import { ExpenseCategory, Prisma } from "../generated/prisma/client";
import { repartirProporcional, round4, toUsd } from "./currency.service";
import { httpError } from "../middleware/errorHandler";
import { repartirEnvioMaritimo } from "./maritimo.service";

type Tx = Prisma.TransactionClient;

/**
 * Envíos que se reparten eligiendo las cartas en "Recalcular" (Gastos). Los de
 * Card Hobby se buscan por vendedor; los de Página amarilla, entre todas las
 * compras de las fechas cercanas. Una carta tiene a lo sumo uno de estos envíos.
 */
export const GASTOS_REPARTIBLES: ExpenseCategory[] = [ExpenseCategory.CARDHOBBY, ExpenseCategory.PAGINA_AMARILLA];

/**
 * Entre cuántas cartas se divide un lote sin detalle: la cantidad comprada,
 * lleguen o no todas. Solo si un lote viejo no la tiene, las cargadas.
 */
export const divisorLote = (cargadas: number, cantidad: number | null) => cantidad ?? cargadas;

/**
 * Reparte un envío (o un gasto del barco) entre las cartas cargadas, según su
 * cantidad. `pesoTotal` cuenta los lotes enteros por su cantidad comprada,
 * aunque falten cartas: la parte de las que no están cargadas queda sin
 * asignar. Lo que sí se asigna suma exacto (la última carta absorbe el
 * redondeo); con todo cargado, exactamente `totalUsd`.
 */
export function repartirEnvioEntreCartas(peso: Map<string, number>, pesoTotal: number, totalUsd: number) {
  if (peso.size === 0 || pesoTotal <= 0) return [];
  const pesoCargado = [...peso.values()].reduce((a, w) => a + w, 0);
  const aRepartir = pesoCargado === pesoTotal ? totalUsd : round4((totalUsd * pesoCargado) / pesoTotal);
  const partes = repartirProporcional([...peso.values()], aRepartir);
  return [...peso.keys()].map((productId, idx) => ({ productId, assignedCostUsd: partes[idx] }));
}

/**
 * La cuenta de repartirLote: precio por carta = total / cantidad comprada,
 * truncado a centavos. `completo` = ya están cargadas todas las compradas
 * (recién ahí la última carta absorbe la diferencia).
 */
export function precioDeLote(total: number, cargadas: number, cantidad: number | null) {
  const divisor = divisorLote(cargadas, cantidad);
  return { unit: Math.floor((total / divisor) * 100) / 100, completo: cargadas === divisor };
}

/**
 * Lo que paga cada carta cargada de un lote (por su cantidad), en el orden en
 * que vienen. Con el lote completo la última absorbe la diferencia, así la
 * suma da lo pagado; si faltan cartas, su parte queda sin asignar.
 */
export function totalesDeLote(total: number, cantidades: number[], cantidadComprada: number | null) {
  const cargadas = cantidades.reduce((a, c) => a + c, 0);
  const { unit, completo } = precioDeLote(total, cargadas, cantidadComprada);
  return cantidades.map((c, idx) =>
    completo && idx === cantidades.length - 1 ? total - unit * (cargadas - c) : unit * c
  );
}

/**
 * Reparte el precio del lote entre sus cartas: precio / cantidad comprada.
 * La parte de las cartas que todavía no se cargaron queda sin asignar. Con el
 * lote completo se redondea a centavos y la última carta absorbe la
 * diferencia, para que la suma coincida con lo pagado.
 */
export async function repartirLote(tx: Tx, purchaseId: string) {
  const purchase = await tx.purchase.findUniqueOrThrow({
    where: { id: purchaseId },
    include: { items: { orderBy: { id: "asc" } } },
  });
  if (!purchase.isLot) return;

  const cargadas = purchase.items.reduce((acc, i) => acc + i.quantity, 0);
  if (cargadas === 0) return;
  const total = Number(purchase.lotTotalOriginal ?? 0);
  const rate = Number(purchase.exchangeRate);
  const { unit, completo } = precioDeLote(total, cargadas, purchase.lotQuantity);

  const datos = (itemTotal: number, cantidad: number) => {
    const unitPriceOriginal = round4(itemTotal / cantidad);
    return {
      unitPriceOriginal,
      totalPriceOriginal: round4(itemTotal),
      unitPriceUsd: toUsd(unitPriceOriginal, rate, purchase.currency),
    };
  };

  // Todas las cartas con la misma cantidad llevan el mismo precio: se
  // actualizan juntas (de a una, un lote de 300 cartas eran 300 consultas).
  // La última, si el lote está completo, va aparte con la diferencia.
  const ultima = completo ? purchase.items[purchase.items.length - 1] : null;
  const porCantidad = new Map<number, string[]>();
  for (const item of purchase.items) {
    if (item === ultima) continue;
    porCantidad.set(item.quantity, [...(porCantidad.get(item.quantity) ?? []), item.id]);
  }
  for (const [cantidad, ids] of porCantidad) {
    await tx.purchaseItem.updateMany({ where: { id: { in: ids } }, data: datos(unit * cantidad, cantidad) });
  }
  if (ultima) {
    await tx.purchaseItem.update({
      where: { id: ultima.id },
      data: datos(totalesDeLote(total, purchase.items.map((i) => i.quantity), purchase.lotQuantity).at(-1)!, ultima.quantity),
    });
  }
}

interface EstadoDeLote {
  lotSet: string | null;
  lotQuantity: number | null;
  lotMissingQty: number;
  lotDisassembledAt: Date | null;
}

const lugarEnLote = (l: EstadoDeLote, cargadas: number) =>
  l.lotQuantity == null ? null : l.lotQuantity - cargadas - l.lotMissingQty;

/**
 * Un lote sin detalle es un lote solo hasta saber qué cartas trae: al cargar
 * la última (o anotar que no llegó) sus cartas pasan a ser individuales. Los
 * lotes completos (con colección) siguen siendo lotes. Solo cuenta el paso de
 * "faltan cartas" a "no falta ninguna": un lote que ya estaba completo, o que
 * se volvió a armar a mano, no se toca.
 */
export function pasaACartasSueltas(
  antes: EstadoDeLote & { cargadas: number },
  despues: EstadoDeLote & { cargadas: number }
) {
  if (despues.lotSet || despues.lotDisassembledAt || despues.cargadas === 0) return false;
  const faltaban = lugarEnLote(antes, antes.cargadas);
  return faltaban !== null && faltaban > 0 && lugarEnLote(despues, despues.cargadas) === 0;
}

/** Aplica `pasaACartasSueltas` al lote, comparando con cómo estaba antes del cambio. */
export async function soltarSiSeCompleto(tx: Tx, purchaseId: string, antes: EstadoDeLote & { cargadas: number }) {
  const { _count, ...lote } = await tx.purchase.findUniqueOrThrow({
    where: { id: purchaseId },
    select: {
      lotSet: true,
      lotQuantity: true,
      lotMissingQty: true,
      lotDisassembledAt: true,
      _count: { select: { items: true } },
    },
  });
  if (!pasaACartasSueltas(antes, { ...lote, cargadas: _count.items })) return;
  await tx.purchase.update({ where: { id: purchaseId }, data: { lotDisassembledAt: new Date() } });
}

/** Qué cubre hoy un envío: cartas sueltas elegidas + lotes enteros. */
export async function seleccionDeGasto(tx: Tx, expenseId: string) {
  const [lotes, dists] = await Promise.all([
    tx.expenseLot.findMany({ where: { expenseId }, select: { purchaseId: true } }),
    tx.expenseDistribution.findMany({
      where: { expenseId },
      select: { productId: true, product: { select: { purchaseItems: { select: { purchase: { select: { isLot: true } } } } } } },
    }),
  ]);
  return {
    lotIds: lotes.map((l) => l.purchaseId),
    // Las cartas de un lote entran por el lote, no una por una; las que se
    // quedaron sin compra (se borró) salen del reparto.
    productIds: dists
      .filter((d) => d.product.purchaseItems.length > 0 && !d.product.purchaseItems.some((i) => i.purchase.isLot))
      .map((d) => d.productId),
  };
}

/**
 * Reparte un envío de Card Hobby: envío / cantidad total de cartas.
 * - Cartas sueltas: cuentan por su cantidad comprada.
 * - Lotes sin detalle: cuentan enteros por su cantidad comprada, aunque
 *   todavía no tengan cartas cargadas; cada carta que se carga recibe su parte.
 * Reemplaza el reparto anterior.
 *
 * Una carta (o un lote) solo puede llevar el envío de UN gasto: si ya tiene el
 * de otro, se rechaza para no sumar el envío dos veces.
 */
export async function repartirGasto(tx: Tx, expenseId: string, sel: { productIds: string[]; lotIds: string[] }) {
  const expense = await tx.expense.findUniqueOrThrow({ where: { id: expenseId } });
  const lotIds = [...new Set(sel.lotIds)];

  const items = await tx.purchaseItem.findMany({
    where: { productId: { in: [...new Set(sel.productIds)] } },
    select: { productId: true, quantity: true, purchaseId: true, purchase: { select: { isLot: true } } },
  });
  // Si llega una carta de un lote, se toma el lote entero.
  for (const i of items) if (i.purchase.isLot && !lotIds.includes(i.purchaseId)) lotIds.push(i.purchaseId);
  const sueltas = items.filter((i) => !i.purchase.isLot);
  if (sel.productIds.some((id) => !items.some((i) => i.productId === id))) {
    throw httpError(400, "Alguna de las cartas elegidas no tiene una compra asociada.");
  }

  const lotes = await tx.purchase.findMany({
    where: { id: { in: lotIds }, isLot: true },
    select: {
      id: true,
      lotName: true,
      lotQuantity: true,
      lotShipping: { select: { expenseId: true } },
      items: { select: { productId: true, quantity: true } },
    },
  });

  // ---- Envíos contados dos veces ----
  const lotesOcupados = lotes.filter((l) => l.lotShipping && l.lotShipping.expenseId !== expenseId);
  const cartasOcupadas = await tx.expenseDistribution.findMany({
    where: {
      productId: { in: sueltas.map((i) => i.productId) },
      expenseId: { not: expenseId },
      expense: { category: { in: GASTOS_REPARTIBLES } },
    },
    select: { product: { select: { name: true } } },
  });
  const ocupados = [
    ...lotesOcupados.map((l) => `lote «${l.lotName || "sin nombre"}»`),
    ...cartasOcupadas.map((o) => o.product.name),
  ];
  if (ocupados.length > 0) {
    throw httpError(
      409,
      `Ya tienen el envío de otro gasto: ${ocupados.join(", ")}. Sacalos de ese reparto primero para no sumar el envío dos veces.`
    );
  }

  // ---- Pesos: cantidad comprada ----
  const peso = new Map<string, number>();
  for (const i of sueltas) peso.set(i.productId, (peso.get(i.productId) ?? 0) + i.quantity);
  let pesoTotal = [...peso.values()].reduce((a, w) => a + w, 0);
  for (const l of lotes) {
    const cargadas = l.items.reduce((a, i) => a + i.quantity, 0);
    pesoTotal += divisorLote(cargadas, l.lotQuantity);
    for (const i of l.items) peso.set(i.productId, (peso.get(i.productId) ?? 0) + i.quantity);
  }
  const totalUsd = Number(expense.amountUsd);

  await tx.expenseDistribution.deleteMany({ where: { expenseId } });
  await tx.expenseLot.deleteMany({ where: { expenseId } });
  if (lotes.length > 0) {
    await tx.expenseLot.createMany({ data: lotes.map((l) => ({ expenseId, purchaseId: l.id })) });
  }
  const partes = repartirEnvioEntreCartas(peso, pesoTotal, totalUsd);
  if (partes.length > 0) {
    await tx.expenseDistribution.createMany({ data: partes.map((p) => ({ expenseId, ...p })) });
  }
  return {
    cartas: sueltas.length,
    lotes: lotes.length,
    pesoTotal,
    totalUsd,
    porCarta: pesoTotal > 0 ? round4(totalUsd / pesoTotal) : 0,
  };
}

/**
 * Cuando cambian las cartas de una compra (se cargan en un lote, se quita una
 * carta, cambia la cantidad del lote), rehace el reparto de los envíos que la
 * cubren (los de Card Hobby y el envío marítimo). `quitar` es la carta que se sacó (ya sin su compra).
 */
export async function actualizarEnviosDeCompra(tx: Tx, purchaseId: string, cambios: { quitar?: string } = {}) {
  const [lote, dists] = await Promise.all([
    tx.expenseLot.findUnique({ where: { purchaseId }, select: { expenseId: true } }),
    tx.expenseDistribution.findMany({
      where: {
        expense: { category: { in: GASTOS_REPARTIBLES } },
        OR: [
          { product: { purchaseItems: { some: { purchaseId } } } },
          ...(cambios.quitar ? [{ productId: cambios.quitar }] : []),
        ],
      },
      select: { expenseId: true },
      distinct: ["expenseId"],
    }),
  ]);
  const gastos = new Set(dists.map((d) => d.expenseId));
  if (lote) gastos.add(lote.expenseId);

  for (const expenseId of gastos) {
    const sel = await seleccionDeGasto(tx, expenseId);
    await repartirGasto(tx, expenseId, {
      lotIds: sel.lotIds,
      productIds: sel.productIds.filter((id) => id !== cambios.quitar),
    });
  }

  // El envío marítimo en el que viaja la compra: sus gastos se reparten entre
  // todas las cartas del barco, así que cambian con cada carta que entra o sale.
  const compra = await tx.purchase.findUnique({ where: { id: purchaseId }, select: { shipmentId: true } });
  if (compra?.shipmentId) await repartirEnvioMaritimo(tx, compra.shipmentId);
}
