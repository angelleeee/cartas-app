import { prisma } from "../lib/prisma";
import { httpError } from "../middleware/errorHandler";
import { Currency, Prisma, ProductStatus, PurchaseItemStatus, SaleChannel } from "@prisma/client";
import { costosUnitarios } from "./distribution.service";
import { toUsd, round2, round4 } from "./currency.service";
import { removeIfOrphan, syncProductFromPurchase } from "./inventory-sync.service";
import { exigirLlegadas } from "./llegadas.service";

export interface CrearVentaInput {
  date: Date;
  customerId?: string;
  currency: Currency;
  exchangeRate?: number;
  paymentMethod?: string;
  channel: SaleChannel;
  notes?: string;
  items: { productId: string; quantity: number; unitPriceOriginal: number }[];
}

/**
 * Al vender:
 * 1. Se toma el costo real ACTUAL del producto (con todo lo distribuido hasta ese momento)
 *    y se lo congela en costRealUsdSnapshot (si después cambia un envío, la venta ya hecha no se recalcula).
 * 2. Se calcula ganancia = precio de venta - costo real.
 * 3. Se descuenta cantidad del inventario y se actualiza el estado del producto.
 * 4. Se registra en el historial del producto.
 */
export async function crearVenta(input: CrearVentaInput) {
  // Las ventas se cobran en dólares o pesos; el yuan es solo para compras y envíos.
  if (input.currency === "CNY") throw httpError(400, "Las ventas solo pueden ser en USD o ARS.");
  // Sin tipo de cambio, un monto en pesos se tomaría como dólares.
  if (input.currency !== "USD" && !input.exchangeRate) {
    throw httpError(400, "Falta el tipo de cambio para convertir el monto a USD.");
  }
  return prisma.$transaction(async (tx) => {
    await exigirLlegadas(tx, input.items.map((i) => i.productId), false);
    const sale = await tx.sale.create({
      data: {
        date: input.date,
        customerId: input.customerId,
        currency: input.currency,
        exchangeRate: input.exchangeRate,
        paymentMethod: input.paymentMethod,
        channel: input.channel,
        notes: input.notes,
      },
    });

    const costos = await costosUnitarios(input.items.map((i) => i.productId));
    for (const [idx, item] of input.items.entries()) {
      const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
      if (product.quantity < item.quantity) {
        throw httpError(409, `Stock insuficiente para "${product.name}" (disponible: ${product.quantity})`);
      }

      const unitPriceUsd = toUsd(item.unitPriceOriginal, input.exchangeRate ?? 1, input.currency);
      const { profitUsd, marginPct } = gananciaDeVenta(unitPriceUsd, costos[idx]);

      await tx.saleItem.create({
        data: {
          saleId: sale.id,
          productId: item.productId,
          quantity: item.quantity,
          unitPriceOriginal: item.unitPriceOriginal,
          unitPriceUsd,
          costRealUsdSnapshot: costos[idx],
          profitUsd,
          marginPct,
        },
      });

      const remaining = product.quantity - item.quantity;
      await tx.product.update({
        where: { id: item.productId },
        data: {
          quantity: remaining,
          status: remaining <= 0 ? ProductStatus.VENDIDO : product.status,
        },
      });

      await tx.productHistory.create({
        data: {
          productId: item.productId,
          event: "VENDIDO",
          detail: `Cantidad ${item.quantity} a USD ${unitPriceUsd} (ganancia USD ${profitUsd}, margen ${marginPct}%)`,
        },
      });
    }

    return tx.sale.findUniqueOrThrow({ where: { id: sale.id }, include: { items: true } });
  });
}

/**
 * Anula una venta y libera la carta:
 * - Venta PENDIENTE (aún sin pagar): nunca se descontó stock, así que solo se
 *   libera la reserva (RESERVADO -> DISPONIBLE), sin tocar la cantidad.
 * - Venta PAGADA/CONFIRMADA: se devuelve la cantidad al inventario y, si
 *   estaba VENDIDO, vuelve a DISPONIBLE.
 * Si la compra de esa carta ya se había eliminado, la carta sale del
 * inventario; si no, su estado se recalcula desde la compra (ej: si todavía no
 * llegó, no queda "Disponible"). Queda registrado en el historial del producto.
 */
