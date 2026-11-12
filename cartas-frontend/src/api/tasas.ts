import { api } from "./client";
import type { Currency } from "./types";

export interface Tasa {
  /** Cuántas unidades de la moneda hacen un dólar (null si no hay ninguna cargada). */
  unidadesPorDolar: number | null;
  /** true si es el dólar blue (venta) de dolarhoy de hoy, no una tasa cargada a mano. */
  deDolarhoy: boolean;
}

/** La cotización vigente de una moneda contra el dólar (ARS: blue venta de dolarhoy). */
export async function traerTasa(moneda: Exclude<Currency, "USD">): Promise<Tasa> {
  const r = await api.get<{ unitsPerUsd: number | null; source?: string }>(`/exchange-rate?from=${moneda}`);
  return { unidadesPorDolar: r.unitsPerUsd, deDolarhoy: r.source === "dolarhoy" };
}
