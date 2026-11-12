import { prisma } from "../lib/prisma";
import { DistributionMethod, ShipmentType } from "@prisma/client";
import { toUsd, round4 } from "./currency.service";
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
  const totalCostUsd = round4(
    toUsd(Number(shipment.shippingCost), shipment.exchangeRate ? Number(shipment.exchangeRate) : 1, shipment.currency) +
      toUsd(Number(shipment.otherCosts), shipment.exchangeRate ? Number(shipment.exchangeRate) : 1, shipment.currency)
  );

  if (items.length === 0) {
    return { distributed: false, reason: "El envío no tiene productos asociados todavía." };
  }

  let weights: { productId: string; weight: number }[] = [];

  switch (method) {
    case DistributionMethod.POR_CANTIDAD: {
      weights = items.map((i) => ({ productId: i.productId, weight: i.quantity }));
      break;
    }
    case DistributionMethod.POR_VALOR: {
      weights = items.map((i) => ({ productId: i.productId, weight: i.quantity * Number(i.unitPriceUsd) }));
      break;
    }
    case DistributionMethod.POR_PESO: {
      weights = items.map((i) => ({
        productId: i.productId,
        weight: i.quantity * Number(i.product.weightGrams ?? 0),
      }));
      // Si ningún producto tiene peso cargado, cae a POR_CANTIDAD para no dividir por cero.
      if (weights.every((w) => w.weight === 0)) {
        weights = items.map((i) => ({ productId: i.productId, weight: i.quantity }));
      }
      break;
    }
    case DistributionMethod.MANUAL: {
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
  }

  const totalWeight = weights.reduce((acc, w) => acc + w.weight, 0);
  if (totalWeight === 0) {
    return { distributed: false, reason: "No se pudo calcular la distribución (peso total = 0)." };
  }

  const rows = weights.map((w) => ({
    shipmentId,
    productId: w.productId,
    method,
    assignedCostUsd: round4((w.weight / totalWeight) * totalCostUsd),
  }));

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
    productId,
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
