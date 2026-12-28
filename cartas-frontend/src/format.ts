import type { Currency } from "./api/types";

/**
 * Un número como se muestra en toda la app: a la argentina, con punto de miles
 * y coma decimal (84.000 y 561,84). Los redondos van sin decimales; los demás,
 * con `min` a `max`. Es solo para mostrar: los campos y la API usan el número
 * sin formato, y los mensajes a clientes, montoExacto.
 */
export function numero(n: number | string, { min = 2, max = 2 }: { min?: number; max?: number } = {}): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return "0";
  const redondo = Number.isInteger(Number(v.toFixed(max)));
  const texto = v.toLocaleString("es-AR", {
    minimumFractionDigits: redondo ? 0 : min,
    maximumFractionDigits: max,
    useGrouping: "always",
  });
  return texto === "-0" ? "0" : texto;
}

/**
 * Para los mensajes a clientes: un monto tal como se cargó, sin redondearlo. Un precio redondo va sin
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
 * "¥ 120 + $ 5.000" si la aduana se pagó en pesos.
 */
export function montoConAdicionales(
  amount: number,
  currency: Currency,
  extras: { amount: number | string; currency?: Currency | null }[]
): string {
  return sumaPorMoneda([{ amount, currency }, ...extras.map((x) => ({ amount: x.amount, currency: x.currency ?? currency }))]);
}

/** Montos sumados por moneda: "¥ 120 + $ 5.000". */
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

/** Un monto para mostrar: a lo sumo 2 decimales y sin ",00" si es redondo. */
export const montoCorto = (n: number | string) => numero(Math.round(Number(n) * 100) / 100);

/** Un monto para mostrar sin redondearlo: hasta los 4 decimales que guarda la base. */
export const montoCompleto = (n: number | string) => numero(n, { max: 4 });

/** Un precio con su moneda, para mostrar en la app: "$ 84.000". */
export const enMoneda = (monto: number | string, moneda: Currency) => `${CURRENCY_SYMBOL[moneda]} ${montoCompleto(monto)}`;

/** Un porcentaje con un decimal: "35,5%". */
export const porcentaje = (n: number) =>
  `${n.toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** Fecha corta (dd/mm/aaaa). Las fechas se guardan a medianoche UTC: se muestran en UTC para no correrse un día. */
export const fechaCorta = (d: string | Date) => new Date(d).toLocaleDateString("es-AR", { timeZone: "UTC" });

/** Una tasa (¥ por 1 USD) para mostrar: hasta 4 decimales y sin ceros de más: 6,5 y 6,7194. */
export const tasaCorta = (n: number | string) => numero(n, { min: 0, max: 4 });

/**
 * Lee un número escrito a la argentina: "220.000" = 220000, "1.138,21" =
 * 1138.21. Con coma, los puntos son de miles. Sin coma, un punto seguido de
 * justo 3 dígitos también es de miles ("1.705"), salvo que `conMiles` sea
 * false: una tasa como "6.700" es 6,7, no 6700. NaN si no es un número.
 */
export function leerNumero(texto: string, conMiles = true): number {
  const t = texto.trim().replace(/[\s$¥]/g, "");
  if (!t) return NaN;
  let normal = t;
  if (t.includes(",")) normal = t.replace(/\./g, "").replace(",", ".");
  else if (conMiles && /^\d{1,3}(\.\d{3})+$/.test(t)) normal = t.replace(/\./g, "");
  const n = Number(normal);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * La cotización que vale para un pago: lo que se escribió o, si no se tocó
 * (null), la del día. null si lo escrito no es un número mayor a 0.
 */
export function cotizacionElegida(texto: string | null, delDia: number | null): number | null {
  if (texto === null) return delDia;
  const n = leerNumero(texto);
  return n > 0 ? n : null;
}
