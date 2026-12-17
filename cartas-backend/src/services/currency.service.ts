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

/**
 * Reparte un monto entre varias cartas en proporción a lo que costó cada una:
 * la que salió más cara se lleva más parte del precio de venta, así la
 * ganancia de cada carta queda realista. Sin costos (o todos en 0) se divide
 * por partes iguales.
 *
 * Trabaja con los 4 decimales que guarda la base, no con centavos: el precio
 * de una venta de una sola carta queda EXACTO como se cargó. Cuando son
 * varias, la última absorbe la diferencia, así la suma da exactamente el total
 * (un total que no se puede partir justo, como 10 entre 3, no se pierde).
 *
 * Se usa también para repartir los envíos entre cartas (por cantidad, valor
 * o peso): los pesos son lo que le toca a cada una.
 */
export function repartirProporcional(pesos: number[], total: number): number[] {
  if (pesos.length === 0) return [];
  if (pesos.length === 1) return [round4(total)];
  const suma = pesos.reduce((a, p) => a + (p > 0 ? p : 0), 0);
  const partes = pesos.map((peso) => {
    const parte = suma > 0 ? (total * (peso > 0 ? peso : 0)) / suma : total / pesos.length;
    return Math.floor(parte * 10000) / 10000;
  });
  const repartido = partes.reduce((a, p) => a + p, 0);
  partes[partes.length - 1] = round4(partes[partes.length - 1] + (total - repartido));
  return partes;
}

/**
 * Pasa lo cobrado por una línea de venta (`total` por `cantidad` unidades) a
 * precio por unidad, que es lo que guarda la base (con 4 decimales).
 *
 * Si el total se divide justo, sale un solo grupo. Si no (10 USD por 3
 * unidades), salen dos: las primeras unidades al precio redondeado para
 * abajo y el resto con 0,0001 más, así cantidad × precio de los grupos suma
 * EXACTO el total: 2 × 3.3333 + 1 × 3.3334 = 10.0000.
 */
export function precioPorUnidad(total: number, cantidad: number): { cantidad: number; unitario: number }[] {
  if (!Number.isInteger(cantidad) || cantidad < 1) throw new Error(`Cantidad inválida: ${cantidad}`);
  // En diezmilésimos (enteros), para no arrastrar errores de coma flotante.
  const diezmilesimos = Math.round(total * 10000);
  const base = Math.floor(diezmilesimos / cantidad);
  const conUnoMas = diezmilesimos - base * cantidad; // 0 .. cantidad - 1
  const grupos = [{ cantidad: cantidad - conUnoMas, unitario: base / 10000 }];
  if (conUnoMas > 0) grupos.push({ cantidad: conUnoMas, unitario: (base + 1) / 10000 });
  return grupos;
}
