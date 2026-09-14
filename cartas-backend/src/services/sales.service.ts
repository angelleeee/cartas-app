import { prisma } from "../lib/prisma";
import { Currency, Prisma, ProductStatus, PurchaseItemStatus, SaleChannel } from "@prisma/client";
import { calcularCostoReal } from "./distribution.service";
import { toUsd, round2, round4 } from "./currency.service";
import { removeIfOrphan, syncProductFromPurchase } from "./inventory-sync.service";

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
  if (input.currency === "CNY") throw new Error("Las ventas solo pueden ser en USD o ARS.");
  // Sin tipo de cambio, un monto en pesos se tomaría como dólares.
  if (input.currency !== "USD" && !input.exchangeRate) {
    throw new Error("Falta el tipo de cambio para convertir el monto a USD.");
  }
  return prisma.$transaction(async (tx) => {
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

    for (const item of input.items) {
      const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
      if (product.quantity < item.quantity) {
        throw new Error(`Stock insuficiente para "${product.name}" (disponible: ${product.quantity})`);
      }

      const costo = await calcularCostoReal(item.productId);
      const unitPriceUsd = toUsd(item.unitPriceOriginal, input.exchangeRate ?? 1, input.currency);
      const profitUsd = round4(unitPriceUsd - costo.costoRealUnitarioUsd);
      const marginPct = unitPriceUsd > 0 ? round2((profitUsd / unitPriceUsd) * 100) : 0;

      await tx.saleItem.create({
        data: {
          saleId: sale.id,
          productId: item.productId,
          quantity: item.quantity,
          unitPriceOriginal: item.unitPriceOriginal,
          unitPriceUsd,
          costRealUsdSnapshot: costo.costoRealUnitarioUsd,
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
