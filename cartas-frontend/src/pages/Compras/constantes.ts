import type { PurchaseItemStatus } from "../../api/types";
import type { EstadoLlegadaLote } from "./tipos";

// Estado del envío de cada carta. Acá solo se muestra (para filtrar la
// tabla): la llegada se marca desde Gastos -> Llegadas, envío por envío, y
// "Vendido" lo pone sola la venta cuando se cobra.
export const STATUS_LABELS: Record<PurchaseItemStatus, string> = {
  COMPRADO: "No enviado",
  ENVIADO_DEPOSITO: "Enviado",
  RECIBIDO_DEPOSITO: "Llegado",
  NO_LLEGADO: "No llegó",
  VENDIDO: "Vendido",
  // estados heredados del modelo completo (no se usan en la UI)
  PAGADO: "Pagado",
  INCLUIDO_EN_ENVIO: "En envío",
  ENVIADO_ARGENTINA: "Enviado a Argentina",
  RECIBIDO_ARGENTINA: "Recibido en Argentina",
  DISPONIBLE: "Disponible",
};
// Los 4 estados que se manejan a mano (los que ofrece el filtro).
export const STATUS_MANUALES: PurchaseItemStatus[] = ["COMPRADO", "ENVIADO_DEPOSITO", "RECIBIDO_DEPOSITO", "NO_LLEGADO"];

export const LLEGADAS_LOTE: { value: EstadoLlegadaLote; label: string; activo: string }[] = [
  { value: "ENVIADO_DEPOSITO", label: "En camino", activo: "bg-gold-soft text-gold-dark border-gold-soft" },
  { value: "RECIBIDO_DEPOSITO", label: "Llegó", activo: "bg-positive-soft text-positive border-positive/30" },
  { value: "NO_LLEGADO", label: "No llegó", activo: "bg-negative-soft text-negative border-negative/30" },
];

export const MAX_CARTAS_LOTE = 50;

export const inputCls =
  "border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40";

export const modalInputCls =
  "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";
