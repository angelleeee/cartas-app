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
export type ShipmentType = "DEPOSITO" | "INTERNACIONAL";
export type ShipmentMode = "MARITIMO" | "AEREO" | "OTRO";
export type ShipmentStatus = "PENDIENTE" | "EN_TRANSITO" | "RECIBIDO";
export type DistributionMethod = "POR_VALOR" | "POR_PESO" | "POR_CANTIDAD" | "MANUAL";
export type SaleChannel = "INSTAGRAM" | "WHATSAPP" | "MERCADO_LIBRE" | "PRESENCIAL" | "OTRO";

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
  distributionMethod: DistributionMethod;
  autoDistribute: boolean;
  trackingNumber?: string | null;
  createdAt: string;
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
