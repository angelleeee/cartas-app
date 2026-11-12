/**
 * Paginación del lado del servidor: cada lista recibe `page` y `pageSize` y
 * devuelve `{ items, total, page, pageSize }`, así solo viaja la página que
 * se ve. Sin `page` en la consulta, las rutas siguen devolviendo la lista
 * entera (la usan otras pantallas y exportaciones).
 */
export const TAMANIO_POR_DEFECTO = 50;
const TAMANIO_MAXIMO = 200;

export interface Pagina {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
}

const entero = (v: unknown) => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isFinite(n) ? Math.floor(n) : NaN;
};

/** ¿La consulta pide una página? */
export const pidePagina = (query: Record<string, unknown>) => query.page !== undefined;

export function leerPagina(query: Record<string, unknown>): Pagina {
  const pageSizeLeido = entero(query.pageSize);
  const pageSize =
    pageSizeLeido >= 1 ? Math.min(pageSizeLeido, TAMANIO_MAXIMO) : TAMANIO_POR_DEFECTO;
  const pageLeida = entero(query.page);
  const page = pageLeida >= 1 ? pageLeida : 1;
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

/**
 * Una página pasada del final (por ejemplo, después de borrar el último
 * registro de la última página) se lleva a la última que existe.
 */
export function ajustarPagina(p: Pagina, total: number): Pagina {
  const ultima = Math.max(1, Math.ceil(total / p.pageSize));
  if (p.page <= ultima) return p;
  return { ...p, page: ultima, skip: (ultima - 1) * p.pageSize };
}

export function paginado<T, R extends object = {}>(items: T[], total: number, p: Pagina, extra?: R) {
  return { items, total, page: p.page, pageSize: p.pageSize, ...(extra ?? ({} as R)) };
}