export async function cancelarVenta(tx: Prisma.TransactionClient, saleId: string, motivo?: string) {
  const sale = await tx.sale.findUniqueOrThrow({ where: { id: saleId } });
  const yaHabiaDescontado = sale.status !== "PENDIENTE"; // pagada/confirmada sí descontó stock
  const items = await tx.saleItem.findMany({ where: { saleId } });

  for (const item of items) {
    const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
    const liberar = product.status === ProductStatus.VENDIDO || product.status === ProductStatus.RESERVADO;
    await tx.product.update({
      where: { id: item.productId },
      data: {
        quantity: yaHabiaDescontado ? product.quantity + item.quantity : product.quantity,
        status: liberar ? ProductStatus.DISPONIBLE : product.status,
      },
    });
    // Si la carta había quedado VENDIDA (venta pagada), vuelve a "Llegado".
    await tx.purchaseItem.updateMany({
      where: { productId: item.productId, status: PurchaseItemStatus.VENDIDO },
      data: { status: PurchaseItemStatus.RECIBIDO_DEPOSITO },
    });
    const quien = sale.buyerName ? ` (comprador: ${sale.buyerName})` : "";
    await tx.productHistory.create({
      data: {
        productId: item.productId,
        event: "VENTA_CANCELADA",
        detail: motivo ? `${motivo}${quien}` : `Venta cancelada${quien}`,
      },
    });
  }

  await tx.saleItem.deleteMany({ where: { saleId } });
  await tx.sale.delete({ where: { id: saleId } });
  for (const productId of new Set(items.map((i) => i.productId))) {
    // Si su compra ya se había eliminado, la carta sale del inventario.
    if (!(await removeIfOrphan(tx, productId))) await syncProductFromPurchase(tx, productId);
  }
}

/**
 * Lo que queda congelado en una línea de venta: ganancia por unidad (precio -
 * costo real) y margen sobre el precio. Precio 0 = margen 0.
 */
export function gananciaDeVenta(unitPriceUsd: number, costRealUsd: number) {
  const profitUsd = round4(unitPriceUsd - costRealUsd);
  const marginPct = unitPriceUsd > 0 ? round2((profitUsd / unitPriceUsd) * 100) : 0;
  return { profitUsd, marginPct };
}

/**
 * Reparte un monto entre varias cartas en proporción a lo que costó cada una:
 * la que salió más cara se lleva más parte del precio de venta, así la
 * ganancia de cada carta queda realista. Sin costos (o todos en 0) se divide
 * por partes iguales.
 *
 * Trabaja con los 4 decimales que guarda la base, no con centavos: el precio
 * de una venta de una sola carta queda EXACTO como se cargó. Cuando son
 * varias, la última absorbe la diferencia, así la suma da exactamente el total
 * (un total que no se puede partir justo, como 10 entre 3, no se pierde).
 */
export function repartirProporcional(pesos: number[], total: number): number[] {
  if (pesos.length === 0) return [];
  if (pesos.length === 1) return [round4(total)];
  const suma = pesos.reduce((a, p) => a + (p > 0 ? p : 0), 0);
  const partes = pesos.map((peso) => {
    const parte = suma > 0 ? (total * (peso > 0 ? peso : 0)) / suma : total / pesos.length;
    return Math.floor(parte * 10000) / 10000;
  });
  const repartido = partes.reduce((a, p) => a + p, 0);
  partes[partes.length - 1] = round4(partes[partes.length - 1] + (total - repartido));
  return partes;
}

/**
 * Resuelve a quién se le vendió: el cliente elegido, uno que ya exista con
 * ese nombre, o uno nuevo creado al vuelo. A un cliente bloqueado no se le
 * puede reservar nada hasta desbloquearlo desde Clientes.
 */
export async function resolverCliente(
  tx: Prisma.TransactionClient,
  datos: { customerId?: string | null; buyerName?: string | null; buyerContact?: string | null }
) {
  const rechazarSiBloqueado = (c: { name: string; blocked: boolean }) => {
    if (c.blocked) {
      throw httpError(409, `${c.name} está bloqueado. Desbloquealo desde Clientes si querés venderle de nuevo.`);
    }
  };

  let customerId = datos.customerId ?? null;
  let name = datos.buyerName?.trim() || null;
  let contact = datos.buyerContact?.trim() || null;

  if (!customerId && name) {
    const existing = await tx.customer.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
    if (existing) {
      rechazarSiBloqueado(existing);
      customerId = existing.id;
      name = existing.name;
      if (!contact) contact = existing.contact ?? null;
      else if (contact !== existing.contact) {
        await tx.customer.update({ where: { id: existing.id }, data: { contact } });
      }
    } else {
      const creado = await tx.customer.create({ data: { name, contact } });
      customerId = creado.id;
    }
  } else if (customerId) {
    const c = await tx.customer.findUnique({ where: { id: customerId } });
    if (c) {
      rechazarSiBloqueado(c);
      name = c.name;
      if (!contact) contact = c.contact ?? null;
    }
  }

  return { customerId, name, contact };
}
