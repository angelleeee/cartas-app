import { traerTasa } from "../../api/tasas";
import type { Currency } from "../../api/types";
import type { ExtraDraft } from "./tipos";

let nextExtraUid = 1;
/** El próximo uid de adicional (el contador es de este módulo). */
export const nuevoUidExtra = () => nextExtraUid++;
export const newExtra = (currency: Currency): ExtraDraft => ({
  uid: nextExtraUid++,
  description: "",
  amount: "",
  currency,
  unitsPerUsd: "",
});

/** Lo que vale un adicional en dólares; null si falta su cotización. */
export function extraUsd(x: ExtraDraft, padre: { currency: Currency; unitsPerUsd: number }): number | null {
  const monto = Number(x.amount) || 0;
  if (x.currency === "USD") return monto;
  const units = x.currency === padre.currency ? padre.unitsPerUsd : Number(x.unitsPerUsd);
  return units > 0 ? monto / units : null;
}

/** Lo que se manda al servidor de cada adicional con monto. */
export const extrasParaGuardar = (extras: ExtraDraft[], monedaEnvio: Currency) =>
  extras
    .filter((e) => Number(e.amount) > 0)
    .map((e) => ({
      description: e.description,
      amount: Number(e.amount),
      currency: e.currency,
      ...(e.currency !== "USD" && e.currency !== monedaEnvio ? { exchangeRate: 1 / Number(e.unitsPerUsd) } : {}),
    }));

/**
 * Cambiar la moneda de un adicional: trae la cotización del día (pesos: blue
 * venta) para pasarlo a dólares.
 */
export function cambiarMonedaExtra(
  x: ExtraDraft,
  currency: Currency,
  patchExtra: (uid: number, p: Partial<Omit<ExtraDraft, "uid">>) => void
) {
  patchExtra(x.uid, { currency, unitsPerUsd: "" });
  if (currency === "USD") return;
  traerTasa(currency)
    .then(({ unidadesPorDolar: u }) => u && patchExtra(x.uid, { unitsPerUsd: String(u) }))
    .catch(() => undefined);
}
