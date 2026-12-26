import { Prisma, ProductStatus, PurchaseItemStatus } from "../generated/prisma/client";
import { prisma } from "../lib/prisma";
import { yaLlego } from "./llegadas.service";

/**
 * Hace cuánto que una carta está sin vender. Se cuenta desde que llegó a
 * Argentina, que es cuando se la marcó como «Llegó» (queda en ProductHistory).
 * Las que se cargaron ya llegadas no tienen ese registro: se cuenta desde la
 * compra, y `desde` lo dice.
 */

const DIA_MS = 86_400_000;
const ARGENTINA_MS = 3 * 3_600_000; // UTC-3, sin horario de verano

// Lo que queda en el historial al marcar una carta como llegada...
const LLEGO: string[] = [
  PurchaseItemStatus.RECIBIDO_DEPOSITO, // «Llegó»
  PurchaseItemStatus.RECIBIDO_ARGENTINA,
  PurchaseItemStatus.DISPONIBLE,
];
// ...y al volverla atrás (se había marcado por error, o al final no llegó).
const NO_ESTA: string[] = [
  PurchaseItemStatus.PAGADO,
  PurchaseItemStatus.ENVIADO_DEPOSITO,
  PurchaseItemStatus.INCLUIDO_EN_ENVIO,
  PurchaseItemStatus.ENVIADO_ARGENTINA,
  PurchaseItemStatus.NO_LLEGADO,
];

export interface Evento {
  event: string;
  date: Date;
}

/**
 * Cuándo llegó, según su historial (en cualquier orden). Volver a marcar una
 * carta que ya había llegado no reinicia la cuenta; desmarcarla, sí. null si no
 * hay registro.
 */
export function fechaDeLlegada(historial: Evento[]): Date | null {
  let llegada: Date | null = null;
  for (const e of [...historial].sort((a, b) => +a.date - +b.date)) {
    if (NO_ESTA.includes(e.event)) llegada = null;
    else if (LLEGO.includes(e.event)) llegada ??= e.date;
  }
  return llegada;
}

// Un momento exacto (cuándo se marcó) cae en su día de Argentina; una fecha
// elegida (la de la compra) se guarda a medianoche UTC y ya es el día.
const diaDelMomento = (d: Date) => Math.floor((+d - ARGENTINA_MS) / DIA_MS);
const diaElegido = (d: Date) => Math.floor(+d / DIA_MS);

export interface Antiguedad {
  /** EN_CAMINO y NO_LLEGO no tienen días. */
  situacion: "EN_ARGENTINA" | "EN_CAMINO" | "NO_LLEGO";
  dias: number | null;
  /** Desde qué fecha se cuentan los días. */
  desde: "LLEGADA" | "COMPRA" | "CARGA" | null;
  fecha: Date | null;
}

export interface ParaAntiguedad {
  status: ProductStatus;
  createdAt: Date;
  purchaseItems: { status: PurchaseItemStatus; purchase: { date: Date } }[];
}

/** Dónde está una carta: en camino, en Argentina, o marcada como que no llegó. */
export function situacionDe(p: Omit<ParaAntiguedad, "createdAt">): Antiguedad["situacion"] {
  const ultima = [...p.purchaseItems].sort((a, b) => +b.purchase.date - +a.purchase.date)[0];
  if (ultima?.status === PurchaseItemStatus.NO_LLEGADO) return "NO_LLEGO";
  // «En Argentina» (estado viejo) todavía no se puede entregar, pero ya está acá.
  const enArgentina = ultima
    ? ultima.status === PurchaseItemStatus.RECIBIDO_ARGENTINA
    : p.status === ProductStatus.EN_ARGENTINA;
  return enArgentina || yaLlego(p) ? "EN_ARGENTINA" : "EN_CAMINO";
}

export function antiguedadDe(p: ParaAntiguedad, historial: Evento[], hoy: Date): Antiguedad {
  const situacion = situacionDe(p);
  if (situacion !== "EN_ARGENTINA") return { situacion, dias: null, desde: null, fecha: null };
  const hace = (dia: number) => Math.max(diaDelMomento(hoy) - dia, 0);

  const llegada = fechaDeLlegada(historial);
  if (llegada) return { situacion, dias: hace(diaDelMomento(llegada)), desde: "LLEGADA", fecha: llegada };
  if (p.purchaseItems.length > 0) {
    const compra = p.purchaseItems.map((i) => i.purchase.date).reduce((a, b) => (b > a ? b : a));
    return { situacion, dias: hace(diaElegido(compra)), desde: "COMPRA", fecha: compra };
  }
  // Cargada a mano, sin compra: desde que se la cargó.
  return { situacion, dias: hace(diaDelMomento(p.createdAt)), desde: "CARGA", fecha: p.createdAt };
}

export const SIN_VENDER: Prisma.ProductWhereInput = { status: { not: ProductStatus.VENDIDO }, quantity: { gt: 0 } };

/**
 * La antigüedad de todas las cartas sin vender que cumplen `where`, en dos
 * consultas en total. Las vendidas no están en el resultado.
 */
export async function antiguedades(where: Prisma.ProductWhereInput = {}, hoy = new Date()) {
  const filtro: Prisma.ProductWhereInput = { AND: [where, SIN_VENDER] };
  const [productos, eventos] = await Promise.all([
    prisma.product.findMany({
      where: filtro,
      select: {
        id: true,
        status: true,
        createdAt: true,
        purchaseItems: { select: { status: true, purchase: { select: { date: true } } } },
      },
    }),
    prisma.productHistory.findMany({
      where: { event: { in: [...LLEGO, ...NO_ESTA] }, product: filtro },
      select: { productId: true, event: true, date: true },
    }),
  ]);
  const historialDe = new Map<string, Evento[]>();
  for (const e of eventos) {
    const lista = historialDe.get(e.productId);
    if (lista) lista.push(e);
    else historialDe.set(e.productId, [e]);
  }
  return new Map(productos.map((p) => [p.id, antiguedadDe(p, historialDe.get(p.id) ?? [], hoy)]));
}
