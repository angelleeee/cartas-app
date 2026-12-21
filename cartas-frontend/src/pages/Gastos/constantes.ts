import type { Currency } from "../../api/types";
import type { EstadoLlegada } from "./tipos";

export const campoCls =
  "border border-border rounded-md px-3 py-2 text-sm w-full bg-surface focus:outline-none focus:ring-2 focus:ring-gold/40";

// Columnas de la tabla de adicionales (cuando hay lugar; si no, se apilan).
export const COLUMNAS_ADICIONAL = "@xl:grid-cols-[minmax(0,1fr)_11rem_9.5rem_5.5rem_1.5rem]";

// Los tipos de gasto que se pueden elegir. Es una lista cerrada. El envío
// marítimo no está: se anota dentro de su envío, en Envíos marítimos.
export const TIPOS = [
  { value: "CARDHOBBY", label: "Card Hobby (envío de compras)" },
  { value: "ENVIO_CHINA_ARGENTINA", label: "Envío de China a Argentina" },
  { value: "ENVIO_DEPOSITO_COURIER", label: "Envío de depósito a courier" },
  { value: "PAGINA_AMARILLA", label: "Página amarilla" },
] as const;

// Tipos que ya no se eligen acá pero aparecen en la lista (gastos viejos o
// cargados desde un envío marítimo).
export const OTROS_TIPOS: Record<string, string> = {
  ENVIO_MARITIMO: "Envío marítimo",
  EMBALAJE: "Embalaje",
  ADUANA: "Aduana",
  OTROS: "Otros",
  USO_PERSONAL: "Uso personal",
};

// Los envíos que se reparten entre las cartas eligiéndolas en "Recalcular" y
// cuyas cartas se marcan en "Llegadas".
// Card Hobby busca por vendedor; Página amarilla, entre todas las compras de
// las fechas cercanas.
export const SE_REPARTEN = ["CARDHOBBY", "PAGINA_AMARILLA"];

// Solo los envíos admiten gastos adicionales además del costo del envío.
export const CON_GASTOS_ADICIONALES = ["ENVIO_MARITIMO", "ENVIO_CHINA_ARGENTINA", "ENVIO_DEPOSITO_COURIER"];

export const EMPTY = {
  category: "CARDHOBBY" as string,
  // Solo para gastos de Card Hobby: a qué vendedor corresponden.
  sellerId: "",
  description: "",
  trackingCode: "",
  amount: "",
  currency: "CNY" as Currency,
  unitsPerUsd: "",
  isPersonal: false,
};

export const RANGO_LABEL: Record<number, string> = {
  3: "3 días",
  7: "1 semana",
  15: "15 días",
  30: "1 mes",
  60: "2 meses",
};

export const LLEGADAS: { value: EstadoLlegada; label: string; activo: string }[] = [
  { value: "ENVIADO_DEPOSITO", label: "En camino", activo: "bg-gold-soft text-gold-dark border-gold-soft" },
  { value: "RECIBIDO_DEPOSITO", label: "Llegó", activo: "bg-positive-soft text-positive border-positive/30" },
  { value: "NO_LLEGADO", label: "No llegó", activo: "bg-negative-soft text-negative border-negative/30" },
];
