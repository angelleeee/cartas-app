import { httpError } from "../middleware/errorHandler";

/**
 * Rango UTC de un mes "YYYY-MM". Las fechas de compra se guardan a medianoche
 * UTC del día elegido, así que el rango coincide con comparar los primeros 7
 * caracteres de la fecha ISO, que es como filtraba antes el navegador.
 */
export function rangoDelMes(month: string) {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) throw httpError(400, "El mes tiene que venir como YYYY-MM.");
  const [anio, mes] = [Number(m[1]), Number(m[2])];
  if (mes < 1 || mes > 12) throw httpError(400, "Mes inválido.");
  return { gte: new Date(Date.UTC(anio, mes - 1, 1)), lt: new Date(Date.UTC(anio, mes, 1)) };
}
