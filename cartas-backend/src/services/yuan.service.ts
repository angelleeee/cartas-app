import { round4 } from "./currency.service";

/**
 * Saldo de yuanes y su tasa promedio ponderada.
 *
 * Los yuanes se compran en cantidades grandes (a uno de los contactos) y se
 * van gastando en compras y gastos en CNY. Cada cambio entra con su costo en
 * dólares; cada gasto saca yuanes al promedio de ese momento, sin cambiarlo.
 *
 * Nada de esto se guarda: se recalcula siempre desde los registros, así
 * editar o borrar un cambio, una compra o un gasto no deja el saldo desfasado.
 * Son funciones puras: la ruta /yuan trae los registros y se los pasa.
 *
 * La tasa va como en el resto del sistema cuando se escribe a mano:
 * `unitsPerUsd` = cuántos yuanes es 1 USD (ej: 6.7).
 */

type Fecha = Date | string;

export interface CambioYuan {
  id: string;
  date: Fecha;
  createdAt: Fecha;
  yuan: number;
  unitsPerUsd: number;
  isInitial: boolean;
}

export interface ConsumoYuan {
  tipo: "compra" | "gasto";
  id: string;
  date: Fecha;
  createdAt: Fecha;
  yuan: number;
}

export interface Faltante {
  tipo: ConsumoYuan["tipo"];
  id: string;
  date: Fecha;
  /** Yuanes que no alcanzó a cubrir el saldo: falta cargar un cambio. */
  faltan: number;
}

export interface SaldoYuan {
  yuan: number;
  costoUsd: number;
  /** Tasa promedio de lo que queda; null si no queda saldo. */
  unitsPerUsd: number | null;
  faltantes: Faltante[];
  /** El cambio desde el que se cuenta (el saldo inicial); null sin cambios. */
  inicial: { id: string; date: Fecha } | null;
}

/** Pagando en pesos: (yuanes / pesos) * blue. 1000 ¥ por $220.000 con blue 1500 = 6,8182. */
export function unitsPerUsdDesdePesos(yuan: number, pesos: number, blue: number): number {
  if (!(yuan > 0) || !(pesos > 0) || !(blue > 0)) throw new Error("Yuanes, pesos y blue tienen que ser mayores a 0.");
  return (yuan / pesos) * blue;
}

/**
 * Una tasa creíble de yuanes por dólar. Fuera de este rango casi seguro es un
 * error de carga (ej: "220.000" pesos leído como 220), y una tasa así arruina
 * el promedio de todo el saldo.
 */
export const TASA_MINIMA = 3;
export const TASA_MAXIMA = 15;
export const tasaRazonable = (unitsPerUsd: number) => unitsPerUsd >= TASA_MINIMA && unitsPerUsd <= TASA_MAXIMA;

/** Lo que costó un cambio en dólares. */
export const costoUsdCambio = (c: Pick<CambioYuan, "yuan" | "unitsPerUsd">) => c.yuan / c.unitsPerUsd;

/**
 * Yuanes que gastó una compra en CNY. Un lote cuenta solo su precio total:
 * las cartas que se le cargan después tienen su parte de ese mismo precio y
 * sumarlas lo contaría dos veces.
 */
export function yuanDeCompra(compra: {
  isLot: boolean;
  lotTotalOriginal: number | null;
  items: { totalPriceOriginal: number }[];
}): number {
  if (compra.isLot) return compra.lotTotalOriginal ?? 0;
  return compra.items.reduce((a, i) => a + i.totalPriceOriginal, 0);
}

/**
 * Yuanes que gastó un gasto: el monto si va en CNY, más los adicionales que
 * van en CNY (un adicional sin moneda propia va en la del gasto). Una aduana
 * en pesos de un envío en yuanes no saca yuanes.
 */
export function yuanDeGasto(gasto: {
  amount: number;
  currency: string;
  extras: { amount: number; currency: string | null }[];
}): number {
  const base = gasto.currency === "CNY" ? gasto.amount : 0;
  return gasto.extras.reduce((a, x) => a + ((x.currency ?? gasto.currency) === "CNY" ? x.amount : 0), base);
}

/** El día (UTC, como se guardan las fechas) y el momento de carga, para ordenar. */
const dia = (f: Fecha) => new Date(f).toISOString().slice(0, 10);
const ms = (f: Fecha) => new Date(f).getTime();

function antes(a: { date: Fecha; createdAt: Fecha }, b: { date: Fecha; createdAt: Fecha }): number {
  const d = dia(a.date).localeCompare(dia(b.date));
  return d !== 0 ? d : ms(a.createdAt) - ms(b.createdAt);
}

