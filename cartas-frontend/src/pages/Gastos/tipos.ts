import type { Currency } from "../../api/types";
import type { Paginado } from "../../usePaginacion";

export interface ExpenseRow {
  id: string;
  category: string;
  description: string | null;
  amount: number;
  extras: {
    id: string;
    description: string | null;
    amount: number;
    // Sin moneda: la del gasto.
    currency: Currency | null;
    exchangeRate: number | null;
  }[];
  currency: Currency;
  // USD que equivale 1 unidad de la moneda original (ver currency.service).
  exchangeRate: number;
  amountUsd: number;
  date: string;
  isPersonal: boolean;
  // Código de seguimiento del envío: se completa cuando el vendedor lo manda.
  trackingCode: string | null;
  seller: { id: string; name: string } | null;
  // Envío marítimo al que pertenece el gasto (se carga desde Envíos marítimos).
  shipment: { id: string; name: string } | null;
  distributions: { productId: string; assignedCostUsd: number }[];
  // Lotes sin detalle que cubre el envío (cuentan por su cantidad).
  lots: { purchase: { lotName: string | null; lotQuantity: number | null; _count: { items: number } } }[];
  // Cuándo se dio por terminado el envío desde Llegadas (botón Completado).
  arrivalsCompletedAt: string | null;
}

export type PaginaGastos = Paginado<ExpenseRow> & { resumen: { totalNegocioUsd: number } };

// Una fila de "gastos adicionales" del envío: descripción + monto, en su
// moneda (puede no ser la del envío: la aduana se suele pagar en pesos).
export interface ExtraDraft {
  uid: number;
  description: string;
  amount: string;
  currency: Currency;
  // Cuántas unidades de su moneda son 1 USD (solo si no es la del envío).
  unitsPerUsd: string;
}

export interface Candidato {
  productId: string;
  name: string;
  player: string | null;
  sport: string | null;
  set: string | null;
  insertName: string | null;
  parallel: string | null;
  quantity: number;
  purchaseDate: string;
  vendedor: string | null;
  unitPriceUsd: number;
  incluida: boolean;
}

export interface CandidatosResponse {
  expense: {
    id: string;
    date: string;
    amount: number;
    currency: Currency;
    amountUsd: number;
    category: string;
    seller: { id: string; name: string } | null;
  };
  rango: { days: number; desde: string; hasta: string; opciones: number[] };
  cards: Candidato[];
  // Lotes sin detalle del rango: se eligen enteros y cuentan por su cantidad
  // comprada, aunque todavía no tengan cartas cargadas.
  lotes: LoteCandidato[];
}

interface LoteCandidato {
  purchaseId: string;
  name: string;
  purchaseDate: string;
  vendedor: string | null;
  cantidad: number;
  cargadas: number;
  noLlegaron: number;
  incluido: boolean;
}

/**
 * Los tres estados que se marcan a mano. Van sobre las cartas del envío, no
 * sobre el gasto: el gasto es solo la forma de agruparlas por vendedor y tanda.
 * "Vendido" no está: lo pone la venta cuando se cobra.
 */
export type EstadoLlegada = "ENVIADO_DEPOSITO" | "RECIBIDO_DEPOSITO" | "NO_LLEGADO";

export interface ArrivalCard {
  itemId: string;
  productId: string;
  name: string;
  player: string | null;
  sport: string | null;
  set: string | null;
  insertName: string | null;
  parallel: string | null;
  quantity: number;
  purchaseDate: string;
  status: string;
}

export interface ArrivalLote {
  purchaseId: string;
  name: string;
  purchaseDate: string;
  cantidad: number;
  cargadas: number;
  noLlegaron: number;
  status: string;
}

export interface ArrivalsResponse {
  expense: {
    id: string;
    arrivalsCompletedAt: string | null;
    date: string;
    amount: number;
    currency: Currency;
    amountUsd: number;
    category: string;
    seller: { id: string; name: string } | null;
  };
  cards: ArrivalCard[];
  lotes: ArrivalLote[];
}
