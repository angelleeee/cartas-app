import type { ProductSaleItem } from "../../../api/types";
import { montoCompleto, CURRENCY_SYMBOL } from "../../../format";
import { AVISO_RESERVA } from "../constantes";
import { claseVender } from "../unidades";

/**
 * Estado de venta de una carta: se puede vender (o reservar, si no llegó), está reservada esperando el
 * pago, o ya se cobró.
 */
export function SaleCell({
  venta,
  reservar,
  onSell,
  onPay,
  onCancel,
}: {
  venta: ProductSaleItem | undefined;
  reservar: boolean; // todavía no está disponible
  onSell: () => void;
  onPay: () => void;
  onCancel: () => void;
}) {
  if (!venta) {
    return (
      <button
        onClick={onSell}
        className={claseVender(reservar)}
        title={reservar ? AVISO_RESERVA : undefined}
      >
        {reservar ? "Reservar" : "Vender"}
      </button>
    );
  }
  const { sale } = venta;
  if (sale.status === "PENDIENTE") {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-xs text-gold-dark">
          ⏳ {sale.buyerName} · {CURRENCY_SYMBOL[sale.currency]} {montoCompleto(venta.unitPriceOriginal)}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            onClick={onPay}
            className="text-xs border border-positive/40 text-positive rounded-md px-2 py-0.5 hover:bg-positive-soft"
          >
            Marcar pagado
          </button>
          <button
            onClick={onCancel}
            className="text-xs text-ink-muted hover:text-negative"
            title="Cancelar venta (el comprador se arrepintió)"
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }
  // PAGADO / CONFIRMADA
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-xs text-positive">
        ✓ {sale.buyerName ?? "Vendida"} · US$ {montoCompleto(venta.unitPriceUsd)}
      </span>
      <button onClick={onCancel} className="text-xs text-ink-muted hover:text-negative" title="Anular venta">
        ✕
      </button>
    </div>
  );
}
