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
  // Solo para el buscador.
  cardNumber?: string | null;
  language?: string | null;
  year?: string | null;
  brand?: string | null;
  team?: string | null;
  description?: string | null;
}

export interface FiltrosDeTexto {
  // Una o varias palabras, en cualquier orden y de cualquier dato de la carta:
  // "lautaro national treasure" son los Lautaro de National Treasure.
  search?: string;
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
  const palabras = normalizar(filtros.search).split(" ").filter(Boolean);
  if (palabras.length > 0) {
    const datos = [
      p.name,
      p.player,
      p.sport,
      p.set,
      p.insertName,
      p.parallel,
      p.cardNumber && `#${p.cardNumber}`,
      p.language,
      p.year,
      p.brand,
      p.team,
      p.description,
    ];
    const texto = normalizar(datos.filter(Boolean).join(" "));
    if (!palabras.every((palabra) => texto.includes(palabra))) return false;
  }
  const player = normalizar(filtros.player);
  if (player && !normalizar(p.player).includes(player)) return false;
  return EXACTOS.every((campo) => {
    const pedido = normalizar(filtros[campo]);
    return !pedido || normalizar(p[campo]) === pedido;
  });
}
