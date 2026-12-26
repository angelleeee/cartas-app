import type { ProductStatus } from "../../api/types";

export const STATUS_LABEL: Record<ProductStatus, string> = {
  EN_TRANSITO_DEPOSITO: "En tránsito al depósito",
  EN_DEPOSITO: "En depósito",
  EN_TRANSITO_ARGENTINA: "En tránsito a Argentina",
  EN_ARGENTINA: "En Argentina",
  DISPONIBLE: "Disponible",
  RESERVADO: "Reservado",
  VENDIDO: "Vendido",
};

export const AVISO_RESERVA =
  "Todavía no figura como llegada: se anota como reserva. La llegada se marca en Gastos → Llegadas";

/** Los filtros de «Sin vender hace»: más de tantos días. */
export const ANTIGUEDADES = [30, 60, 90, 180] as const;