/**
 * Recorre cambios y consumos en orden (fecha y después momento de carga):
 *  - un cambio suma sus yuanes y su costo en USD;
 *  - un consumo saca yuanes al promedio de ese momento (el promedio no cambia).
 *
 * Arranca en el saldo inicial (`isInitial`; si no hay ninguno marcado, el
 * primer cambio): lo anterior a él no descuenta, y del mismo día solo lo que
 * se cargó después.
 *
 * Si un consumo supera el saldo, el saldo queda en negativo y se anota como
 * faltante: falta cargar un cambio. El próximo cambio primero cubre lo que
 * faltaba y solo lo que sobra queda con su costo.
 */
/** El saldo inicial: el marcado, o si no hay ninguno, el primer cambio. */
export function cambioInicial<T extends CambioYuan>(cambios: T[]): T | null {
  if (cambios.length === 0) return null;
  return cambios.find((c) => c.isInitial) ?? [...cambios].sort(antes)[0];
}

/**
 * Si un registro entra en el saldo: lo de antes del saldo inicial no (ya está
 * incluido en él), y del mismo día solo lo cargado después.
 */
export function cuentaParaElSaldo(x: { date: Fecha; createdAt: Fecha }, inicial: CambioYuan | null): boolean {
  return inicial == null || antes(x, inicial) >= 0;
}

export function calcularSaldo(cambios: CambioYuan[], consumos: ConsumoYuan[]): SaldoYuan {
  const inicial = cambioInicial(cambios);
  if (!inicial) return { yuan: 0, costoUsd: 0, unitsPerUsd: null, faltantes: [], inicial: null };
  const cuenta = (x: { date: Fecha; createdAt: Fecha }) => cuentaParaElSaldo(x, inicial);

  type Mov = { cambio: CambioYuan } | { consumo: ConsumoYuan };
  const movs: (Mov & { date: Fecha; createdAt: Fecha; orden: number })[] = [
    ...cambios.filter(cuenta).map((c) => ({ cambio: c, date: c.date, createdAt: c.createdAt, orden: 0 })),
    ...consumos.filter(cuenta).map((c) => ({ consumo: c, date: c.date, createdAt: c.createdAt, orden: 1 })),
  ];
  // Mismo día y mismo momento: primero entran los yuanes.
  movs.sort((a, b) => antes(a, b) || a.orden - b.orden);

  let yuan = 0;
  let costoUsd = 0;
  const faltantes: Faltante[] = [];
  for (const m of movs) {
    if ("cambio" in m) {
      const nuevo = yuan + m.cambio.yuan;
      const costo = costoUsdCambio(m.cambio);
      // Con saldo negativo, el cambio primero cubre lo que faltaba.
      costoUsd = yuan >= 0 ? costoUsd + costo : nuevo > 0 ? (costo * nuevo) / m.cambio.yuan : 0;
      yuan = nuevo;
    } else {
      const gasto = m.consumo.yuan;
      if (!(gasto > 0)) continue;
      const disponible = Math.max(yuan, 0);
      if (disponible > 0) costoUsd -= costoUsd * (Math.min(gasto, disponible) / disponible);
      yuan -= gasto;
      if (yuan <= 0) costoUsd = 0;
      if (yuan < 0) {
        const { tipo, id, date } = m.consumo;
        faltantes.push({ tipo, id, date, faltan: round4(Math.min(gasto, -yuan)) });
      }
    }
  }

  yuan = round4(yuan);
  return {
    yuan,
    costoUsd: round4(costoUsd),
    unitsPerUsd: yuan > 0 && costoUsd > 0 ? round4(yuan / costoUsd) : null,
    faltantes,
    inicial: { id: inicial.id, date: inicial.date },
  };
}

export interface ResumenContacto {
  contacto: string;
  cambios: number;
  yuan: number;
  costoUsd: number;
  /** Tasa promedio ponderada de todo lo que me dio: más alta = mejor. */
  unitsPerUsd: number;
}

/** Por contacto: cuántos yuanes me dio y a qué tasa promedio, para comparar. */
export function resumenPorContacto(cambios: { contact: string; yuan: number; unitsPerUsd: number }[]): ResumenContacto[] {
  const acc = new Map<string, { cambios: number; yuan: number; costoUsd: number }>();
  for (const c of cambios) {
    const nombre = c.contact.trim() || "Sin contacto";
    const r = acc.get(nombre) ?? { cambios: 0, yuan: 0, costoUsd: 0 };
    r.cambios += 1;
    r.yuan += c.yuan;
    r.costoUsd += costoUsdCambio(c);
    acc.set(nombre, r);
  }
  return [...acc]
    .map(([contacto, r]) => ({
      contacto,
      cambios: r.cambios,
      yuan: round4(r.yuan),
      costoUsd: round4(r.costoUsd),
      unitsPerUsd: r.costoUsd > 0 ? round4(r.yuan / r.costoUsd) : 0,
    }))
    .sort((a, b) => b.unitsPerUsd - a.unitsPerUsd);
}
