/**
 * Convención de tipo de cambio en todo el sistema:
 * `exchangeRate` siempre representa "cuántos USD equivalen a 1 unidad
 * de la moneda original". Así, para convertir:
 *
 *   montoUsd = montoOriginal * exchangeRate
 *
 * Ejemplos:
 *  - Compra en RMB con tipo de cambio 0.139 (1 RMB = 0.139 USD)
 *  - Compra en ARS con tipo de cambio 1/1230 ≈ 0.000813 (dólar blue)
 *
 * Nunca se pisa el monto original: se guarda junto al tipo de cambio
 * usado ese día, tal como lo venías haciendo en el Excel.
 */
export function toUsd(amountOriginal: number, exchangeRate: number, currency: "USD" | "ARS" | "CNY"): number {
  if (currency === "USD") return amountOriginal;
  return round4(amountOriginal * exchangeRate);
}

export function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
