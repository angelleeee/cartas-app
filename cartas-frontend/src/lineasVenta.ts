/**
 * Al cobrar una carta de varias unidades por un monto que no se divide justo
 * (10 USD por 3), el backend la guarda en dos líneas de la misma venta
 * (2 × 3.3333 y 1 × 3.3334) para que lo cobrado sume exacto. Para mostrarla,
 * se juntan en una: la cantidad se suma y los montos por unidad quedan en el
 * promedio, así cantidad × precio sigue dando el total cobrado.
 */
interface LineaVenta {
  productId: string;
  quantity: number;
  unitPriceUsd: number;
  profitUsd?: number;
  marginPct?: number;
}

export function juntarPorCarta<T extends LineaVenta>(items: T[]): T[] {
  const porCarta = new Map<string, T>();
  for (const item of items) {
    const ya = porCarta.get(item.productId);
    if (!ya) {
      porCarta.set(item.productId, item);
      continue;
    }
    const quantity = ya.quantity + item.quantity;
    const promedio = (a: number, b: number) => (Number(a) * ya.quantity + Number(b) * item.quantity) / quantity;
    const unitPriceUsd = promedio(ya.unitPriceUsd, item.unitPriceUsd);
    const junta: T = { ...ya, quantity, unitPriceUsd };
    if (ya.profitUsd != null && item.profitUsd != null) {
      junta.profitUsd = promedio(ya.profitUsd, item.profitUsd);
      junta.marginPct = unitPriceUsd > 0 ? Math.round((junta.profitUsd / unitPriceUsd) * 10000) / 100 : 0;
    }
    porCarta.set(item.productId, junta);
  }
  return [...porCarta.values()];
}
