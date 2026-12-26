import type { Antiguedad, Product, ProductStatus } from "../../api/types";
import type { Precio } from "../../components/PrecioModal";

export interface Facets {
  meses: string[];
  player: string[];
  set: string[];
  insertName: string[];
  parallel: string[];
}

/**
 * Un lote (sin desarmar) en Inventario: una sola fila con el título del lote y
 * cómo están sus cartas; las cartas se piden al desplegarlo.
 */
export interface FilaLote {
  tipo: "lote";
  purchaseId: string;
  lotName: string;
  seller: { name: string } | null;
  date: string;
  cartas: number; // las que coinciden con los filtros
  cartasDelLote: number; // todas las cargadas
  compradas: number | null;
  porCargar: number | null; // las que faltan cargar en Compras
  estados: Partial<Record<ProductStatus, number>>;
  // La de su carta más vieja (null: sin cartas cargadas).
  antiguedad: Antiguedad | null;
  disponibles: number;
  costoUsd: number;
  // Las cartas de todo el lote sin ninguna venta (las que se van con «Vender
  // lote»), sin importar los filtros, y lo que costaron.
  libres: number;
  libresSinLlegar: number; // de las libres, las que no están disponibles
  costoLibresUsd: number;
  // Precio anotado para vender el lote entero.
  precio: Precio | null;
  // Vendidas entre las que coinciden, y cuántas de ellas no se están mostrando.
  vendidas: number;
  ocultas: number;
  envio: Product["envio"];
  barco: Product["barco"];
}
export type FilaInventario = Product | FilaLote;

export interface AccionesFila {
  alternarSeleccion: (p: Product) => void;
  cancelarVenta: (saleId: string) => void;
  marcarDetalles: (productId: string, hasDetails: boolean) => void;
  setError: (msg: string) => void;
  setSellFor: (v: { productId: string; card: string; disponibles: number; precio: Precio | null; reservar: boolean }) => void;
  anotarPrecio: (p: Product) => void;
  setPayFor: (v: { saleId: string; buyer: string; card: string }) => void;
  editar: (productId: string) => void;
}
