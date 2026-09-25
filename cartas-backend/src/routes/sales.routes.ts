import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { cancelarVenta, crearVenta, repartirProporcional, resolverCliente } from "../services/sales.service";
import { bloquearCliente } from "../services/customers.service";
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

    // Las ventas se cobran en dólares o pesos; el yuan es solo para compras y envíos.
    if (currency === "CNY") throw httpError(400, "Las ventas solo pueden ser en USD o ARS.");

    const sale = await prisma.$transaction(async (tx) => {
      const costo = await calcularCostoReal(productId);

      // A quién se le vendió: el cliente elegido, uno que ya exista con ese
      // nombre, o uno nuevo. El nombre/contacto queda también en la venta
      // (snapshot) para mostrarlo al lado de la carta.
      const { customerId, name, contact } = await resolverCliente(tx, {
        customerId: bodyCustomerId,
        buyerName,
        buyerContact,
      });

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
      const items = await tx.saleItem.findMany({ where: { saleId: req.params.id }, orderBy: { id: "asc" } });
      // El costo se congela ACÁ, al cobrar, no al reservar: entre la reserva y
      // el pago puede haberse repartido el envío sobre la carta, y esa plata
      // también es costo. Después de cobrada ya no se recalcula.
      const costos = await Promise.all(items.map((i) => calcularCostoReal(i.productId)));
      // Una venta de una carta se lleva todo el monto; la de un lote lo
      // reparte entre sus cartas, en proporción a lo que costó cada una.
      const partes = repartirProporcional(
        costos.map((c) => c.costoRealUnitarioUsd),
        amountUsd
      );

      for (const [idx, item] of items.entries()) {
        const costRealUsd = costos[idx].costoRealUnitarioUsd;
        const parteUsd = partes[idx];
        const profitUsd = round4(parteUsd - costRealUsd);
        const marginPct = parteUsd > 0 ? round2((profitUsd / parteUsd) * 100) : 0;
        await tx.saleItem.update({
          where: { id: item.id },
          data: { unitPriceUsd: parteUsd, costRealUsdSnapshot: costRealUsd, profitUsd, marginPct },
        });
        const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
        const remaining = product.quantity - item.quantity;
        await tx.product.update({
          where: { id: item.productId },
          data: {
            quantity: Math.max(remaining, 0),
            // Solo queda VENDIDO si no sobró stock de esa carta.
            status: remaining <= 0 ? ProductStatus.VENDIDO : product.status,
          },
        });
        // El estado de la carta pasa automáticamente a VENDIDO al cobrar
        // (salvo que haya quedado stock de esa misma carta).
        if (remaining <= 0) {
          await tx.purchaseItem.updateMany({
            where: { productId: item.productId },
            data: { status: PurchaseItemStatus.VENDIDO },
          });
        }
        await tx.productHistory.create({
          data: {
            productId: item.productId,
            event: "VENDIDO",
            detail: `Cobrada: US$ ${parteUsd}${items.length > 1 ? ` (parte de US$ ${amountUsd} por ${items.length} cartas)` : ""} (ganancia US$ ${profitUsd})`,
          },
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

/**
 * POST /sales/lot -> vender un lote entero en una sola venta: todas sus cartas
 * disponibles se van juntas al mismo comprador por un precio total. El precio
 * se reparte entre ellas en proporción a lo que costó cada una, así la
 * ganancia por carta queda realista.
 *
 * Igual que la venta suelta, queda PENDIENTE de pago (todavía no es ingreso) y
 * las cartas quedan RESERVADAS hasta cobrarla.
 * body: { purchaseId, customerId?, buyerName?, buyerContact?, amountOriginal, currency, date? }
 */
salesRouter.post(
  "/lot",
  asyncHandler(async (req, res) => {
    const { purchaseId, customerId: bodyCustomerId, buyerName, buyerContact, amountOriginal, currency, date } =
      req.body as {
        purchaseId: string;
        customerId?: string;
        buyerName?: string;
        buyerContact?: string;
        amountOriginal: number;
        currency: Currency;
        date?: string;
      };

    if (currency === "CNY") throw httpError(400, "Las ventas solo pueden ser en USD o ARS.");
    if (!(Number(amountOriginal) > 0)) throw httpError(400, "Cargá el precio de venta del lote.");

    const sale = await prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.findUniqueOrThrow({
        where: { id: purchaseId },
        include: {
          items: {
            orderBy: { id: "asc" },
            include: { product: { select: { id: true, quantity: true, name: true, player: true, saleItems: { select: { id: true } } } } },
          },
        },
      });
      if (!purchase.isLot) throw httpError(400, "Esta compra no es un lote.");

      // Solo las cartas que siguen libres: las ya reservadas o vendidas sueltas
      // no se pueden volver a vender con el lote.
      const disponibles = purchase.items.filter((i) => i.product.saleItems.length === 0 && i.product.quantity > 0);
      if (disponibles.length === 0) {
        throw httpError(400, "Este lote no tiene cartas disponibles para vender.");
      }

      const { customerId, name, contact } = await resolverCliente(tx, {
        customerId: bodyCustomerId,
        buyerName,
        buyerContact,
      });

      const costos = await Promise.all(disponibles.map((i) => calcularCostoReal(i.productId)));
      const partes = repartirProporcional(
        costos.map((c) => c.costoRealUnitarioUsd),
        Number(amountOriginal)
      );

      const created = await tx.sale.create({
        data: {
          date: date ? new Date(date) : new Date(),
          customerId,
          buyerName: name,
          buyerContact: contact,
          currency,
          channel: SaleChannel.WHATSAPP,
          status: "PENDIENTE",
          notes: `Lote${purchase.lotName ? ` «${purchase.lotName}»` : ""}: ${disponibles.length} carta(s)`,
          items: {
            create: disponibles.map((item, idx) => ({
              productId: item.productId,
              quantity: 1,
              unitPriceOriginal: partes[idx],
              unitPriceUsd: 0, // se completa al cobrar
              costRealUsdSnapshot: costos[idx].costoRealUnitarioUsd,
              profitUsd: 0,
              marginPct: 0,
            })),
          },
        },
        include: { items: true },
      });

      for (const item of disponibles) {
        await tx.product.update({ where: { id: item.productId }, data: { status: ProductStatus.RESERVADO } });
        await tx.productHistory.create({
          data: {
            productId: item.productId,
            event: "RESERVADO",
            detail: `Vendida con el lote${purchase.lotName ? ` «${purchase.lotName}»` : ""} a ${name ?? "un comprador"} (pendiente de pago)`,
          },
        });
      }

      return { ...created, cartas: disponibles.length };
    });

    res.status(201).json(sale);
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
// Sirve para cuando el comprador cancela la compra. Queda en el historial.
salesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.$transaction((tx) => cancelarVenta(tx, req.params.id));
    res.status(204).send();
  })
);

/**
 * POST /sales/:id/block-buyer -> "este comprador no cumplió": bloquea al
 * cliente de esta venta y da de baja TODAS sus reservas pendientes (las cartas
 * vuelven a estar disponibles). Sus ventas ya cobradas quedan intactas.
 * Si la venta se había anotado sin cliente asociado, se crea/vincula uno con
 * el nombre del comprador para poder marcarlo como bloqueado.
 */
salesRouter.post(
  "/:id/block-buyer",
  asyncHandler(async (req, res) => {
    const resultado = await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findUniqueOrThrow({ where: { id: req.params.id } });

      let customerId = sale.customerId;
      if (!customerId) {
        const name = sale.buyerName?.trim();
        if (!name) throw httpError(400, "Esta venta no tiene un comprador anotado, no hay a quién bloquear.");
        const existing = await tx.customer.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
        const customer = existing ?? (await tx.customer.create({ data: { name, contact: sale.buyerContact } }));
        customerId = customer.id;
        await tx.sale.update({ where: { id: sale.id }, data: { customerId } });
      }

      return bloquearCliente(tx, customerId);
    });

    res.json({ blocked: true, ...resultado });
  })
);
