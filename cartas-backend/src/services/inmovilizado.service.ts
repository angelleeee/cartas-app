import { prisma } from "../lib/prisma";
import { antiguedades, situacionDe, SIN_VENDER, type Antiguedad } from "./antiguedad.service";
import { round2, toUsd } from "./currency.service";
import { costosReales } from "./distribution.service";
import { PRODUCT_STATUS_FOR } from "./inventory-sync.service";
import { divisorLote } from "./lots.service";

/** Desde cuántos días el Dashboard avisa que una carta lleva mucho sin venderse. */
export const DIAS_STOCK_VIEJO = 90;

export interface CartaSinVender {
  quantity: number; // las que quedan (ya sin lo cobrado)
  reservadas: number; // de esas, las que esperan el pago
  isGift: boolean;
  costoUnitarioUsd: number;
  antiguedad: Pick<Antiguedad, "situacion" | "dias">;
}

export interface LoteParaCargar {
  situacion: Antiguedad["situacion"];
  totalUsd: number;
  cantidad: number | null; // compradas (null: lote viejo sin cantidad)
  noLlegaron: number;
  cargadas: number;
  cargadoUsd: number; // la parte del precio que ya está en sus cartas
  /** Lo que le toca de envíos a cada lugar del lote sin carta cargada. */
  envioPorLugarUsd: number;
}

/**
 * La parte de un lote que todavía no está en ninguna carta. Lo que queda del
 * precio se divide entre los lugares vacíos; los de las cartas que no llegaron
 * no cuentan (esa plata se perdió).
 */
export function parteSinCargar(l: LoteParaCargar) {
  if (l.cantidad == null) {
    // Sin cantidad no se sabe cuántas faltan: solo cuenta si no se cargó ninguna.
    return l.cargadas === 0 ? { cartas: 1, usd: l.totalUsd } : { cartas: 0, usd: 0 };
  }
  const vacios = l.cantidad - l.cargadas;
  const cartas = Math.max(vacios - l.noLlegaron, 0);
  if (cartas === 0) return { cartas: 0, usd: 0 };
  const precio = Math.max(l.totalUsd - l.cargadoUsd, 0) / vacios;
  return { cartas, usd: cartas * (precio + l.envioPorLugarUsd) };
}

const vacio = () => ({ cartas: 0, usd: 0 });

/** Suma todo lo no vendido y lo separa en en camino / disponible / reservado. */
export function sumarInmovilizado(cartas: CartaSinVender[], lotes: LoteParaCargar[]) {
  const enCamino = vacio();
  const disponible = vacio();
  const reservado = vacio();
  const noLlegaron = vacio(); // aparte: no suma al total
  const sinCargar = vacio(); // ya incluido en en camino / disponible
  const viejas = { ...vacio(), productos: 0 };
  const sumar = (a: { cartas: number; usd: number }, n: number, usd: number) => {
    a.cartas += n;
    a.usd += usd;
  };
  const lugar = { EN_CAMINO: enCamino, EN_ARGENTINA: disponible, NO_LLEGO: noLlegaron };

  for (const c of cartas) {
    const costo = c.isGift ? 0 : c.costoUnitarioUsd;
    const reservadas = Math.min(c.reservadas, c.quantity);
    const { situacion, dias } = c.antiguedad;
    if (situacion === "NO_LLEGO") {
      sumar(noLlegaron, c.quantity, c.quantity * costo);
      continue;
    }
    sumar(reservado, reservadas, reservadas * costo);
    sumar(lugar[situacion], c.quantity - reservadas, (c.quantity - reservadas) * costo);
    if (dias != null && dias > DIAS_STOCK_VIEJO) {
      sumar(viejas, c.quantity, c.quantity * costo);
      viejas.productos++;
    }
  }
  for (const l of lotes) {
    const parte = parteSinCargar(l);
    sumar(lugar[l.situacion], parte.cartas, parte.usd);
    if (l.situacion !== "NO_LLEGO") sumar(sinCargar, parte.cartas, parte.usd);
  }

  const redondear = <T extends { usd: number }>(a: T): T => ({ ...a, usd: round2(a.usd) });
  return {
    cartas: enCamino.cartas + disponible.cartas + reservado.cartas,
    usd: round2(enCamino.usd + disponible.usd + reservado.usd),
    enCamino: redondear(enCamino),
    disponible: redondear(disponible),
    reservado: redondear(reservado),
    sinCargar: redondear(sinCargar),
    noLlegaron: redondear(noLlegaron),
    viejas: { ...redondear(viejas), dias: DIAS_STOCK_VIEJO },
  };
}

type Tanda = { isLot: boolean; lotQuantity: number | null; items: { quantity: number }[] };
const cargadasDe = (p: Tanda) => p.items.reduce((a, i) => a + i.quantity, 0);
const cuentaDe = (p: Tanda) => (p.isLot ? divisorLote(cargadasDe(p), p.lotQuantity) : cargadasDe(p));

