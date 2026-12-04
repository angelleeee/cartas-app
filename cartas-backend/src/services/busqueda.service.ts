import { normalizar } from "./wishes.service";

/**
 * Los filtros de texto de Inventario, sin importar tildes ni mayúsculas:
 * "julian alvarez" encuentra a "Julián Álvarez". La base no sabe ignorar
 * tildes, así que la comparación se hace acá.
 */
export interface TextoDeProducto {
  name: string;
  player: string | null;
  sport: string | null;
  set: string | null;
  insertName: string | null;
  parallel: string | null;
}

export interface FiltrosDeTexto {
  search?: string; // en nombre, jugador, colección o insert
  player?: string; // parte del nombre alcanza
  sport?: string;
  set?: string;
  insertName?: string;
  parallel?: string;
}

const EXACTOS = ["sport", "set", "insertName", "parallel"] as const;

export const hayFiltroDeTexto = (f: FiltrosDeTexto) =>
  [f.search, f.player, ...EXACTOS.map((c) => f[c])].some((v) => normalizar(v) !== "");

export function coincideTexto(filtros: FiltrosDeTexto, p: TextoDeProducto): boolean {
  const search = normalizar(filtros.search);
  if (search && ![p.name, p.player, p.set, p.insertName].some((v) => normalizar(v).includes(search))) return false;
  const player = normalizar(filtros.player);
  if (player && !normalizar(p.player).includes(player)) return false;
  return EXACTOS.every((campo) => {
    const pedido = normalizar(filtros[campo]);
    return !pedido || normalizar(p[campo]) === pedido;
  });
}
