import { montoCorto, numero } from "../../format";
import { TIPOS, OTROS_TIPOS, LLEGADAS } from "./constantes";
import type { EstadoLlegada } from "./tipos";

export const tipoLabel = (c: string) =>
  TIPOS.find((t) => t.value === c)?.label ?? OTROS_TIPOS[c] ?? c.replace(/_/g, " ");

// Montos por carta: con muchas cartas quedan en centavos, así que se muestran
// con más decimales para no redondear a 0.01.
// Lo que le toca a cada carta suele ser chico: por debajo de 10 centavos se ven 4 decimales.
export const usdPorCarta = (n: number) => (n > 0 && n < 0.1 ? numero(n, { min: 4, max: 4 }) : montoCorto(n));

// Una carta que está en un envío pagado ya salió del vendedor: si venía en
// "No enviado" (o en cualquier estado intermedio), se muestra "En camino".
export const estadoInicial = (status: string): EstadoLlegada =>
  LLEGADAS.some((l) => l.value === status) ? (status as EstadoLlegada) : "ENVIADO_DEPOSITO";
