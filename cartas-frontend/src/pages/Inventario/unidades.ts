import type { Product, ProductSaleItem } from "../../api/types";
import type { Precio } from "../../components/PrecioModal";
import type { FilaInventario, FilaLote } from "./tipos";

// La venta activa de una carta: la reserva pendiente, o la venta cobrada.
export const ventaDe = (p: Product) => p.saleItems?.[0];
export const esPendiente = (v: ProductSaleItem) => v.sale.status === "PENDIENTE";
export const sumar = (vs: ProductSaleItem[]) => vs.reduce((a, v) => a + (v.quantity ?? 1), 0);

/**
 * Unidades de un producto. `quantity` es lo que queda en inventario (ya sin lo
 * cobrado); de eso, lo reservado en ventas pendientes todavía no se puede
 * volver a vender. Una carta tiene 1 en total; un producto con stock (ej: 40
 * carpetas) tiene más y se vende de a una o de a varias.
 */
export function unidadesDe(p: Product) {
  const ventas = p.saleItems ?? [];
  const reservadas = sumar(ventas.filter(esPendiente));
  const vendidas = sumar(ventas.filter((v) => !esPendiente(v)));
  return {
    total: p.quantity + vendidas,
    disponibles: Math.max(p.quantity - reservadas, 0),
    reservadas,
    vendidas,
  };
}
export const esConStock = (p: Product) => unidadesDe(p).total > 1;

export const esLote = (f: FilaInventario): f is FilaLote => "tipo" in f && f.tipo === "lote";
export const sePuedeVender = (p: Product) => unidadesDe(p).disponibles > 0;
// Solo se vende lo que está disponible; lo que todavía no llegó se reserva.
export const seReserva = (p: Product) => p.status !== "DISPONIBLE";

/** El botón «Vender»; «Reservar» va en dorado para distinguirlo de un vistazo. */
export const claseVender = (reservar: boolean) =>
  `text-xs border rounded-md px-2.5 py-1 ${
    reservar
      ? "border-gold-soft text-gold-dark hover:bg-gold-soft/40"
      : "border-border text-ink-muted hover:bg-paper hover:text-ink"
  }`;

/** El precio anotado de una carta, si lo tiene. */
export const precioDe = (p: Product): Precio | null =>
  p.salePrice != null && p.salePriceCurrency ? { amount: Number(p.salePrice), currency: p.salePriceCurrency } : null;