/** Los lotes con lugares vacíos, con la parte de los envíos que les toca. */
async function lotesParaCargar(): Promise<LoteParaCargar[]> {
  const tanda = { isLot: true, lotQuantity: true, items: { select: { quantity: true } } } as const;
  const lotes = await prisma.purchase.findMany({
    where: { isLot: true },
    select: {
      status: true,
      date: true,
      currency: true,
      exchangeRate: true,
      lotTotalOriginal: true,
      lotQuantity: true,
      lotMissingQty: true,
      shipmentId: true,
      items: { select: { quantity: true, unitPriceUsd: true } },
      lotShipping: { select: { expenseId: true } },
    },
  });
  const conLugar = lotes.filter((l) => (l.lotQuantity ?? 1) > l.items.reduce((a, i) => a + i.quantity, 0));
  if (conLugar.length === 0) return [];

  const gastoIds = [...new Set(conLugar.flatMap((l) => l.lotShipping?.expenseId ?? []))];
  const barcoIds = [...new Set(conLugar.flatMap((l) => l.shipmentId ?? []))];
  const [gastos, repartido, barcos] = await Promise.all([
    prisma.expense.findMany({
      where: { id: { in: gastoIds }, isPersonal: false },
      select: { id: true, amountUsd: true, lots: { select: { purchase: { select: tanda } } } },
    }),
    prisma.expenseDistribution.groupBy({
      by: ["expenseId"],
      where: { expenseId: { in: gastoIds } },
      _sum: { assignedCostUsd: true },
    }),
    prisma.shipment.findMany({
      where: { id: { in: barcoIds } },
      select: {
        id: true,
        purchases: { select: tanda },
        expenses: { where: { isPersonal: false }, select: { amountUsd: true } },
      },
    }),
  ]);
  const repartidoDe = new Map(repartido.map((r) => [r.expenseId, Number(r._sum.assignedCostUsd ?? 0)]));
  // Lo que un envío no le asignó a ninguna carta es de los lugares vacíos de sus lotes.
  const porLugarDelGasto = new Map(
    gastos.map((g) => {
      const vacios = g.lots.reduce((a, l) => a + cuentaDe(l.purchase) - cargadasDe(l.purchase), 0);
      const resto = Math.max(Number(g.amountUsd) - (repartidoDe.get(g.id) ?? 0), 0);
      return [g.id, vacios > 0 ? resto / vacios : 0];
    })
  );
  // Los gastos del barco se dividen por todas sus cartas, cargadas o no.
  const porLugarDelBarco = new Map(
    barcos.map((b) => {
      const total = b.purchases.reduce((a, p) => a + cuentaDe(p), 0);
      const gastado = b.expenses.reduce((a, e) => a + Number(e.amountUsd), 0);
      return [b.id, total > 0 ? gastado / total : 0];
    })
  );

  return conLugar.map((l) => ({
    situacion: situacionDe({ status: PRODUCT_STATUS_FOR[l.status], purchaseItems: [{ status: l.status, purchase: { date: l.date } }] }),
    totalUsd: toUsd(Number(l.lotTotalOriginal ?? 0), Number(l.exchangeRate), l.currency),
    cantidad: l.lotQuantity,
    noLlegaron: l.lotMissingQty,
    cargadas: l.items.reduce((a, i) => a + i.quantity, 0),
    cargadoUsd: l.items.reduce((a, i) => a + i.quantity * Number(i.unitPriceUsd), 0),
    envioPorLugarUsd:
      (porLugarDelGasto.get(l.lotShipping?.expenseId ?? "") ?? 0) + (porLugarDelBarco.get(l.shipmentId ?? "") ?? 0),
  }));
}

/**
 * La plata puesta en lo que todavía no se vendió, a costo real (el mismo que
 * usa la venta: compra + envíos repartidos + gastos propios). Una cantidad fija
 * de consultas, sin importar cuántas cartas haya. No incluye los gastos que no
 * se repartieron entre cartas.
 */
export async function plataInmovilizada() {
  const [productos, pendientes, costos, edades, lotes] = await Promise.all([
    prisma.product.findMany({ where: SIN_VENDER, select: { id: true, quantity: true, isGift: true } }),
    prisma.saleItem.groupBy({ by: ["productId"], where: { sale: { status: "PENDIENTE" } }, _sum: { quantity: true } }),
    costosReales(),
    antiguedades(),
    lotesParaCargar(),
  ]);
  const reservadasDe = new Map(pendientes.map((p) => [p.productId, p._sum.quantity ?? 0]));
  const cartas = productos.flatMap((p) => {
    const antiguedad = edades.get(p.id);
    // Se vendió entre una consulta y la otra.
    if (!antiguedad) return [];
    return [
      {
        quantity: p.quantity,
        reservadas: reservadasDe.get(p.id) ?? 0,
        isGift: p.isGift,
        costoUnitarioUsd: costos.get(p.id)?.costoRealUnitarioUsd ?? 0,
        antiguedad,
      },
    ];
  });
  return sumarInmovilizado(cartas, lotes);
}
