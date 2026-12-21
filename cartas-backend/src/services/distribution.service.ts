import { prisma } from "../lib/prisma";
import { DistributionMethod, ShipmentType } from "../generated/prisma/client";
import { repartirProporcional, toUsd, round4 } from "./currency.service";
import { httpError } from "../middleware/errorHandler";

/**
 * Junta todos los PurchaseItem (y sus Product) que cuelgan de los Orders
 * asociados a un Shipment. Esto sirve tanto para un envío DEPOSITO
 * (Card Hobby -> depósito, uno o varios pedidos de un mismo vendedor)
 * como para un envío INTERNACIONAL (Marítima/Aérea, que agrupa pedidos).
 */
async function getShipmentItems(shipmentId: string) {
  const shipment = await prisma.shipment.findUniqueOrThrow({
    where: { id: shipmentId },
    include: {
      orders: {
        include: {
          purchases: {
            include: { items: { include: { product: true } } },
          },
        },
      },
    },
  });

  const items = shipment.orders.flatMap((order) =>
    order.purchases.flatMap((purchase) => purchase.items)
  );

  return { shipment, items };
}

/**
 * Costo total de un envío en USD: envío + otros costos, con el tipo de cambio
 * del envío. Sin tipo de cambio se toma 1.
 */
export function costoTotalEnvioUsd(envio: {
  shippingCost: number;
  otherCosts: number;
  exchangeRate: number | null;
  currency: "USD" | "ARS" | "CNY";
}) {
  const rate = envio.exchangeRate ?? 1;
  return round4(toUsd(envio.shippingCost, rate, envio.currency) + toUsd(envio.otherCosts, rate, envio.currency));
}

export interface ItemDeEnvio {
  productId: string;
  quantity: number;
  unitPriceUsd: number;
  weightGrams: number | null;
}

/**
 * Cuánto "pesa" cada carta en el reparto de un envío, según el método
 * (POR_CANTIDAD, POR_VALOR o POR_PESO; MANUAL no usa pesos).
 */
export function pesosDeEnvio(items: ItemDeEnvio[], method: Exclude<DistributionMethod, "MANUAL">) {
  const porCantidad = () => items.map((i) => ({ productId: i.productId, weight: i.quantity }));
  switch (method) {
    case DistributionMethod.POR_CANTIDAD:
      return porCantidad();
    case DistributionMethod.POR_VALOR:
      return items.map((i) => ({ productId: i.productId, weight: i.quantity * i.unitPriceUsd }));
    case DistributionMethod.POR_PESO: {
      const weights = items.map((i) => ({ productId: i.productId, weight: i.quantity * (i.weightGrams ?? 0) }));
      // Si ningún producto tiene peso cargado, cae a POR_CANTIDAD para no dividir por cero.
      return weights.every((w) => w.weight === 0) ? porCantidad() : weights;
    }
  }
}

/**
 * Reparte `totalUsd` en proporción a los pesos, a 4 decimales; la última
 * carta absorbe el redondeo, así la suma da exactamente el total. Devuelve
 * null si el peso total es 0 (no hay cómo repartir).
 */
export function repartirPorPesos(weights: { productId: string; weight: number }[], totalUsd: number) {
  const totalWeight = weights.reduce((acc, w) => acc + w.weight, 0);
  if (totalWeight === 0) return null;
  const partes = repartirProporcional(weights.map((w) => w.weight), totalUsd);
  return weights.map((w, idx) => ({ productId: w.productId, assignedCostUsd: partes[idx] }));
}

/**
 * Distribuye el costo de un envío entre los productos que agrupa.
 *
 * Por defecto, según tu proceso real:
 *  - Envíos tipo DEPOSITO (Card Hobby -> depósito): se distribuyen
 *    POR_CANTIDAD -> costo total del envío / cantidad total de cartas
 *    compradas en ese pedido. Esto corre automáticamente si
 *    shipment.autoDistribute = true.
 *  - Envíos tipo INTERNACIONAL (Marítima/Aérea): NO se distribuyen
 *    por defecto, quedan como gasto general del negocio. Si en algún
 *    momento querés repartirlos entre productos, llamá a este mismo
 *    método pasando `force: true` y el método que prefieras.
 */
