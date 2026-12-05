import { prisma } from "../lib/prisma";
import { divisorLote } from "./lots.service";
import { ES_MARITIMO, costoCompraUsd } from "./maritimo.service";

// Lo que el Dashboard muestra además de los números del mes: qué falta cobrar,
// lo último que se vendió, los lotes sin cargar y los barcos que no llegaron.
const CUANTOS = 6;
const r2 = (n: number) => Math.round(n * 100) / 100;

const nombreDe = (v: { customer: { name: string } | null; buyerName: string | null }) =>
  v.customer?.name ?? v.buyerName ?? "Sin comprador anotado";

/** Ventas a cobrar agrupadas por cliente, el que hace más que espera primero. */
async function porCobrar() {
  const ventas = await prisma.sale.findMany({
    where: { status: "PENDIENTE" },
    select: {
      date: true,
      currency: true,
      customerId: true,
      buyerName: true,
      customer: { select: { name: true } },
      items: { select: { quantity: true, unitPriceOriginal: true } },
    },
    orderBy: { date: "asc" },
  });
  const grupos = new Map<string, { nombre: string; desde: Date; cartas: number; totales: Record<string, number> }>();
  const totales: Record<string, number> = {};
  for (const v of ventas) {
    const key = v.customerId ?? `nombre:${(v.buyerName ?? "").trim().toLowerCase()}`;
    const g = grupos.get(key) ?? { nombre: nombreDe(v), desde: v.date, cartas: 0, totales: {} };
    for (const i of v.items) {
      const monto = i.quantity * Number(i.unitPriceOriginal);
      g.cartas += i.quantity;
      g.totales[v.currency] = r2((g.totales[v.currency] ?? 0) + monto);
      totales[v.currency] = r2((totales[v.currency] ?? 0) + monto);
    }
    grupos.set(key, g);
  }
  return { clientes: grupos.size, totales, lista: [...grupos.values()].slice(0, CUANTOS) };
}

async function ultimasVentas() {
  const ventas = await prisma.sale.findMany({
    where: { status: { not: "PENDIENTE" } },
    select: {
      id: true,
      date: true,
      paidDate: true,
      buyerName: true,
      customer: { select: { name: true } },
      items: { select: { quantity: true, unitPriceUsd: true, profitUsd: true, product: { select: { name: true } } } },
    },
    orderBy: [{ paidDate: { sort: "desc", nulls: "last" } }, { date: "desc" }],
    take: CUANTOS,
  });
  return ventas.map((v) => {
    const cartas = v.items.reduce((a, i) => a + i.quantity, 0);
    return {
      id: v.id,
      fecha: v.paidDate ?? v.date,
      comprador: nombreDe(v),
      detalle: v.items.length === 1 && cartas === 1 ? v.items[0].product.name : `${cartas} cartas`,
      cobradoUsd: r2(v.items.reduce((a, i) => a + i.quantity * Number(i.unitPriceUsd), 0)),
      gananciaUsd: r2(v.items.reduce((a, i) => a + i.quantity * Number(i.profitUsd), 0)),
    };
  });
}

/** Lotes a los que todavía les quedan cartas por cargar (los más viejos primero). */
async function lotesPorCargar() {
  const lotes = await prisma.purchase.findMany({
    where: { isLot: true, lotDisassembledAt: null },
    select: {
      id: true,
      lotName: true,
      date: true,
      lotQuantity: true,
      lotMissingQty: true,
      seller: { select: { name: true } },
      _count: { select: { items: true } },
    },
    orderBy: { date: "asc" },
  });
  const pendientes = lotes
    .map((l) => ({
      id: l.id,
      nombre: l.lotName || "Lote sin nombre",
      vendedor: l.seller.name,
      fecha: l.date,
      cargadas: l._count.items,
      cantidad: l.lotQuantity,
      faltan:
        l.lotQuantity == null ? (l._count.items === 0 ? 1 : 0) : Math.max(l.lotQuantity - l._count.items - l.lotMissingQty, 0),
    }))
    .filter((l) => l.faltan > 0);
  return { total: pendientes.length, lista: pendientes.slice(0, CUANTOS) };
}

async function barcosSinLlegar() {
  const barcos = await prisma.shipment.findMany({
    where: { ...ES_MARITIMO, status: { not: "RECIBIDO" } },
    select: {
      id: true,
      name: true,
      status: true,
      departureDate: true,
      purchases: { select: { isLot: true, lotQuantity: true, items: { select: { quantity: true } } } },
    },
    orderBy: { createdAt: "desc" },
  });
  return barcos.map(({ purchases, ...b }) => ({
    ...b,
    cartas: purchases.reduce((a, p) => {
      const cargadas = p.items.reduce((x, i) => x + i.quantity, 0);
      return a + (p.isLot ? divisorLote(cargadas, p.lotQuantity) : cargadas);
    }, 0),
  }));
}

/**
 * Cuánto se le compró a cada vendedor, desde siempre: compras, cartas (un lote
 * cuenta por su cantidad comprada) y lo pagado en USD, sin envíos.
 */
async function comprasPorVendedor() {
  const compras = await prisma.purchase.findMany({
    select: {
      date: true,
      isLot: true,
      lotQuantity: true,
      lotTotalOriginal: true,
      exchangeRate: true,
      currency: true,
      seller: { select: { id: true, name: true, cardhobbyId: true } },
      items: { select: { quantity: true, unitPriceUsd: true } },
    },
  });
  const porVendedor = new Map<
    string,
    { id: string; name: string; cardhobbyId: string | null; compras: number; cartas: number; gastadoUsd: number; ultima: Date }
  >();
  for (const c of compras) {
    const v = porVendedor.get(c.seller.id) ?? { ...c.seller, compras: 0, cartas: 0, gastadoUsd: 0, ultima: c.date };
    const cargadas = c.items.reduce((a, i) => a + i.quantity, 0);
    v.compras++;
    v.cartas += c.isLot ? divisorLote(cargadas, c.lotQuantity) : cargadas;
    v.gastadoUsd += costoCompraUsd(c);
    if (c.date > v.ultima) v.ultima = c.date;
    porVendedor.set(v.id, v);
  }
  return [...porVendedor.values()].map((v) => ({ ...v, gastadoUsd: r2(v.gastadoUsd) }));
}

export async function resumenDePendientes() {
  const [cobrar, ventas, lotes, barcos, vendedores] = await Promise.all([
    porCobrar(),
    ultimasVentas(),
    lotesPorCargar(),
    barcosSinLlegar(),
    comprasPorVendedor(),
  ]);
  return { porCobrar: cobrar, ultimasVentas: ventas, lotesPorCargar: lotes, barcos, vendedores };
}
