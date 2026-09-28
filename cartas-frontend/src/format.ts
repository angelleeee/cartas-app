/**
 * Muestra un monto tal como se cargó, sin redondearlo: si el precio tiene
 * centavos (o más decimales) se ven todos. Dos decimales como mínimo, para que
 * un precio redondo igual se lea como plata, y cuatro como máximo, que es
 * hasta donde lo guarda la base.
 */
export function montoExacto(n: number | string): string {
  const v = Number(n);
  if (!Number.isFinite(v)) return "0.00";
  const decimales = (String(v).split(".")[1] ?? "").length;
  return v.toFixed(Math.min(Math.max(decimales, 2), 4));
}

// Las ventas se cobran en dólares o pesos; el yuan aparece solo en compras y envíos.
export const CURRENCY_SYMBOL: Record<"CNY" | "USD" | "ARS", string> = {
  CNY: "¥",
  USD: "US$",
  ARS: "$",
};
