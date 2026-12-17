import type { Paginado } from "../../usePaginacion";
import type { Currency, SaleChannel } from "../../api/types";

export interface SaleRow {
  id: string;
  date: string;
  channel: SaleChannel;
  status: string;
  currency: Currency;
  buyerName: string | null;
  buyerContact: string | null;
  customerId: string | null;
  customer: { id: string; name: string; contact: string | null; blocked: boolean } | null;
  // Nombres de sus cartas que todavía no figuran como llegadas (solo en las pendientes).
  sinLlegar?: string[];
  items: {
    productId: string;
    quantity: number;
    unitPriceOriginal: number;
    unitPriceUsd: number;
    profitUsd: number;
    marginPct: number;
    // Costo real por unidad (compra + envío) congelado al cobrar la venta.
    costRealUsdSnapshot?: number;
    product: {
      name: string;
      player?: string | null;
      sport?: string | null;
      set?: string | null;
      insertName?: string | null;
      parallel?: string | null;
    };
  }[];
}

/** Una fila de la tabla: una carta suelta, o un lote vendido entero. */
export interface Fila {
  key: string;
  titulo: string;
  detalle: string;
  acordado: number;
  costoUsd: number;
  cobradoUsd: number;
  gananciaUsd: number;
  acciones: boolean;
}

/** Un cliente en Concretadas: sus ventas cobradas y lo que suman. */
export interface GrupoConcretado {
  key: string;
  nombre: string;
  contacto: string | null;
  cantidadVentas: number;
  cartas: number;
  cobradoUsd: number;
  gananciaUsd: number;
  ultimaVenta: string;
  ventas: SaleRow[];
}
export type PaginaConcretadas = Paginado<GrupoConcretado> & { totalVentas: number };

/**
 * Todo lo que un mismo cliente tiene a concretar. En la tabla de pendientes
 * aparecía una fila por carta y el mismo comprador se repetía decenas de
 * veces; acá cada cliente es una sola fila y el detalle se abre aparte.
 */
export interface GrupoCliente {
  key: string;
  nombre: string;
  contacto: string | null;
  blocked: boolean;
  ventas: SaleRow[];
  cartas: number;
  totales: [Currency, number][];
  desde: string;
}

export type Vista = "PENDIENTES" | "CONCRETADAS" | "REGALOS";
