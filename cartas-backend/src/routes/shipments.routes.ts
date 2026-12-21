import { Router } from "express";
import { Prisma, ShipmentStatus } from "../generated/prisma/client";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { distributeShipmentCost } from "../services/distribution.service";
import { round4 } from "../services/currency.service";
import { divisorLote } from "../services/lots.service";
import { ES_MARITIMO, costoCompraUsd, repartirEnvioMaritimo } from "../services/maritimo.service";

export const shipmentsRouter = Router();

/**
 * Envíos marítimos: cada barco es como un pedido o una tanda. Junta las
 * compras que viajan en él y sus gastos (flete, embalaje, aduana...). Los
 * gastos se reparten entre todas las cartas del barco, así el costo real de
 * cada carta (y la ganancia al venderla) ya incluye su parte del envío.
 */

const compraInclude = {
  seller: { select: { id: true, name: true } },
  items: {
    include: {
      product: {
        select: {
          id: true,
          name: true,
          player: true,
          sport: true,
          set: true,
          insertName: true,
          parallel: true,
          status: true,
          saleItems: { select: { quantity: true, unitPriceUsd: true, sale: { select: { status: true } } } },
          expenseDistributions: { select: { assignedCostUsd: true, expense: { select: { shipmentId: true } } } },
          distributions: { select: { assignedCostUsd: true } },
        },
      },
    },
  },
} satisfies Prisma.PurchaseInclude;

type Compra = Prisma.PurchaseGetPayload<{ include: typeof compraInclude }>;
type Gasto = { amountUsd: Prisma.Decimal; isPersonal: boolean };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Cada carta del barco con lo que costó, lo que le tocó de envío y lo que se vendió. */
function detalleDeCompra(p: Compra, shipmentId: string) {
  const items = p.items.map((i) => {
    const dists = i.product.expenseDistributions;
    const envioTotal =
      dists.reduce((a, d) => a + Number(d.assignedCostUsd), 0) +
      i.product.distributions.reduce((a, d) => a + Number(d.assignedCostUsd), 0);
    const barcoTotal = dists
      .filter((d) => d.expense.shipmentId === shipmentId)
      .reduce((a, d) => a + Number(d.assignedCostUsd), 0);
    const compraUnit = Number(i.unitPriceUsd);
    const costoUnit = compraUnit + envioTotal / i.quantity;
    // Ventas cobradas (las pendientes todavía no son plata).
    const cobradas = i.product.saleItems.filter((s) => s.sale.status !== "PENDIENTE");
    const vendidas = cobradas.reduce((a, s) => a + s.quantity, 0);
    const vendidoUsd = cobradas.reduce((a, s) => a + s.quantity * Number(s.unitPriceUsd), 0);
    const reservadas = i.product.saleItems.filter((s) => s.sale.status === "PENDIENTE").length > 0;
    return {
      itemId: i.id,
      productId: i.productId,
      name: i.product.name,
      player: i.product.player,
      sport: i.product.sport,
      set: i.product.set,
      insertName: i.product.insertName,
      parallel: i.product.parallel,
      quantity: i.quantity,
      compraUsd: round4(compraUnit),
      barcoUsd: round4(barcoTotal / i.quantity),
      costoRealUsd: round4(costoUnit),
      vendidas,
      reservada: reservadas,
      vendidoUsd: round4(vendidoUsd),
      gananciaUsd: vendidas > 0 ? round4(vendidoUsd - costoUnit * vendidas) : null,
    };
  });
  const cargadas = p.items.reduce((a, i) => a + i.quantity, 0);
  return {
    id: p.id,
    date: p.date,
    seller: p.seller,
    currency: p.currency,
    isLot: p.isLot,
    lotName: p.lotName,
    // Cuántas cartas cuenta la compra en el reparto del barco.
    cartas: p.isLot ? divisorLote(cargadas, p.lotQuantity) : cargadas,
    cargadas,
    costoUsd: round4(costoCompraUsd(p)),
    items,
  };
}

