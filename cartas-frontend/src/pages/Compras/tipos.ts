import type { Currency, PurchaseItemStatus } from "../../api/types";
import type { Paginado } from "../../usePaginacion";

// Qué se compró: una carta (con colección/insert/paralela) o un accesorio
// (toploaders, sobres, cajas...), que se carga mucho más simple.
type TipoCompra = "CARTA" | "ACCESORIO";
// En el formulario además se puede cargar un lote sin detalle: se paga el
// lote sin saber qué cartas trae y se las agrega cuando llegan.
export type TipoForm = TipoCompra | "LOTE" | "LOTE_COMPLETO";

export interface PurchaseRow {
  id: string;
  date: string;
  currency: Currency;
  exchangeRate: number;
  status: PurchaseItemStatus;
  seller: { id: string; name: string; cardhobbyId?: string | null };
  // Envío marítimo (barco) en el que viaja la compra.
  shipment: { id: string; name: string } | null;
  // Lote sin detalle: precio total en la moneda de la compra; se divide
  // siempre por la cantidad comprada, lleguen o no todas las cartas.
  isLot: boolean;
  lotName: string | null;
  // Lote completo: de qué colección es (bases o un insert), para que las
  // cartas que se carguen después ya vengan con esos datos.
  lotSport: string | null;
  lotSet: string | null;
  lotInsert: string | null;
  lotParallel: string | null;
  lotTotalOriginal: number | null;
  lotQuantity: number | null;
  // Cartas del lote que no llegaron: ocupan su lugar pero no van al inventario.
  lotMissingQty: number;
  // Lote desarmado: sus cartas se venden sueltas y ya no se muestra en Lotes.
  lotDisassembledAt: string | null;
  // Lote oculto a mano: no se muestra en Lotes, pero sigue siendo un lote.
  lotHiddenAt: string | null;
  // Precio anotado en Inventario para vender el lote entero.
  lotSalePrice?: number | string | null;
  lotSalePriceCurrency?: "ARS" | "USD" | null;
  // Envío de Card Hobby que cubre al lote (Gastos -> Recalcular).
  lotShipping: { expense: { date: string; amount: number; currency: Currency } } | null;
  items: {
    id: string;
    quantity: number;
    unitPriceOriginal: number;
    unitPriceUsd: number;
    // Parte del envío repartida sobre esta carta (Gastos -> Recalcular).
    envioUsd: number;
    status: PurchaseItemStatus;
    product: {
      id: string;
      type: TipoCompra | "GENERAL";
      name: string;
      description?: string | null;
      sport?: string | null;
      set?: string | null;
      cardNumber?: string | null;
      language?: string | null;
      hasDetails?: boolean;
      insertName?: string | null;
      parallel?: string | null;
      player?: string | null;
      // Venta (reserva o cobrada) de esta carta: si tiene, ya no se puede
      // vender de nuevo con el lote.
      saleItems?: { id: string }[];
    };
  }[];
}

// Colección del checklist de referencia (estilo Beckett): cada colección
// trae SUS inserts y SUS paralelas.
export interface CardSetRef {
  id: string;
  name: string;
  sport?: string | null;
  year?: string | null;
  brand?: string | null;
  inserts: string[];
  parallels: string[];
  // Cartas guardadas de cada parte del set: { "Base": 120, "Downtown": 30 }.
  cardCounts?: Record<string, number>;
}

// Estados de llegada que se pueden marcar sobre un lote entero.
export type EstadoLlegadaLote = "ENVIADO_DEPOSITO" | "RECIBIDO_DEPOSITO" | "NO_LLEGADO";

// Una carta del lote. Un lote puede traer cartas de distintas colecciones y
// jugadores, así que cada una tiene sus propios datos.
export interface CardValues {
  player: string;
  set: string;
  cardNumber: string;
  // Idioma de la edición: solo se pide para Pokémon.
  language: string;
  insertName: string;
  parallel: string;
  sport: string;
}
export interface CardDraft extends CardValues {
  uid: number;
}

// Opciones de los selectores de colección/insert/paralela (estilo checklist),
// compartidas por el formulario y las ventanas de lote y de edición.
export interface ChecklistOpts {
  setOptionsFor: (sport: string) => string[];
  playerOptionsFor: (sport: string) => string[];
  findSet: (name: string) => CardSetRef | undefined;
  allInserts: string[];
  allParallels: string[];
}

export type ItemCompra = PurchaseRow["items"][number];
/** La compra de una fila de la tabla: sin sus otras cartas, solo cuántas son. */
export type CompraDeFila = Omit<PurchaseRow, "items"> & { itemsCount: number };
/** Una fila de la tabla de Compras: una carta, con la compra a la que pertenece. */
type FilaCompra = ItemCompra & { purchase: CompraDeFila };
interface ResumenMes {
  counts: Partial<Record<PurchaseItemStatus, number>>;
  totalMesCny: number;
  totalMesUsd: number;
}
export type PaginaCompras = Paginado<FilaCompra> & { resumen: ResumenMes };

export interface AccionesListado {
  eliminar: (purchaseId: string, esLoteSinDetalle?: boolean) => void;
  quitarItem: (p: CompraDeFila, item: ItemCompra) => void;
  marcarLlegadaLote: (lote: PurchaseRow, status: EstadoLlegadaLote) => void;
  desarmarLote: (lote: PurchaseRow, desarmar: boolean) => void;
  ocultarLote: (lote: PurchaseRow, ocultar: boolean) => void;
  setCargarLote: (lote: PurchaseRow) => void;
  setEditarLote: (lote: PurchaseRow) => void;
  setVenderLote: (lote: PurchaseRow) => void;
  setEditarItem: (v: { p: CompraDeFila; item: ItemCompra }) => void;
  editarLoteDe: (purchaseId: string) => void;
  marcarDetalles: (productId: string, hasDetails: boolean) => void;
  setError: (msg: string) => void;
}
