import { useCallback, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";

/** Lo que devuelve el servidor cuando se le pide una página. */
export interface Paginado<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export const TAMANIOS_PAGINA = [25, 50, 100] as const;
const TAMANIO_POR_DEFECTO = 50;

const entero = (v: string | null) => {
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
};

/**
 * Página y filas por página de una tabla, guardadas en la URL
 * (`?page=2&pageSize=50`) para que sobrevivan a recargar y al botón Atrás.
 *
 * `filtros` es cualquier texto que cambie cuando cambia un filtro o la
 * búsqueda: en ese momento se vuelve a la página 1. La vuelta es inmediata
 * (en el mismo dibujo ya se pide la página 1), así no se pide primero la
 * página vieja con el filtro nuevo.
 */
export function usePaginacion(filtros: string) {
  const [params, setParams] = useSearchParams();
  const pageUrl = entero(params.get("page"));
  const sizeUrl = entero(params.get("pageSize"));
  const pageSize = (TAMANIOS_PAGINA as readonly number[]).includes(sizeUrl) ? sizeUrl : TAMANIO_POR_DEFECTO;

  const filtrosPrevios = useRef(filtros);
  const cambiaronFiltros = filtrosPrevios.current !== filtros;
  const page = cambiaronFiltros ? 1 : pageUrl >= 1 ? pageUrl : 1;

  // Estable entre dibujos (no cambia al tipear en otro lado de la página),
  // para que una lista memorizada que recibe setPage/setPageSize no se redibuje.
  const cambiar = useCallback(
    (cambios: { page?: number; pageSize?: number }, replace = false) => {
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (cambios.page !== undefined) p.set("page", String(cambios.page));
          if (cambios.pageSize !== undefined) p.set("pageSize", String(cambios.pageSize));
          return p;
        },
        { replace }
      );
    },
    [setParams]
  );
  const setPage = useCallback((n: number) => cambiar({ page: n }), [cambiar]);
  const setPageSize = useCallback((n: number) => cambiar({ page: 1, pageSize: n }), [cambiar]);

  useEffect(() => {
    if (!cambiaronFiltros) return;
    filtrosPrevios.current = filtros;
    if (params.has("page") && pageUrl !== 1) cambiar({ page: 1 }, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtros]);

  return {
    page,
    pageSize,
    /** Para sumar a la consulta: `page=2&pageSize=50`. */
    query: `page=${page}&pageSize=${pageSize}`,
    setPage,
    setPageSize,
    /**
     * El servidor puede devolver otra página que la pedida (si la pedida ya
     * no existe, o al saltar a un registro): la URL pasa a decir esa.
     */
    sincronizar: (r: { page: number }) => {
      if (r.page !== page) cambiar({ page: r.page }, true);
    },
  };
}
