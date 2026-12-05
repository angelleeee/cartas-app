import type { Seller } from "./api/types";

/**
 * Los vendedores a los que más veces se les compró, primero (los empates, por
 * nombre). Para los selectores: el que se busca suele ser uno de los de siempre.
 */
export const porFrecuencia = (sellers: Seller[]) =>
  [...sellers].sort((a, b) => (b.compras ?? 0) - (a.compras ?? 0) || a.name.localeCompare(b.name));

/** "Nombre · 26%": qué parte de todas las compras fueron a ese vendedor. */
export function etiquetaVendedor(s: Seller, todos: Seller[]) {
  if (!s.compras) return s.name;
  const total = todos.reduce((a, v) => a + (v.compras ?? 0), 0);
  const parte = Math.round((s.compras / total) * 100);
  return `${s.name} · ${parte < 1 ? "<1" : parte}%`;
}