export async function distributeShipmentCost(
  shipmentId: string,
  opts: { force?: boolean; method?: DistributionMethod; manualAssignments?: Record<string, number> } = {}
) {
  const { shipment, items } = await getShipmentItems(shipmentId);

  if (shipment.type === ShipmentType.INTERNACIONAL && !shipment.autoDistribute && !opts.force) {
    return { distributed: false, reason: "Envío internacional: no se distribuye por defecto." };
  }

  const method = opts.method ?? shipment.distributionMethod;
  const totalCostUsd = costoTotalEnvioUsd({
    shippingCost: Number(shipment.shippingCost),
    otherCosts: Number(shipment.otherCosts),
    exchangeRate: shipment.exchangeRate ? Number(shipment.exchangeRate) : null,
    currency: shipment.currency,
  });

  if (items.length === 0) {
    return { distributed: false, reason: "El envío no tiene productos asociados todavía." };
  }

  if (method === DistributionMethod.MANUAL) {
    if (!opts.manualAssignments) {
      throw httpError(400, "Distribución MANUAL requiere manualAssignments: { productId: montoUsd }");
    }
    const rows = Object.entries(opts.manualAssignments).map(([productId, assignedCostUsd]) => ({
      shipmentId,
      productId,
      method,
      assignedCostUsd,
    }));
    await prisma.$transaction([
      prisma.shipmentDistribution.deleteMany({ where: { shipmentId } }),
      ...rows.map((r) =>
        prisma.shipmentDistribution.create({ data: r })
      ),
    ]);
    return { distributed: true, method, totalCostUsd, rows };
  }

  const partes = repartirPorPesos(
    pesosDeEnvio(
      items.map((i) => ({
        productId: i.productId,
        quantity: i.quantity,
        unitPriceUsd: Number(i.unitPriceUsd),
        weightGrams: i.product.weightGrams == null ? null : Number(i.product.weightGrams),
      })),
      method
    ),
    totalCostUsd
  );
  if (!partes) {
    return { distributed: false, reason: "No se pudo calcular la distribución (peso total = 0)." };
  }

  const rows = partes.map((p) => ({ shipmentId, productId: p.productId, method, assignedCostUsd: p.assignedCostUsd }));

  await prisma.$transaction([
    prisma.shipmentDistribution.deleteMany({ where: { shipmentId } }),
    ...rows.map((r) => prisma.shipmentDistribution.create({ data: r })),
  ]);

  return { distributed: true, method, totalCostUsd, rows };
}

/**
 * Costo real de un producto = precio de compra (convertido a USD)
 * + parte proporcional de envíos DEPOSITO distribuidos
 * + gastos específicos asociados al producto (no personales)
 *
 * Los envíos INTERNACIONAL solo entran acá si en algún momento se
 * distribuyeron manualmente (ver distributeShipmentCost con force:true).
 */
export async function calcularCostoReal(productId: string) {
  const [purchaseItems, distributions, expenseDistributions, expenses] = await Promise.all([
    prisma.purchaseItem.findMany({ where: { productId } }),
    prisma.shipmentDistribution.findMany({ where: { productId } }),
    prisma.expenseDistribution.findMany({ where: { productId } }),
    prisma.expense.findMany({ where: { productId, isPersonal: false } }),
  ]);

  return { productId, ...sumarCostoReal({ purchaseItems, distributions, expenseDistributions, expenses }) };
}

/**
 * La cuenta de calcularCostoReal, sin la base: compra + envío repartido +
 * gastos propios de la carta, y el unitario dividiendo por lo comprado.
 */
