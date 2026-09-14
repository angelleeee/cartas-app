import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";

export const statsRouter = Router();

const r2 = (n: number) => Math.round(n * 100) / 100;
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

// Categorías de gasto que cuentan como "envíos".
const ENVIO_CATEGORIES = new Set(["ENVIO_CHINA_ARGENTINA", "ENVIO_DENTRO_CHINA", "COURIER"]);

/**
 * GET /stats?month=YYYY-MM&sport=NBA&months=12
 *
 * Devuelve todo lo necesario para la pantalla de estadísticas:
 *  - series: totales por mes (últimos N meses) para el gráfico
 *  - mes: detalle del mes seleccionado (compras, ventas, gastos, ganancia)
 *  - porCategoria: desglose por deporte del mes seleccionado
 *  - gastosPorCategoria: desglose de gastos por tipo del mes seleccionado
 *
 * Filtro por deporte:
 *  - compras/ventas/ganancia se filtran por product.sport
 *  - los gastos generales (envíos, etc.) solo se filtran si están atados a un
 *    producto de ese deporte; si no hay filtro, se cuentan todos (no personales)
 */
statsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const sport = (req.query.sport as string)?.trim() || null;
    const monthsBack = Math.min(Math.max(Number(req.query.months) || 12, 1), 36);
    const selMonth = (req.query.month as string) || monthKey(new Date());

    const [purchaseItems, saleItems, expenses] = await Promise.all([
      prisma.purchaseItem.findMany({
        select: {
          quantity: true,
          unitPriceUsd: true,
          unitPriceOriginal: true,
          purchase: { select: { date: true, currency: true } },
          product: { select: { sport: true } },
        },
      }),
      prisma.saleItem.findMany({
        select: {
          quantity: true,
          unitPriceUsd: true,
          unitPriceOriginal: true,
          profitUsd: true,
          sale: { select: { date: true, paidDate: true, status: true, currency: true } },
          product: { select: { sport: true } },
        },
      }),
      prisma.expense.findMany({
        where: { isPersonal: false },
        select: {
          amountUsd: true,
          amount: true,
          currency: true,
          category: true,
          date: true,
          product: { select: { sport: true } },
        },
      }),
    ]);

    const sportMatch = (s: string | null | undefined) =>
      !sport || (s ?? "").toLowerCase() === sport.toLowerCase();

    // Una venta cuenta como ingreso solo si NO está pendiente de pago, y se
    // imputa al mes en que efectivamente pagó (paidDate), no al de la seña.
    const salePaid = (si: (typeof saleItems)[number]) => si.sale.status !== "PENDIENTE";
    const saleDate = (si: (typeof saleItems)[number]) => si.sale.paidDate ?? si.sale.date;

    // ---- Lista de meses (claves) del período, más viejo primero ----
    const now = new Date();
    const monthList: string[] = [];
    for (let i = monthsBack - 1; i >= 0; i--) {
      monthList.push(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
    }

    type Bucket = { comprasUsd: number; comprasCny: number; ventasUsd: number; gananciaUsd: number; gastosUsd: number };
    const empty = (): Bucket => ({ comprasUsd: 0, comprasCny: 0, ventasUsd: 0, gananciaUsd: 0, gastosUsd: 0 });
    const buckets: Record<string, Bucket> = {};
    monthList.forEach((m) => (buckets[m] = empty()));
    const ensure = (m: string) => (buckets[m] ??= empty());

    for (const pi of purchaseItems) {
      if (!sportMatch(pi.product?.sport)) continue;
      const m = monthKey(pi.purchase.date);
      const b = ensure(m);
      b.comprasUsd += pi.quantity * Number(pi.unitPriceUsd);
      if (pi.purchase.currency === "CNY") b.comprasCny += pi.quantity * Number(pi.unitPriceOriginal);
    }
    for (const si of saleItems) {
      if (!salePaid(si) || !sportMatch(si.product?.sport)) continue;
      const b = ensure(monthKey(saleDate(si)));
      b.ventasUsd += si.quantity * Number(si.unitPriceUsd);
      b.gananciaUsd += Number(si.profitUsd);
    }
    for (const e of expenses) {
      // Si hay filtro de deporte, solo cuentan gastos atados a un producto de ese deporte.
      if (sport && !sportMatch(e.product?.sport)) continue;
      ensure(monthKey(e.date)).gastosUsd += Number(e.amountUsd);
    }

    const series = monthList.map((m) => {
      const b = buckets[m];
      return {
        month: m,
        comprasUsd: r2(b.comprasUsd),
        comprasCny: r2(b.comprasCny),
        ventasUsd: r2(b.ventasUsd),
        gananciaUsd: r2(b.gananciaUsd),
        gastosUsd: r2(b.gastosUsd),
        gananciaNetaUsd: r2(b.gananciaUsd - b.gastosUsd),
      };
    });

    const selB = buckets[selMonth] ?? empty();
    const mes = {
      month: selMonth,
      comprasUsd: r2(selB.comprasUsd),
      comprasCny: r2(selB.comprasCny),
      ventasUsd: r2(selB.ventasUsd),
      gastosUsd: r2(selB.gastosUsd),
      gananciaUsd: r2(selB.gananciaUsd),
      gananciaNetaUsd: r2(selB.gananciaUsd - selB.gastosUsd),
    };

    // ---- Desglose por deporte del mes seleccionado (ignora el filtro de sport
    // para poder comparar categorías entre sí) ----
    const catMap: Record<string, { comprasUsd: number; ventasUsd: number; gananciaUsd: number; unidadesCompradas: number; unidadesVendidas: number }> = {};
    const catEnsure = (s: string) =>
      (catMap[s] ??= { comprasUsd: 0, ventasUsd: 0, gananciaUsd: 0, unidadesCompradas: 0, unidadesVendidas: 0 });
    for (const pi of purchaseItems) {
      if (monthKey(pi.purchase.date) !== selMonth) continue;
      const c = catEnsure(pi.product?.sport || "Sin categoría");
      c.comprasUsd += pi.quantity * Number(pi.unitPriceUsd);
      c.unidadesCompradas += pi.quantity;
    }
    for (const si of saleItems) {
      if (!salePaid(si) || monthKey(saleDate(si)) !== selMonth) continue;
      const c = catEnsure(si.product?.sport || "Sin categoría");
      c.ventasUsd += si.quantity * Number(si.unitPriceUsd);
      c.gananciaUsd += Number(si.profitUsd);
      c.unidadesVendidas += si.quantity;
    }
    const porCategoria = Object.entries(catMap)
      .map(([sportName, v]) => ({
        sport: sportName,
        comprasUsd: r2(v.comprasUsd),
        ventasUsd: r2(v.ventasUsd),
        gananciaUsd: r2(v.gananciaUsd),
        unidadesCompradas: v.unidadesCompradas,
        unidadesVendidas: v.unidadesVendidas,
      }))
      .sort((a, b) => b.comprasUsd - a.comprasUsd);

    // ---- Desglose de gastos por tipo del mes seleccionado ----
    const expMap: Record<string, { usd: number; cny: number }> = {};
    let enviosUsd = 0;
    for (const e of expenses) {
      if (monthKey(e.date) !== selMonth) continue;
      if (sport && !sportMatch(e.product?.sport)) continue;
      const row = (expMap[e.category] ??= { usd: 0, cny: 0 });
      row.usd += Number(e.amountUsd);
      if (e.currency === "CNY") row.cny += Number(e.amount);
      if (ENVIO_CATEGORIES.has(e.category)) enviosUsd += Number(e.amountUsd);
    }
    const gastosPorCategoria = Object.entries(expMap)
      .map(([category, v]) => ({ category, usd: r2(v.usd), cny: r2(v.cny) }))
      .sort((a, b) => b.usd - a.usd);

    // ---- Por cobrar: ventas PENDIENTES de pago (running total, todas las
    // fechas). Agrupado por moneda del monto acordado para no mezclar. ----
    const cobrarMap: Record<string, { total: number; count: number }> = {};
    for (const si of saleItems) {
      if (si.sale.status !== "PENDIENTE") continue;
      const cur = si.sale.currency;
      const row = (cobrarMap[cur] ??= { total: 0, count: 0 });
      row.total += si.quantity * Number(si.unitPriceOriginal);
      row.count += 1;
    }
    const porCobrar = {
      byCurrency: Object.entries(cobrarMap).map(([currency, v]) => ({ currency, total: r2(v.total), count: v.count })),
      count: Object.values(cobrarMap).reduce((a, v) => a + v.count, 0),
    };

    res.json({
      filtro: { month: selMonth, sport },
      series,
      mes: { ...mes, enviosUsd: r2(enviosUsd) },
      porCategoria,
      gastosPorCategoria,
      porCobrar,
    });
  })
);
