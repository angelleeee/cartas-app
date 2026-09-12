import { prisma } from "../lib/prisma";
import { Currency, ProductStatus, SaleChannel } from "@prisma/client";
import { calcularCostoReal } from "./distribution.service";
import { toUsd, round2, round4 } from "./currency.service";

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