/** Números del barco: cuánto se invirtió (compras + gastos) y cuánto volvió. */
function resumen(compras: ReturnType<typeof detalleDeCompra>[], gastos: Gasto[]) {
  const items = compras.flatMap((c) => c.items);
  const cartas = compras.reduce((a, c) => a + c.cartas, 0);
  const comprasUsd = compras.reduce((a, c) => a + c.costoUsd, 0);
  const gastosUsd = gastos.filter((g) => !g.isPersonal).reduce((a, g) => a + Number(g.amountUsd), 0);
  const vendidoUsd = items.reduce((a, i) => a + i.vendidoUsd, 0);
  const gananciaVendidasUsd = items.reduce((a, i) => a + (i.gananciaUsd ?? 0), 0);
  return {
    compras: compras.length,
    cartas,
    cartasVendidas: items.reduce((a, i) => a + i.vendidas, 0),
    comprasUsd: r2(comprasUsd),
    gastosUsd: r2(gastosUsd),
    invertidoUsd: r2(comprasUsd + gastosUsd),
    gastoPorCartaUsd: cartas > 0 ? r2(gastosUsd / cartas) : 0,
    vendidoUsd: r2(vendidoUsd),
    // Ganancia de lo ya vendido: precio de venta − costo real (con el barco).
    gananciaVendidasUsd: r2(gananciaVendidasUsd),
    // Cuánto falta recuperar del barco: negativo hasta que se vende lo invertido.
    resultadoUsd: r2(vendidoUsd - comprasUsd - gastosUsd),
  };
}

async function envioOr404(id: string) {
  const envio = await prisma.shipment.findFirst({ where: { id, ...ES_MARITIMO } });
  if (!envio) throw httpError(404, "El envío marítimo no existe.");
  return envio;
}

// GET /shipments -> los envíos marítimos con su resumen.
shipmentsRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const envios = await prisma.shipment.findMany({
      where: ES_MARITIMO,
      include: {
        purchases: { include: compraInclude },
        expenses: { select: { amountUsd: true, isPersonal: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(
      envios.map(({ purchases, expenses, ...e }) => ({
        ...e,
        resumen: resumen(
          purchases.map((p) => detalleDeCompra(p, e.id)),
          expenses
        ),
      }))
    );
  })
);

// GET /shipments/:id -> el barco con sus compras, cartas y gastos.
shipmentsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    await envioOr404(req.params.id);
    const envio = await prisma.shipment.findUniqueOrThrow({
      where: { id: req.params.id },
      include: {
        purchases: { include: compraInclude, orderBy: { date: "asc" } },
        expenses: {
          include: {
            extras: {
              select: { id: true, description: true, amount: true, currency: true },
              orderBy: { createdAt: "asc" },
            },
          },
          orderBy: { date: "asc" },
        },
      },
    });
    const { purchases, expenses, ...rest } = envio;
    const compras = purchases.map((p) => detalleDeCompra(p, envio.id));
    res.json({ ...rest, compras, gastos: expenses, resumen: resumen(compras, expenses) });
  })
);

/**
 * GET /shipments/:id/candidates?month=YYYY-MM
 * Compras que todavía no están en ningún envío marítimo, para sumarlas al
 * barco. Sin mes: las de los últimos 90 días.
 */
shipmentsRouter.get(
  "/:id/candidates",
  asyncHandler(async (req, res) => {
    await envioOr404(req.params.id);
    const month = String(req.query.month ?? "");
    const m = /^(\d{4})-(\d{2})$/.exec(month);
    const date = m
      ? { gte: new Date(Date.UTC(+m[1], +m[2] - 1, 1)), lt: new Date(Date.UTC(+m[1], +m[2], 1)) }
      : { gte: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) };
    const compras = await prisma.purchase.findMany({
      where: { shipmentId: null, date },
      include: {
        seller: { select: { name: true } },
        items: { select: { quantity: true, unitPriceUsd: true, product: { select: { name: true, player: true } } } },
      },
      orderBy: { date: "desc" },
    });
    res.json(
      compras.map((p) => {
        const cargadas = p.items.reduce((a, i) => a + i.quantity, 0);
        return {
          id: p.id,
          date: p.date,
          seller: p.seller.name,
          isLot: p.isLot,
          lotName: p.lotName,
          cartas: p.isLot ? divisorLote(cargadas, p.lotQuantity) : cargadas,
          costoUsd: round4(costoCompraUsd(p)),
          nombres: p.items.map((i) => i.product.player || i.product.name),
        };
      })
    );
  })
);

// POST /shipments  { name, departureDate?, notes? } -> nuevo envío marítimo.
shipmentsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { name, departureDate, notes } = req.body as { name?: string; departureDate?: string; notes?: string };
    if (!name?.trim()) throw httpError(400, "Poné un nombre para el envío (ej: Barco octubre).");
    const envio = await prisma.shipment.create({
      data: {
        ...ES_MARITIMO,
        name: name.trim(),
        departureDate: departureDate ? new Date(departureDate) : null,
        notes: notes?.trim() || null,
        autoDistribute: false,
      },
    });
    res.status(201).json(envio);
  })
);

