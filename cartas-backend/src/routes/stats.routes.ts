import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { toUsd } from "../services/currency.service";

export const statsRouter = Router();

const r2 = (n: number) => Math.round(n * 100) / 100;
// Las fechas se guardan a medianoche UTC del día elegido, así que el mes se
// calcula en UTC: con getMonth() local, una compra del día 1 se iría al mes
// anterior en Argentina (UTC-3).
const monthKey = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

// Categorías de gasto que cuentan como "envíos" (incluye las heredadas).
export const ENVIO_CATEGORIES = new Set<string>([
  "CARDHOBBY",
  "PAGINA_AMARILLA",
  "ENVIO_MARITIMO",
  "ENVIO_DEPOSITO_COURIER",
  "ENVIO_CHINA_ARGENTINA",
  "ENVIO_DENTRO_CHINA",
  "COURIER",
]);

/**
 * GET /stats?month=YYYY-MM&sport=NBA&months=12&vista=compra|caja
 *
 * Vistas (a qué mes va cada cosa):
 *  - compra (por defecto): como "por pedido". Las ventas, su ganancia y lo
 *    repartido de cada gasto entre las cartas van al mes en que se COMPRÓ la
 *    carta. Lo que no está repartido (envíos grandes, etc.) va al mes del gasto.
 *  - caja: cada cosa en el mes en que pasó (venta cuando se cobró, gasto
 *    cuando se pagó).
 *
 * Devuelve todo lo necesario para la pantalla de estadísticas:
 *  - series: totales por mes (últimos N meses) para el gráfico
 *  - mes: detalle del mes seleccionado (compras, ventas, gastos, ganancia)
 *  - porCategoria: desglose por deporte del mes seleccionado
 *  - gastosPorCategoria: desglose de gastos por categoría del mes seleccionado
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
    const vista = req.query.vista === "caja" ? "caja" : "compra";

    const [purchaseItems, saleItems, expenses, lotes] = await Promise.all([
      prisma.purchaseItem.findMany({
        select: {
          productId: true,
          quantity: true,
          unitPriceUsd: true,
          unitPriceOriginal: true,
          purchase: { select: { date: true, currency: true } },
          product: { select: { sport: true } },
        },
      }),
      prisma.saleItem.findMany({
        select: {
          productId: true,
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
          productId: true,
          product: { select: { sport: true } },
          // Parte del gasto ya repartida sobre cartas: entra en el costo real
          // de cada carta, así que NO se puede volver a restar en la ganancia.
          distributions: { select: { productId: true, assignedCostUsd: true } },
        },
      }),
      prisma.purchase.findMany({
        where: { isLot: true },
        select: {
          date: true,
          currency: true,
          exchangeRate: true,
          lotTotalOriginal: true,
          items: { select: { quantity: true, unitPriceOriginal: true } },
        },
      }),
    ]);

    const sportMatch = (s: string | null | undefined) =>
      !sport || (s ?? "").toLowerCase() === sport.toLowerCase();

    // Una venta cuenta como ingreso solo si NO está pendiente de pago, y se
    // imputa al mes en que efectivamente pagó (paidDate), no al de la seña.
    const salePaid = (si: (typeof saleItems)[number]) => si.sale.status !== "PENDIENTE";
    const saleDate = (si: (typeof saleItems)[number]) => si.sale.paidDate ?? si.sale.date;

    // Mes de compra de cada carta (si se compró más de una vez, la primera).
    const compraDe = new Map<string, Date>();
    for (const pi of purchaseItems) {
      const prev = compraDe.get(pi.productId);
      if (!prev || pi.purchase.date < prev) compraDe.set(pi.productId, pi.purchase.date);
    }
    // En la vista "compra" una venta va al mes en que se compró la carta; si
    // la carta no tiene compra cargada, al mes en que se cobró.
    const saleMonth = (si: (typeof saleItems)[number]) => {
      const compra = vista === "compra" ? compraDe.get(si.productId) : undefined;
      return monthKey(compra ?? saleDate(si));
    };

    // Cuánto de un gasto ya está dentro del costo real de las cartas: lo que se
    // repartió entre ellas, o todo el gasto si está atado a una carta.
    const imputadoUsd = (e: (typeof expenses)[number]) => {
      const repartido = e.distributions.reduce((acc, d) => acc + Number(d.assignedCostUsd), 0);
      return e.productId ? Number(e.amountUsd) : Math.min(repartido, Number(e.amountUsd));
    };

    // Parte un gasto en los meses a los que va. En la vista "caja" va entero al
    // mes del gasto. En la vista "compra", lo atado a una carta o repartido
    // entre cartas va al mes de compra de cada carta, y el resto al del gasto.
    type Parte = { month: string; usd: number; imputadoUsd: number };
    const partesDe = (e: (typeof expenses)[number]): Parte[] => {
      const total = Number(e.amountUsd);
      const mesGasto = monthKey(e.date);
      if (vista === "caja") return [{ month: mesGasto, usd: total, imputadoUsd: imputadoUsd(e) }];
      const mesDe = (productId: string) => {
        const compra = compraDe.get(productId);
        return compra ? monthKey(compra) : mesGasto;
      };
      if (e.productId) return [{ month: mesDe(e.productId), usd: total, imputadoUsd: total }];
      const partes: Parte[] = [];
      let resto = total;
      for (const d of e.distributions) {
        const usd = Math.min(Number(d.assignedCostUsd), resto);
        if (usd <= 0) continue;
        partes.push({ month: mesDe(d.productId), usd, imputadoUsd: usd });
        resto -= usd;
      }
      if (resto > 0) partes.push({ month: mesGasto, usd: resto, imputadoUsd: 0 });
      return partes;
    };

    // ---- Lista de meses (claves) del período, más viejo primero ----
    const now = new Date();
    const monthList: string[] = [];
    for (let i = monthsBack - 1; i >= 0; i--) {
      monthList.push(monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
    }

    type Bucket = {
      comprasUsd: number;
      comprasCny: number;
      ventasUsd: number;
      gananciaUsd: number;
      gastosUsd: number;
      // Gastos que ya están dentro del costo real de las cartas (envío
      // repartido o gasto atado a una carta).
      gastosImputadosUsd: number;
    };
    const empty = (): Bucket => ({
      comprasUsd: 0,
      comprasCny: 0,
      ventasUsd: 0,
      gananciaUsd: 0,
      gastosUsd: 0,
      gastosImputadosUsd: 0,
    });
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
    // Lotes sin detalle con cartas por cargar: la parte del precio que todavía
    // no está en ninguna carta también es compra (no tiene categoría todavía).
    if (!sport) {
      for (const l of lotes) {
        const asignado = l.items.reduce((acc, i) => acc + i.quantity * Number(i.unitPriceOriginal), 0);
        const resto = Math.max(Number(l.lotTotalOriginal ?? 0) - asignado, 0);
        if (resto <= 0) continue;
        const b = ensure(monthKey(l.date));
        b.comprasUsd += toUsd(resto, Number(l.exchangeRate), l.currency);
        if (l.currency === "CNY") b.comprasCny += resto;
      }
    }
    for (const si of saleItems) {
      if (!salePaid(si) || !sportMatch(si.product?.sport)) continue;
      const b = ensure(saleMonth(si));
      b.ventasUsd += si.quantity * Number(si.unitPriceUsd);
      b.gananciaUsd += si.quantity * Number(si.profitUsd);
    }

    for (const e of expenses) {
      // Si hay filtro de deporte, solo cuentan gastos atados a un producto de ese deporte.
      if (sport && !sportMatch(e.product?.sport)) continue;
      for (const p of partesDe(e)) {
        const b = ensure(p.month);
        b.gastosUsd += p.usd;
        b.gastosImputadosUsd += p.imputadoUsd;
      }
    }

    // Gasto total del mes = compras (cartas y lotes) + todos los gastos
    // (envíos y otros). Cada envío se cuenta una vez, por su monto: lo que se
    // repartió entre las cartas no se vuelve a sumar.
    // Ganancia neta = ventas del mes − gasto total del mes.
    const gastoTotal = (b: Bucket) => b.comprasUsd + b.gastosUsd;

    const series = monthList.map((m) => {
      const b = buckets[m];
      return {
        month: m,
        comprasUsd: r2(b.comprasUsd),
        comprasCny: r2(b.comprasCny),
        ventasUsd: r2(b.ventasUsd),
        gananciaUsd: r2(b.gananciaUsd),
        gastosUsd: r2(b.gastosUsd),
        gastoTotalUsd: r2(gastoTotal(b)),
        gananciaNetaUsd: r2(b.ventasUsd - gastoTotal(b)),
      };
    });

    const selB = buckets[selMonth] ?? empty();
    const mes = {
      month: selMonth,
      comprasUsd: r2(selB.comprasUsd),
      comprasCny: r2(selB.comprasCny),
      ventasUsd: r2(selB.ventasUsd),
      gastosUsd: r2(selB.gastosUsd),
      gastosImputadosUsd: r2(selB.gastosImputadosUsd),
      gananciaUsd: r2(selB.gananciaUsd),
      gastoTotalUsd: r2(gastoTotal(selB)),
      gananciaNetaUsd: r2(selB.ventasUsd - gastoTotal(selB)),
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
      if (!salePaid(si) || saleMonth(si) !== selMonth) continue;
      const c = catEnsure(si.product?.sport || "Sin categoría");
      c.ventasUsd += si.quantity * Number(si.unitPriceUsd);
      c.gananciaUsd += si.quantity * Number(si.profitUsd);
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

    // ---- Desglose de gastos por categoría del mes seleccionado ----
    const expMap: Record<string, { usd: number; cny: number }> = {};
    let enviosUsd = 0;
    for (const e of expenses) {
      if (sport && !sportMatch(e.product?.sport)) continue;
      const usd = partesDe(e)
        .filter((p) => p.month === selMonth)
        .reduce((acc, p) => acc + p.usd, 0);
      if (usd <= 0) continue;
      const row = (expMap[e.category] ??= { usd: 0, cny: 0 });
      row.usd += usd;
      // Los yuanes van en la misma proporción que la parte del gasto de este mes.
      if (e.currency === "CNY" && Number(e.amountUsd) > 0) row.cny += (Number(e.amount) * usd) / Number(e.amountUsd);
      if (ENVIO_CATEGORIES.has(e.category)) enviosUsd += usd;
    }
    const gastosPorCategoria = Object.entries(expMap)
      .map(([category, v]) => ({ category, usd: r2(v.usd), cny: r2(v.cny) }))
      .sort((a, b) => b.usd - a.usd);

    // "Por cobrar" vive en Ventas -> A concretar, no se duplica acá.
    res.json({
      filtro: { month: selMonth, sport, vista },
      series,
      mes: { ...mes, enviosUsd: r2(enviosUsd) },
      porCategoria,
      gastosPorCategoria,
    });
  })
);
