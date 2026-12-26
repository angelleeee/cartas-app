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
export type SaleChannel = "INSTAGRAM" | "WHATSAPP" | "MERCADO_LIBRE" | "PRESENCIAL" | "OTRO";

// Categorías fijas de cartas (se guardan en Product.sport). Se usan tanto
// para el selector de carga como para el filtro de inventario.
// A qué mes van las ventas y los gastos en Estadísticas: al de compra de la
// carta ("por pedido") o al mes en que pasó cada cosa.
export type StatsVista = "compra" | "caja";

export const CARD_CATEGORIES = ["Fútbol", "Básquet", "Pokémon", "Tenis", "Fórmula 1", "Marvel", "Otros"] as const;
export type CardCategory = (typeof CARD_CATEGORIES)[number];

// Venta asociada a una carta del inventario (reserva pendiente o ya cobrada).
export interface ProductSaleItem {
  id: string;
  // Unidades de esta venta (una carta es 1; de un producto con stock, varias).
  quantity: number;
  // Precio por unidad.
  unitPriceOriginal: number;
  unitPriceUsd: number;
  sale: {
    id: string;
    status: string;
    buyerName?: string | null;
    buyerContact?: string | null;
    currency: Currency;
    paidDate?: string | null;
  };
}

/** Hace cuánto está una carta sin vender. Solo tiene días lo que ya llegó. */
export interface Antiguedad {
  situacion: "EN_ARGENTINA" | "EN_CAMINO" | "NO_LLEGO";
  dias: number | null;
  desde: "LLEGADA" | "COMPRA" | "CARGA" | null;
  fecha: string | null;
}

export interface Product {
  id: string;
  type: ProductType;
  name: string;
  quantity: number;
  status: ProductStatus;
  saleItems?: ProductSaleItem[];
  player?: string | null;
  set?: string | null;
  cardNumber?: string | null;
  language?: string | null;
  hasDetails?: boolean;
  // Me la regalaron: no tiene compra ni costo.
  isGift?: boolean;
  // Precio al que se ofrece una unidad (pesos o dólares), si se anotó.
  salePrice?: number | string | null;
  salePriceCurrency?: "ARS" | "USD" | null;
  // Envío de Card Hobby en el que vino (su grupo en Gastos).
  envio?: { id: string; date: string; seller: { name: string } | null } | null;
  // Envío marítimo (barco) en el que viaja la compra de la carta.
  barco?: { id: string; name: string } | null;
  // Hace cuánto está sin vender (null: ya se vendió).
  antiguedad?: Antiguedad | null;
  // Lo que costó una unidad, con el envío (y gastos propios) ya repartidos.
  costo?: { compraUsd: number; envioUsd: number; gastosUsd: number; costoRealUnitarioUsd: number };
  insertName?: string | null;
  parallel?: string | null;
  year?: string | null;
  sport?: string | null;
  accessoryType?: string | null;
  category?: string | null;
  description?: string | null;
  createdAt: string;
}

export interface Seller {
  id: string;
  name: string;
  // Cuántas veces se le compró (viene en la lista de vendedores).
  compras?: number;
  // Número de vendedor en CardHobby: con él, el nombre es link a su perfil.
  cardhobbyId?: string | null;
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
  blocked: boolean;
  // Cuántas cartas tiene anotadas en su lista de deseos.
  deseos?: number;
  resumen?: {
    ventasConcretadas: number;
    ventasPendientes: number;
    totalCompradoUsd: number;
  };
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

export interface StatsMonthPoint {
  month: string;
  comprasUsd: number;
  comprasCny: number;
  ventasUsd: number;
  gananciaUsd: number;
  gastosUsd: number;
  gastoTotalUsd: number; // compras + gastos del mes
  gananciaNetaUsd: number; // ventas − gasto total
}

export interface StatsResponse {
  filtro: { month: string; sport: string | null; vista: StatsVista };
  series: StatsMonthPoint[];
  mes: {
    month: string;
    comprasUsd: number;
    comprasCny: number;
    ventasUsd: number;
    gastosUsd: number;
    // Parte de los gastos que ya está dentro del costo real de las cartas.
    gastosImputadosUsd: number;
    enviosUsd: number;
    gananciaUsd: number;
    gastoTotalUsd: number; // compras + gastos del mes
  gananciaNetaUsd: number; // ventas − gasto total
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
}

interface CuantoStock {
  cartas: number;
  usd: number;
}

export interface DashboardSummary {
  productosEnInventario: number;
  // Cartas + envíos del mes (cada envío una sola vez).
  comprasDelMesUsd: number;
  comprasCartasUsd: number;
  comprasEnviosUsd: number;
  ventasDelMesUsd: number;
  gananciaDelMesUsd: number;
  // Gastos que no son envíos (los envíos ya están en compras).
  gastosDelMesUsd: number;
  // Lo no vendido, a costo real. `sinCargar` ya está adentro; `noLlegaron`, no.
  inmovilizado: CuantoStock & {
    enCamino: CuantoStock;
    disponible: CuantoStock;
    reservado: CuantoStock;
    sinCargar: CuantoStock;
    noLlegaron: CuantoStock;
    viejas: CuantoStock & { productos: number; dias: number };
  };
  // Ventas anotadas que todavía no se cobraron, por cliente (el que más espera primero).
  porCobrar: {
    clientes: number;
    totales: Partial<Record<Currency, number>>;
    lista: { nombre: string; desde: string; cartas: number; totales: Partial<Record<Currency, number>> }[];
  };
  ultimasVentas: { id: string; fecha: string; comprador: string; detalle: string; cobradoUsd: number; gananciaUsd: number }[];
  lotesPorCargar: {
    total: number;
    lista: { id: string; nombre: string; vendedor: string; fecha: string; cargadas: number; cantidad: number | null; faltan: number }[];
  };
  // Lo comprado a cada vendedor desde siempre (sin envíos).
  vendedores: {
    id: string;
    name: string;
    cardhobbyId: string | null;
    compras: number;
    cartas: number;
    gastadoUsd: number;
    ultima: string;
  }[];
  // Envíos marítimos que todavía no llegaron.
  barcos: { id: string; name: string; status: "PENDIENTE" | "EN_TRANSITO"; departureDate: string | null; cartas: number }[];
}

// Carta que busca un cliente (lista de deseos).
export interface CustomerWish {
  id: string;
  customerId: string;
  player: string;
  set: string | null;
  notes: string | null;
  createdAt: string;
}

// Carta del inventario que le sirve a alguien de la lista de deseos.
export interface WishMatchProduct {
  id: string;
  player: string | null;
  set: string | null;
  year: string | null;
  cardNumber: string | null;
  insertName: string | null;
  parallel: string | null;
  status: ProductStatus;
}

export interface WishMatch {
  wish: CustomerWish;
  customer: { id: string; name: string; contact: string | null };
  products: WishMatchProduct[];
}

// Aviso de Compras: un cliente busca una de las cartas que se acaban de cargar.
export interface WishAlert {
  customer: { id: string; name: string };
  wish: CustomerWish;
  player: string;
}
