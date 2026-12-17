import type { Product } from "../api/types";

/** «Vender», «Reservar» o las dos, según si las cartas están disponibles. */
export function accionDeVenta(cards: Product[]) {
  const sinLlegar = cards.filter((c) => c.status !== "DISPONIBLE").length;
  if (sinLlegar === 0) return "Vender";
  return sinLlegar === cards.length ? "Reservar" : "Vender / reservar";
}
