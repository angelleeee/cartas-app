import { api } from "./client";

/** El saldo de yuanes, calculado en el servidor desde los cambios y lo gastado en CNY. */
export interface SaldoYuan {
  yuan: number;
  costoUsd: number;
  /** Tasa promedio ponderada de lo que queda (¥ por 1 USD); null si no queda saldo. */
  unitsPerUsd: number | null;
  faltantes: { tipo: "compra" | "gasto"; id: string; date: string; faltan: number }[];
  /** El saldo inicial: lo de antes de él no suma ni descuenta. */
  inicial: { id: string; date: string } | null;
}

export interface CambioYuan {
  id: string;
  date: string;
  createdAt: string;
  contact: string;
  yuan: number;
  unitsPerUsd: number;
  pesos: number | null;
  blue: number | null;
  isInitial: boolean;
  usd: number;
  /** false: es anterior al saldo inicial y no suma (ya está dentro de él). */
  cuenta: boolean;
}

export interface ResumenContacto {
  contacto: string;
  cambios: number;
  yuan: number;
  costoUsd: number;
  unitsPerUsd: number;
}

export interface Yuanes {
  saldo: SaldoYuan;
  cambios: CambioYuan[];
  contactos: ResumenContacto[];
}

export const traerSaldoYuan = () => api.get<SaldoYuan>("/yuan/saldo");

/** Pagando en pesos: (yuanes / pesos) * blue. */
export const unitsPerUsdDesdePesos = (yuan: number, pesos: number, blue: number) =>
  yuan > 0 && pesos > 0 && blue > 0 ? (yuan / pesos) * blue : null;

/** Rango creíble de ¥ por 1 USD (igual que en el servidor): fuera de él, casi seguro es un error de carga. */
export const TASA_MINIMA = 3;
export const TASA_MAXIMA = 15;
