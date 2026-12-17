import type { SaleChannel } from "../../api/types";

export const CHANNEL_LABEL: Record<SaleChannel, string> = {
  INSTAGRAM: "Instagram",
  WHATSAPP: "WhatsApp",
  MERCADO_LIBRE: "Mercado Libre",
  PRESENCIAL: "Presencial",
  OTRO: "Otro",
};

// Monedas que hay que convertir para ver cada precio en USD. La tasa se
// guarda como "cuántas unidades equivalen a 1 USD" (igual que en Compras).
export const MONEDAS_CONVERTIBLES = ["ARS"] as const;
