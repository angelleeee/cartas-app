/**
 * Lista de deseos: qué cartas buscan los clientes y cuáles del inventario les
 * sirven. La coincidencia es por "contiene", sin mayúsculas ni acentos, para
 * que "mbappe" encuentre a "Kylian Mbappé".
 */

export interface DeseoBuscado {
  player: string;
  set: string | null;
}

export interface CartaComparable {
  player: string | null;
  set: string | null;
}

export const normalizar = (texto: string | null | undefined) =>
  (texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export interface CartaIdentificable {
  player: string | null;
  set: string | null;
  year: string | null;
  cardNumber: string | null;
  insertName: string | null;
  parallel: string | null;
}

/** Dos copias de la misma carta tienen la misma clave ("Base" y sin insert son lo mismo). */
export function claveCarta(c: CartaIdentificable): string {
  const insert = normalizar(c.insertName);
  return [c.player, c.set, c.year, c.cardNumber, insert === "base" ? "" : insert, c.parallel].map(normalizar).join("|");
}

/** ¿La carta es lo que busca el cliente? Sin colección pedida, sirve cualquiera. */
export function coincide(deseo: DeseoBuscado, carta: CartaComparable): boolean {
  const jugador = normalizar(deseo.player);
  if (!jugador || !normalizar(carta.player).includes(jugador)) return false;
  const set = normalizar(deseo.set);
  return !set || normalizar(carta.set).includes(set);
}
