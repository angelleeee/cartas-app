export type ProductType = "CARTA" | "ACCESORIO" | "GENERAL";
export type ProductStatus =
  | "EN_TRANSITO_DEPOSITO"
  | "EN_DEPOSITO"
  | "EN_TRANSITO_ARGENTINA"
  | "EN_ARGENTINA"
  | "DISPONIBLE"
  | "RESERVADO"
  | "VENDIDO";

export type Currency = "USD" | "ARS" | "CNY";
export type PurchaseItemStatus =
  | "COMPRADO"
  | "PAGADO"
  | "ENVIADO_DEPOSITO"
  | "RECIBIDO_DEPOSITO"
  | "INCLUIDO_EN_ENVIO"
  | "ENVIADO_ARGENTINA"
  | "RECIBIDO_ARGENTINA"
  | "NO_LLEGADO"
  | "DISPONIBLE"
  | "VENDIDO";
export type ShipmentType = "DEPOSITO" | "DEPOSITO_COURIER" | "INTERNACIONAL";
export type ShipmentMode = "MARITIMO" | "AEREO" | "OTRO";
export type ShipmentStatus = "PENDIENTE" | "EN_TRANSITO" | "RECIBIDO";
export type DistributionMethod = "POR_VALOR" | "POR_PESO" | "POR_CANTIDAD" | "MANUAL";
export type SaleChannel = "INSTAGRAM" | "WHATSAPP" | "MERCADO_LIBRE" | "PRESENCIAL" | "OTRO";

// Categorías fijas de cartas (se guardan en Product.sport). Se usan tanto
// para el selector de carga como para el filtro de inventario.
export const CARD_CATEGORIES = ["Fútbol", "Básquet", "Pokémon", "Tenis", "Fórmula 1", "Otros"] as const;
export type CardCategory = (typeof CARD_CATEGORIES)[number];

export interface Product {
  id: string;
  type: ProductType;
  name: string;
  quantity: number;
  status: ProductStatus;
  player?: string | null;
  set?: string | null;
  insertName?: string | null;
  parallel?: string | null;
  year?: string | null;
  sport?: string | null;
  accessoryType?: string | null;
  category?: string | null;
  photoUrl?: string | null;
  createdAt: string;
}

export interface Seller {
  id: string;
  name: string;
  platform?: string | null;
  platformUsername?: string | null;
  country?: string | null;
  contact?: string | null;
  resumen?: {
    cantidadCompras: number;
    totalGastadoUsd: number;
    precioPromedioUsd: number;
    ultimaCompra: string | null;
  };
}

export interface Customer {
  id: string;
  name: string;
  contact?: string | null;
}

export interface Order {
  id: string;
  number: string;
  date: string;
  status: string;
  totalUsd?: number;
  cantidadProductos?: number;
  vendedores?: string[];
  shipmentId?: string | null;
}

export interface Shipment {
  id: string;
  name: string;
  type: ShipmentType;
  mode: ShipmentMode;
  status: ShipmentStatus;
  shippingCost: number;
  otherCosts: number;
  currency: Currency;
  exchangeRate?: number | null;
  sellerId?: string | null;
  seller?: { id: string; name: string } | null;
  distributionMethod: DistributionMethod;
  autoDistribute: boolean;
  trackingNumber?: string | null;
  createdAt: string;
}

export interface StatsMonthPoint {
  month: string;
  comprasUsd: number;
  comprasCny: number;
  ventasUsd: number;
  gananciaUsd: number;
  gastosUsd: number;
  gananciaNetaUsd: number;
}

export interface StatsResponse {
  filtro: { month: string; sport: string | null };
  series: StatsMonthPoint[];
  mes: {
    month: string;
    comprasUsd: number;
    comprasCny: number;
    ventasUsd: number;
    gastosUsd: number;
    enviosUsd: number;
    gananciaUsd: number;
    gananciaNetaUsd: number;
  };
  porCategoria: {
    sport: string;
    comprasUsd: number;
    ventasUsd: number;
    gananciaUsd: number;
    unidadesCompradas: number;
    unidadesVendidas: number;
  }[];
  gastosPorCategoria: { category: string; usd: number; cny: number }[];
  porCobrar: {
    byCurrency: { currency: Currency; total: number; count: number }[];
    count: number;
  };
}

export interface DashboardSummary {
  valorInventarioUsd: number;
  productosEnInventario: number;
  comprasDelMesUsd: number;
  ventasDelMesUsd: number;
  gananciaDelMesUsd: number;
  gastosDelMesUsd: number;
  productosEnTransito: number;
}
