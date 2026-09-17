import { ExpenseCategory, Prisma } from "@prisma/client";
import { round4, toUsd } from "./currency.service";
import { httpError } from "../middleware/errorHandler";

type Tx = Prisma.TransactionClient;

/**
 * Entre cuántas cartas se reparte un lote sin detalle: las esperadas, si se
 * sabe cuántas trae (y no se cargaron más); si no, las ya cargadas.
 */
export const divisorLote = (cargadas: number, esperadas: number | null) => Math.max(cargadas, esperadas ?? 0);

/**
 * Reparte el precio del lote entre sus cartas: precio / cartas esperadas.
 * Mientras falten cartas por cargar, su parte queda sin asignar. Con el lote
 * completo se redondea a centavos y la última carta absorbe la diferencia,
 * para que la suma coincida con lo pagado.
 */
export async function repartirLote(tx: Tx, purchaseId: string) {
  const purchase = await tx.purchase.findUniqueOrThrow({
    where: { id: purchaseId },
    include: { items: { orderBy: { id: "asc" } } },
  });
  if (!purchase.isLot) return;

  const cargadas = purchase.items.reduce((acc, i) => acc + i.quantity, 0);
  if (cargadas === 0) return;
  const divisor = divisorLote(cargadas, purchase.lotExpectedQty);
  const total = Number(purchase.lotTotalOriginal ?? 0);
  const rate = Number(purchase.exchangeRate);
  const unit = Math.floor((total / divisor) * 100) / 100;
  const completo = cargadas === divisor;

  for (const [idx, item] of purchase.items.entries()) {
    const esUltima = idx === purchase.items.length - 1;
    const itemTotal = completo && esUltima ? total - unit * (cargadas - item.quantity) : unit * item.quantity;
    const unitPriceOriginal = round4(itemTotal / item.quantity);
    await tx.purchaseItem.update({
      where: { id: item.id },
      data: {
        unitPriceOriginal,
        totalPriceOriginal: round4(itemTotal),
        unitPriceUsd: toUsd(unitPriceOriginal, rate, purchase.currency),
      },
    });
  }
}

/**
 * Reparte un envío de Card Hobby entre las cartas elegidas:
 * envío / cantidad total de cartas. Si alguna es de un lote sin detalle con
 * cartas por cargar, esas cartas que faltan también cuentan en el total (su
 * parte se asigna cuando se cargan). Reemplaza el reparto anterior.
 *
 * Una carta solo puede llevar el envío de UN gasto: si ya tiene el de otro,
 * se rechaza para no sumar el envío dos veces.
 */
export async function repartirGasto(tx: Tx, expenseId: string, productIds: string[]) {
  const expense = await tx.expense.findUniqueOrThrow({ where: { id: expenseId } });
  const ids = [...new Set(productIds)];

  const ocupadas = await tx.expenseDistribution.findMany({
    where: { productId: { in: ids }, expenseId: { not: expenseId }, expense: { category: ExpenseCategory.CARDHOBBY } },
    select: { product: { select: { name: true } } },
  });
  if (ocupadas.length > 0) {
    throw httpError(
      409,
      `Estas cartas ya tienen el envío de otro gasto: ${ocupadas.map((o) => o.product.name).join(", ")}. ` +
        "Sacalas de ese reparto primero para no sumar el envío dos veces."
    );
  }

  const items = await tx.purchaseItem.findMany({
    where: { productId: { in: ids } },
    select: { productId: true, quantity: true, purchaseId: true },
  });
  const pesoPorProducto = new Map<string, number>();
  for (const item of items) {
    pesoPorProducto.set(item.productId, (pesoPorProducto.get(item.productId) ?? 0) + item.quantity);
  }
  if (ids.some((id) => !pesoPorProducto.has(id))) {
    throw httpError(400, "Alguna de las cartas elegidas no tiene una compra asociada.");
  }

  const faltantes = await cartasPorCargar(tx, [...new Set(items.map((i) => i.purchaseId))]);
  const pesoTotal = [...pesoPorProducto.values()].reduce((a, w) => a + w, 0) + faltantes;
  const totalUsd = Number(expense.amountUsd);

  await tx.expenseDistribution.deleteMany({ where: { expenseId } });
  if (ids.length > 0 && pesoTotal > 0) {
    await tx.expenseDistribution.createMany({
      data: ids.map((productId) => ({
        expenseId,
        productId,
        assignedCostUsd: round4((pesoPorProducto.get(productId)! / pesoTotal) * totalUsd),
      })),
    });
  }
  return { cartas: ids.length, pesoTotal, faltantes, totalUsd, porCarta: pesoTotal > 0 ? round4(totalUsd / pesoTotal) : 0 };
}

/** Cartas que faltan cargar en los lotes sin detalle de estas compras. */
export async function cartasPorCargar(tx: Tx, purchaseIds: string[]) {
  const lotes = await tx.purchase.findMany({
    where: { id: { in: purchaseIds }, isLot: true, lotExpectedQty: { not: null } },
    select: { lotExpectedQty: true, items: { select: { quantity: true } } },
  });
  return lotes.reduce((acc, l) => {
    const cargadas = l.items.reduce((a, i) => a + i.quantity, 0);
    return acc + Math.max((l.lotExpectedQty ?? 0) - cargadas, 0);
  }, 0);
}

/**
 * Cuando cambian las cartas de una compra (se agregan a un lote, se quita una
 * carta, cambia la cantidad esperada), rehace el reparto de los envíos que
 * cubren esa compra: las cartas nuevas de un lote entran al envío que ya
 * cubría al lote, y la que se quitó sale.
 */
export async function actualizarEnviosDeCompra(
  tx: Tx,
  purchaseId: string,
  cambios: { agregar?: string[]; quitar?: string } = {}
) {
  const items = await tx.purchaseItem.findMany({ where: { purchaseId }, select: { productId: true } });
  const productos = items.map((i) => i.productId).filter((id) => !cambios.agregar?.includes(id));
  if (cambios.quitar) productos.push(cambios.quitar);

  const gastos = await tx.expenseDistribution.findMany({
    where: { productId: { in: productos }, expense: { category: ExpenseCategory.CARDHOBBY } },
    select: { expenseId: true },
    distinct: ["expenseId"],
  });
  // Las cartas nuevas entran a un solo envío (el primero que cubría la compra).
  let agregar = cambios.agregar ?? [];
  for (const { expenseId } of gastos) {
    const actuales = await tx.expenseDistribution.findMany({ where: { expenseId }, select: { productId: true } });
    const ids = new Set(actuales.map((d) => d.productId));
    agregar.forEach((id) => ids.add(id));
    agregar = [];
    if (cambios.quitar) ids.delete(cambios.quitar);
    await repartirGasto(tx, expenseId, [...ids]);
  }
}
