import { montoCorto } from "../../../format";
import { usdPorCarta } from "../helpers";
import type { ExpenseRow } from "../tipos";

/**
 * Cómo quedó repartido un envío de Card Hobby. Si se borró alguna de las
 * cartas que cubría, lo repartido deja de cubrir el gasto: se avisa en vez de
 * mostrar un promedio que no es real.
 */

export function Reparto({ expense }: { expense: ExpenseRow }) {
  const lots = expense.lots ?? [];
  if (expense.distributions.length === 0 && lots.length === 0) return <span className="text-gold-dark">sin repartir</span>;

  // Cartas de lotes que todavía no se cargaron: su parte queda reservada.
  const pendientes = lots.reduce(
    (a, l) => a + Math.max((l.purchase.lotQuantity ?? 0) - l.purchase._count.items, 0),
    0
  );
  const cartas = expense.distributions.length + pendientes;
  const porCarta = cartas > 0 ? Number(expense.amountUsd) / cartas : 0;
  const repartido = expense.distributions.reduce((a, d) => a + Number(d.assignedCostUsd), 0);
  const falta = Number(expense.amountUsd) - repartido - pendientes * porCarta;

  return (
    <>
      {cartas} carta(s)
      <div className="text-xs">US$ {usdPorCarta(porCarta)} c/u</div>
      {lots.map((l, i) => (
        <div key={i} className="text-xs">
          Lote «{l.purchase.lotName || "sin nombre"}» · {l.purchase._count.items}/{l.purchase.lotQuantity ?? "?"} cargadas
        </div>
      ))}
      {falta > 0.01 && (
        <div className="text-xs text-gold-dark">
          US$ {montoCorto(falta)} sin repartir · recalculá
        </div>
      )}
    </>
  );
}
