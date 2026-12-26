import type { RefObject } from "react";
import type { Product } from "../../../api/types";
import { montoCompleto, CURRENCY_SYMBOL } from "../../../format";
import { AVISO_RESERVA } from "../constantes";
import type { AccionesFila } from "../tipos";
import { esPendiente, sumar, seReserva, claseVender, precioDe } from "../unidades";

/**
 * Ventas de un producto con stock (ej: 40 carpetas): el botón para vender
 * mientras queden unidades libres, cada venta pendiente con su comprador y
 * cuántas lleva, y cuántas ya se cobraron.
 */
export function VentasConStock({
  p,
  cardName,
  disponibles,
  acciones,
}: {
  p: Product;
  cardName: string;
  disponibles: number;
  acciones: RefObject<AccionesFila>;
}) {
  const ventas = p.saleItems ?? [];
  const pendientes = ventas.filter(esPendiente);
  const cobradas = ventas.filter((v) => !esPendiente(v));
  return (
    <div className="flex flex-col gap-1.5 items-start">
      {disponibles > 0 && (
        <button
          onClick={() => acciones.current.setSellFor({ productId: p.id, card: cardName, disponibles, precio: precioDe(p), reservar: seReserva(p) })}
          className={claseVender(seReserva(p))}
          title={seReserva(p) ? AVISO_RESERVA : undefined}
        >
          {seReserva(p) ? "Reservar" : "Vender"}
        </button>
      )}
      {pendientes.map((v) => (
        <div key={v.id} className="flex flex-col gap-0.5">
          <span className="text-xs text-gold-dark whitespace-nowrap">
            ⏳ {v.sale.buyerName} · {v.quantity > 1 ? `${v.quantity} × ` : ""}
            {CURRENCY_SYMBOL[v.sale.currency]} {montoCompleto(v.unitPriceOriginal)}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() =>
                acciones.current.setPayFor({
                  saleId: v.sale.id,
                  buyer: v.sale.buyerName ?? "",
                  card: v.quantity > 1 ? `${v.quantity} × ${cardName}` : cardName,
                })
              }
              className="text-xs border border-positive/40 text-positive rounded-md px-2 py-0.5 hover:bg-positive-soft"
            >
              Marcar pagado
            </button>
            <button
              onClick={() => acciones.current.cancelarVenta(v.sale.id)}
              className="text-xs text-ink-muted hover:text-negative"
              title="Cancelar esta venta: sus unidades vuelven a estar disponibles"
            >
              Cancelar
            </button>
          </div>
        </div>
      ))}
      {cobradas.length > 0 && (
        <span
          className="text-xs text-positive"
          title={cobradas
            .map((v) => `${v.sale.buyerName ?? "Sin comprador"}: ${v.quantity} × US$ ${montoCompleto(v.unitPriceUsd)}`)
            .join("\n")}
        >
          ✓ {sumar(cobradas)} cobrada{sumar(cobradas) === 1 ? "" : "s"}
        </span>
      )}
    </div>
  );
}
