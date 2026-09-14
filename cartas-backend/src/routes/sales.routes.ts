import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { crearVenta } from "../services/sales.service";
import { calcularCostoReal } from "../services/distribution.service";
import { round2, round4 } from "../services/currency.service";
import { ProductStatus, Currency, SaleChannel, PurchaseItemStatus } from "@prisma/client";

export const salesRouter = Router();

/**
 * POST /sales/quick -> "Se la vendí a alguien": anota comprador + monto
 * acordado y deja la venta PENDIENTE de pago. Todavía NO cuenta como ingreso
 * (unitPriceUsd = 0 hasta que pague). La carta queda RESERVADA.
 * body: { productId, buyerName, buyerContact?, amountOriginal, currency, date? }
 */
salesRouter.post(
  "/quick",
  asyncHandler(async (req, res) => {
    const { productId, customerId: bodyCustomerId, buyerName, buyerContact, amountOriginal, currency, date } = req.body as {
      productId: string;
      customerId?: string;
      buyerName?: string;
      buyerContact?: string;
      amountOriginal: number;
      currency: Currency;
      date?: string;
    };

    const sale = await prisma.$transaction(async (tx) => {
      const costo = await calcularCostoReal(productId);

      // Resolver el cliente: usar el elegido, buscar uno con ese nombre, o
      // crearlo al vuelo si no existe. Se guarda también el nombre/contacto
      // en la venta (snapshot) para mostrarlo al lado de la carta.
      let customerId = bodyCustomerId ?? null;
      let name = buyerName?.trim() || null;
      let contact = buyerContact?.trim() || null;
      if (!customerId && name) {
        const existing = await tx.customer.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
        if (existing) {
          customerId = existing.id;
          name = existing.name;
          if (!contact) contact = existing.contact ?? null;
          else if (contact !== existing.contact) {
            await tx.customer.update({ where: { id: existing.id }, data: { contact } });
          }
        } else {
          const createdCustomer = await tx.customer.create({ data: { name, contact } });
          customerId = createdCustomer.id;
        }
      } else if (customerId) {
        const c = await tx.customer.findUnique({ where: { id: customerId } });
        if (c) {
          name = c.name;
          if (!contact) contact = c.contact ?? null;
        }
      }

      const created = await tx.sale.create({
        data: {
          date: date ? new Date(date) : new Date(),
          customerId,
          buyerName: name,
          buyerContact: contact,
          currency,
          channel: SaleChannel.WHATSAPP,
          status: "PENDIENTE",
          items: {
            create: {
              productId,
              quantity: 1,
              unitPriceOriginal: amountOriginal,
              unitPriceUsd: 0, // se completa al cobrar
              costRealUsdSnapshot: costo.costoRealUnitarioUsd,
              profitUsd: 0,
              marginPct: 0,
            },
          },
        },
        include: { items: true },
      });
      await tx.product.update({ where: { id: productId }, data: { status: ProductStatus.RESERVADO } });
      await tx.productHistory.create({
        data: { productId, event: "RESERVADO", detail: `Vendida a ${buyerName} (pendiente de pago)` },
      });
      return created;
    });

    res.status(201).json(sale);
  })
);

/**
 * PUT /sales/:id/pay -> "Me pagó": registra el monto recibido en USD, calcula
 * la ganancia (USD − costo real) y marca la venta PAGADO. Recién acá cuenta
 * como ingreso. La carta pasa a VENDIDO.
 * body: { amountUsd, paidDate? }
 */
salesRouter.put(
  "/:id/pay",
  asyncHandler(async (req, res) => {
    const { amountUsd, paidDate } = req.body as { amountUsd: number; paidDate?: string };

    const sale = await prisma.$transaction(async (tx) => {
      const items = await tx.saleItem.findMany({ where: { saleId: req.params.id } });
      // Ventas rápidas son de 1 carta: el monto USD aplica a ese ítem.
      for (const item of items) {
        const profitUsd = round4(amountUsd - Number(item.costRealUsdSnapshot));
        const marginPct = amountUsd > 0 ? round2((profitUsd / amountUsd) * 100) : 0;
        await tx.saleItem.update({
          where: { id: item.id },
          data: { unitPriceUsd: amountUsd, profitUsd, marginPct },
        });
        const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
        const remaining = product.quantity - item.quantity;
        await tx.product.update({
          where: { id: item.productId },
          data: { quantity: Math.max(remaining, 0), status: ProductStatus.VENDIDO },
        });
        // El estado de la carta pasa automáticamente a VENDIDO al cobrar.
        await tx.purchaseItem.updateMany({
          where: { productId: item.productId },
          data: { status: PurchaseItemStatus.VENDIDO },
        });
        await tx.productHistory.create({
          data: { productId: item.productId, event: "VENDIDO", detail: `Cobrada: US$ ${amountUsd} (ganancia US$ ${profitUsd})` },
        });
      }
      return tx.sale.update({
        where: { id: req.params.id },
        data: { status: "PAGADO", paidDate: paidDate ? new Date(paidDate) : new Date() },
        include: { items: true },
      });
    });

    res.json(sale);
  })
);

salesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { channel, customerId } = req.query as Record<string, string>;
    res.json(
      await prisma.sale.findMany({
        where: { ...(channel ? { channel: channel as any } : {}), ...(customerId ? { customerId } : {}) },
        include: { items: { include: { product: true } }, customer: true },
        orderBy: { date: "desc" },
      })
    );
  })
);

// POST /sales -> ver CrearVentaInput en sales.service.ts
salesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = req.body;
    const sale = await crearVenta({ ...body, date: new Date(body.date) });
    res.status(201).json(sale);
  })
);

// DELETE /sales/:id -> cancela/anula la venta y libera la carta.
// - Venta PENDIENTE (aún sin pagar): nunca se descontó stock, así que solo
//   se libera la reserva (RESERVADO -> DISPONIBLE), sin tocar la cantidad.
// - Venta PAGADA/CONFIRMADA: se devuelve la cantidad al inventario y, si
//   estaba VENDIDO, vuelve a DISPONIBLE.
// Sirve para cuando el comprador cancela la compra. Queda en el historial.
salesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findUniqueOrThrow({ where: { id: req.params.id } });
      const yaHabiaDescontado = sale.status !== "PENDIENTE"; // pagada/confirmada sí descontó stock
      const items = await tx.saleItem.findMany({ where: { saleId: req.params.id } });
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
        await tx.productHistory.create({
          data: {
            productId: item.productId,
            event: "VENTA_CANCELADA",
            detail: sale.buyerName ? `Cancelada (comprador: ${sale.buyerName})` : "Venta cancelada",
          },
        });
      }
      await tx.saleItem.deleteMany({ where: { saleId: req.params.id } });
      await tx.sale.delete({ where: { id: req.params.id } });
    });
    res.status(204).send();
  })
);
