import type { Currency } from "./api/types";

/**
 * Muestra un monto tal como se cargó, sin redondearlo. Un precio redondo va sin
 * decimales ("13500", no "13500.00", que al cliente le puede confundir); si
 * tiene centavos se ven con dos decimales como mínimo y cuatro como máximo,
 * que es hasta donde lo guarda la base.
 */
export function montoExacto(n: number | string): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return "0";
  if (Number.isInteger(v)) return String(v);
  const decimales = (String(v).split(".")[1] ?? "").length;
  return v.toFixed(Math.min(Math.max(decimales, 2), 4));
}

/** Lo que valen en pesos unos dólares, a la cotización del día. */
export const enPesos = (usd: number, pesosPorDolar: number) => Math.round(usd * pesosPorDolar);

/** Pesos a dólares con la cotización del día, a lo sumo con 3 decimales. */
export const pesosAUsd = (pesos: number, pesosPorDolar: number) =>
  Math.round((pesos / pesosPorDolar) * 1000) / 1000;

// Las ventas se cobran en dólares o pesos; el yuan aparece solo en compras y envíos.
/**
 * Un gasto con sus adicionales, sumando lo que va en la misma moneda:
 * "¥ 120 + $ 5000" si la aduana se pagó en pesos.
 */
export function montoConAdicionales(
  amount: number,
  currency: Currency,
  extras: { amount: number | string; currency?: Currency | null }[]
): string {
  return sumaPorMoneda([{ amount, currency }, ...extras.map((x) => ({ amount: x.amount, currency: x.currency ?? currency }))]);
}

/** Montos sumados por moneda: "¥ 120 + $ 5000". */
export function sumaPorMoneda(montos: { amount: number | string; currency: Currency }[]): string {
  const porMoneda = new Map<Currency, number>();
  for (const x of montos) porMoneda.set(x.currency, (porMoneda.get(x.currency) ?? 0) + Number(x.amount));
  return [...porMoneda].map(([m, v]) => `${CURRENCY_SYMBOL[m]} ${montoCorto(v)}`).join(" + ");
}

export const CURRENCY_SYMBOL: Record<Currency, string> = {
  CNY: "¥",
  USD: "US$",
  ARS: "$",
};

/** Un monto para mostrar: a lo sumo 2 decimales y sin ".00" si es redondo. */
export const montoCorto = (n: number | string) => montoExacto(Math.round(Number(n) * 100) / 100);

/** Fecha corta (dd/mm/aaaa). Las fechas se guardan a medianoche UTC: se muestran en UTC para no correrse un día. */
export const fechaCorta = (d: string | Date) => new Date(d).toLocaleDateString("es-AR", { timeZone: "UTC" });