export function sumarCostoReal(datos: {
  purchaseItems: { quantity: number; unitPriceUsd: unknown }[];
  distributions: { assignedCostUsd: unknown }[];
  expenseDistributions: { assignedCostUsd: unknown }[];
  expenses: { amountUsd: unknown }[];
}) {
  const { purchaseItems, distributions, expenseDistributions, expenses } = datos;
  const compraUsd = purchaseItems.reduce((acc, i) => acc + i.quantity * Number(i.unitPriceUsd), 0);
  // Envío = lo repartido desde Envíos (Shipment) + lo repartido desde un gasto
  // de envío de Card Hobby. Son caminos distintos que no se solapan.
  const envioUsd =
    distributions.reduce((acc, d) => acc + Number(d.assignedCostUsd), 0) +
    expenseDistributions.reduce((acc, d) => acc + Number(d.assignedCostUsd), 0);
  const gastosUsd = expenses.reduce((acc, e) => acc + Number(e.amountUsd), 0);

  const costoRealTotalUsd = round4(compraUsd + envioUsd + gastosUsd);
  const quantity = purchaseItems.reduce((acc, i) => acc + i.quantity, 0) || 1;

  return {
    compraUsd: round4(compraUsd),
    envioUsd: round4(envioUsd),
    gastosUsd: round4(gastosUsd),
    costoRealTotalUsd,
    costoRealUnitarioUsd: round4(costoRealTotalUsd / quantity),
  };
}

export const costoVacio = { compraUsd: 0, envioUsd: 0, gastosUsd: 0, costoRealUnitarioUsd: 0 };

/**
 * Lo mismo que calcularCostoReal pero para muchas cartas de una: cuatro
 * consultas en total en vez de cuatro por carta.
 *
 * Con `productIds` (una venta de varias cartas, un lote) trae solo esas; sin
 * nada trae todas (Inventario): con cientos de ids, filtrar por id es más lento
 * que traer la tabla entera. Toda carta pedida tiene su costo en el resultado.
 */
export async function costosReales(productIds?: string[]) {
  const where = productIds ? { productId: { in: productIds } } : {};
  const [purchaseItems, distributions, expenseDistributions, expenses] = await Promise.all([
    prisma.purchaseItem.findMany({ where, select: { productId: true, quantity: true, unitPriceUsd: true } }),
    prisma.shipmentDistribution.groupBy({ by: ["productId"], where, _sum: { assignedCostUsd: true } }),
    prisma.expenseDistribution.groupBy({ by: ["productId"], where, _sum: { assignedCostUsd: true } }),
    prisma.expense.groupBy({
      by: ["productId"],
      where: { productId: productIds ? { in: productIds } : { not: null }, isPersonal: false },
      _sum: { amountUsd: true },
    }),
  ]);

  const compra = new Map<string, { usd: number; cantidad: number }>();
  for (const i of purchaseItems) {
    const c = compra.get(i.productId) ?? { usd: 0, cantidad: 0 };
    c.usd += i.quantity * Number(i.unitPriceUsd);
    c.cantidad += i.quantity;
    compra.set(i.productId, c);
  }
  const envio = new Map<string, number>();
  for (const d of [...distributions, ...expenseDistributions]) {
    envio.set(d.productId, (envio.get(d.productId) ?? 0) + Number(d._sum.assignedCostUsd ?? 0));
  }
  const gastos = new Map<string, number>();
  for (const e of expenses) if (e.productId) gastos.set(e.productId, Number(e._sum.amountUsd ?? 0));

  const res = new Map<string, typeof costoVacio>();
  for (const id of productIds ?? new Set([...compra.keys(), ...envio.keys(), ...gastos.keys()])) {
    const c = compra.get(id);
    const envioUsd = envio.get(id) ?? 0;
    const gastosUsd = gastos.get(id) ?? 0;
    const total = (c?.usd ?? 0) + envioUsd + gastosUsd;
    res.set(id, {
      compraUsd: round4(c?.usd ?? 0),
      envioUsd: round4(envioUsd),
      gastosUsd: round4(gastosUsd),
      costoRealUnitarioUsd: round4(total / (c?.cantidad || 1)),
    });
  }
  return res;
}

/** El costo real por unidad de cada carta, en el mismo orden en que se pidieron. */
export async function costosUnitarios(productIds: string[]): Promise<number[]> {
  const costos = await costosReales(productIds);
  return productIds.map((id) => costos.get(id)!.costoRealUnitarioUsd);
}