// PUT /shipments/:id  { name?, status?, departureDate?, arrivalDate?, trackingNumber?, notes? }
shipmentsRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    await envioOr404(req.params.id);
    const { name, status, departureDate, arrivalDate, trackingNumber, notes } = req.body as Record<
      string,
      string | null | undefined
    >;
    if (name !== undefined && !name?.trim()) throw httpError(400, "El envío necesita un nombre.");
    if (status && !Object.values(ShipmentStatus).includes(status as ShipmentStatus)) {
      throw httpError(400, "Estado inválido.");
    }
    const fecha = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);
    const texto = (v: string | null | undefined) => (v === undefined ? undefined : v?.trim() || null);
    const envio = await prisma.shipment.update({
      where: { id: req.params.id },
      data: {
        name: name?.trim() || undefined,
        status: (status as ShipmentStatus) || undefined,
        departureDate: fecha(departureDate),
        arrivalDate: fecha(arrivalDate),
        trackingNumber: texto(trackingNumber),
        notes: texto(notes),
      },
    });
    res.json(envio);
  })
);

/**
 * POST /shipments/:id/purchases  { purchaseIds }
 * Suma compras al barco. Si alguna estaba en otro envío marítimo, se mueve y
 * los dos envíos se vuelven a repartir.
 */
shipmentsRouter.post(
  "/:id/purchases",
  asyncHandler(async (req, res) => {
    await envioOr404(req.params.id);
    const { purchaseIds } = req.body as { purchaseIds?: string[] };
    if (!Array.isArray(purchaseIds) || purchaseIds.length === 0) throw httpError(400, "Elegí al menos una compra.");

    await prisma.$transaction(async (tx) => {
      const antes = await tx.purchase.findMany({
        where: { id: { in: purchaseIds } },
        select: { shipmentId: true },
      });
      await tx.purchase.updateMany({ where: { id: { in: purchaseIds } }, data: { shipmentId: req.params.id } });
      const envios = new Set([req.params.id, ...antes.map((p) => p.shipmentId)]);
      for (const id of envios) if (id) await repartirEnvioMaritimo(tx, id);
    });
    res.status(204).send();
  })
);

// DELETE /shipments/:id/purchases/:purchaseId -> saca la compra del barco.
shipmentsRouter.delete(
  "/:id/purchases/:purchaseId",
  asyncHandler(async (req, res) => {
    await prisma.$transaction(async (tx) => {
      const { count } = await tx.purchase.updateMany({
        where: { id: req.params.purchaseId, shipmentId: req.params.id },
        data: { shipmentId: null },
      });
      if (count === 0) throw httpError(404, "Esa compra no está en este envío.");
      // Sus cartas dejan de llevar parte de los gastos del barco.
      const items = await tx.purchaseItem.findMany({
        where: { purchaseId: req.params.purchaseId },
        select: { productId: true },
      });
      await tx.expenseDistribution.deleteMany({
        where: { productId: { in: items.map((i) => i.productId) }, expense: { shipmentId: req.params.id } },
      });
      await repartirEnvioMaritimo(tx, req.params.id);
    });
    res.status(204).send();
  })
);

/**
 * DELETE /shipments/:id -> borra el envío. Sus compras quedan sin barco (no
 * se borran). Si tiene gastos no se puede: hay que borrarlos o pasarlos a
 * otro envío primero, para no perder plata registrada sin querer.
 */
shipmentsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await envioOr404(req.params.id);
    const gastos = await prisma.expense.count({ where: { shipmentId: req.params.id } });
    if (gastos > 0) {
      throw httpError(409, `El envío tiene ${gastos} gasto(s). Borralos o sacalos del envío antes de eliminarlo.`);
    }
    await prisma.$transaction(async (tx) => {
      await tx.purchase.updateMany({ where: { shipmentId: req.params.id }, data: { shipmentId: null } });
      await tx.shipmentDistribution.deleteMany({ where: { shipmentId: req.params.id } });
      await tx.order.updateMany({ where: { shipmentId: req.params.id }, data: { shipmentId: null } });
      await tx.shipment.delete({ where: { id: req.params.id } });
    });
    res.status(204).send();
  })
);

// POST /shipments/:id/distribute  { force?, method?, manualAssignments? }
// Reparto viejo, por pedidos (Order). Los envíos marítimos no lo usan.
shipmentsRouter.post(
  "/:id/distribute",
  asyncHandler(async (req, res) => {
    const result = await distributeShipmentCost(req.params.id, req.body ?? {});
    res.json(result);
  })
);
