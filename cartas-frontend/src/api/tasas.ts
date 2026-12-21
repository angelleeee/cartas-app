import { api } from "./client";
import type { Currency } from "./types";
import { traerSaldoYuan } from "./yuan";

export interface Tasa {
  /** Cuántas unidades de la moneda hacen un dólar (null si no hay ninguna cargada). */
  unidadesPorDolar: number | null;
  /** true si es el dólar blue (venta) de dolarhoy de hoy, no una tasa cargada a mano. */
  deDolarhoy: boolean;
  /** true si es la tasa promedio del saldo de yuanes (página Yuanes). */
  delSaldo: boolean;
}

/**
 * La cotización vigente de una moneda contra el dólar (ARS: blue venta de
 * dolarhoy). Para CNY, si hay saldo de yuanes, la tasa promedio de lo que
 * queda; sin saldo, la última cargada a mano, como siempre.
 */
export async function traerTasa(moneda: Exclude<Currency, "USD">): Promise<Tasa> {
  if (moneda === "CNY") {
    const saldo = await traerSaldoYuan().catch(() => null);
    if (saldo?.unitsPerUsd) return { unidadesPorDolar: saldo.unitsPerUsd, deDolarhoy: false, delSaldo: true };
  }
  const r = await api.get<{ unitsPerUsd: number | null; source?: string }>(`/exchange-rate?from=${moneda}`);
  return { unidadesPorDolar: r.unitsPerUsd, deDolarhoy: r.source === "dolarhoy", delSaldo: false };
}
