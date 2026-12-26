import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { ProductStatus } from "../generated/prisma/client";
import { toUsd } from "../services/currency.service";
import { ENVIO_CATEGORIES } from "./stats.routes";
import { plataInmovilizada } from "../services/inmovilizado.service";
import { resumenDePendientes } from "../services/pendientes.service";

export const dashboardRouter = Router();

dashboardRouter.get(
  "/summary",
  asyncHandler(async (_req, res) => {
    // Las fechas se guardan a medianoche UTC del día elegido, así que el mes
    // se corta en UTC (con hora local, lo del día 1 quedaba afuera).
    const now = new Date();
    const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const [productosEnInventario, purchasesThisMonth, saleItems, expensesThisMonth, inmovilizado] = await Promise.all([
      prisma.product.count({ where: { status: { not: ProductStatus.VENDIDO } } }),
      prisma.purchase.findMany({
        where: { date: { gte: startOfMonth } },
        include: { items: { select: { quantity: true, unitPriceUsd: true } } },
      }),
      // Solo ventas cobradas, imputadas al mes en que se cobraron (igual que
      // en Estadísticas): una reserva todavía no es ingreso.
      prisma.saleItem.findMany({
        where: { sale: { status: { not: "PENDIENTE" } } },
        include: { sale: { select: { date: true, paidDate: true } } },
      }),
      prisma.expense.findMany({ where: { date: { gte: startOfMonth }, isPersonal: false } }),
      plataInmovilizada(),
    ]);

    const salesThisMonth = saleItems.filter((si) => (si.sale.paidDate ?? si.sale.date) >= startOfMonth);

    // Compras del mes = todo lo gastado en mercadería: las cartas (un lote sin
    // detalle cuenta por su precio total, aunque falten cargar cartas) + los
    // envíos. Cada envío se suma una sola vez, por su monto: lo que se repartió
    // entre las cartas no se vuelve a sumar.
    const cartasUsd = purchasesThisMonth.reduce(
      (acc, p) =>
        acc +
        (p.isLot
          ? toUsd(Number(p.lotTotalOriginal ?? 0), Number(p.exchangeRate), p.currency)
          : p.items.reduce((a, i) => a + i.quantity * Number(i.unitPriceUsd), 0)),
      0
    );
    const esEnvio = (e: (typeof expensesThisMonth)[number]) => ENVIO_CATEGORIES.has(e.category);
    const enviosUsd = expensesThisMonth.filter(esEnvio).reduce((a, e) => a + Number(e.amountUsd), 0);
    // Gastos del mes = los que no son envíos (esos ya están en Compras).
    const gastosUsd = expensesThisMonth.filter((e) => !esEnvio(e)).reduce((a, e) => a + Number(e.amountUsd), 0);

    const r2 = (n: number) => Math.round(n * 100) / 100;
    res.json({
      productosEnInventario,
      comprasDelMesUsd: r2(cartasUsd + enviosUsd),
      comprasCartasUsd: r2(cartasUsd),
      comprasEnviosUsd: r2(enviosUsd),
      ventasDelMesUsd: r2(salesThisMonth.reduce((a, i) => a + i.quantity * Number(i.unitPriceUsd), 0)),
      gananciaDelMesUsd: r2(salesThisMonth.reduce((a, i) => a + i.quantity * Number(i.profitUsd), 0)),
      gastosDelMesUsd: r2(gastosUsd),
      inmovilizado,
      ...(await resumenDePendientes()),
    });
  })
);

// GET /dashboard/rentabilidad?desde=&hasta=  -> por período (punto 11)
dashboardRouter.get(
  "/rentabilidad",
  asyncHandler(async (req, res) => {
    const { desde, hasta } = req.query as Record<string, string>;
    const range = {
      ...(desde ? { gte: new Date(desde) } : {}),
      ...(hasta ? { lte: new Date(hasta) } : {}),
    };

    const [purchaseItems, saleItems, expenses] = await Promise.all([
      prisma.purchaseItem.findMany({ where: { purchase: { date: range } } }),
      prisma.saleItem.findMany({ where: { sale: { date: range } } }),
      prisma.expense.findMany({ where: { date: range, isPersonal: false } }),
    ]);

    const compras = purchaseItems.reduce((a, i) => a + i.quantity * Number(i.unitPriceUsd), 0);
    const ventas = saleItems.reduce((a, i) => a + i.quantity * Number(i.unitPriceUsd), 0);
    const gastos = expenses.reduce((a, e) => a + Number(e.amountUsd), 0);
    const ganancia = saleItems.reduce((a, i) => a + i.quantity * Number(i.profitUsd), 0);

    res.json({
      periodo: { desde: desde ?? null, hasta: hasta ?? null },
      comprasUsd: Math.round(compras * 100) / 100,
      ventasUsd: Math.round(ventas * 100) / 100,
      gastosUsd: Math.round(gastos * 100) / 100,
      gananciaUsd: Math.round(ganancia * 100) / 100,
      dineroInvertidoUsd: Math.round((compras + gastos) * 100) / 100,
      dineroRecuperadoUsd: Math.round(ventas * 100) / 100,
    });
  })
);
