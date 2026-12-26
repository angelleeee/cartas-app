import { CURRENCY_SYMBOL, montoConAdicionales, montoCorto } from "../../../format";
import type { ExpenseRow } from "../tipos";

/** Celdas de descripción (con los adicionales) y monto de un gasto. */
export function DescripcionYMonto({ expense: e }: { expense: ExpenseRow }) {
  return (
    <>
      <td data-label="Descripción" className={`px-4 py-2.5 text-ink-muted ${e.description || e.extras.length > 0 ? "" : "tt-vacia"}`}>
        <div>{e.description ?? "—"}</div>
        {e.extras.length > 0 && (
          <ul className="text-xs mt-0.5">
            {e.extras.map((x) => (
              <li key={x.id}>
                + {x.description ?? "adicional"}: {CURRENCY_SYMBOL[x.currency ?? e.currency]}{" "}
                {montoCorto(Number(x.amount))}
              </li>
            ))}
          </ul>
        )}
      </td>
      <td data-label="Monto" className="px-4 py-2.5 whitespace-nowrap">
        {montoConAdicionales(Number(e.amount), e.currency, e.extras)}
        {(e.currency !== "USD" || e.extras.some((x) => (x.currency ?? e.currency) !== "USD")) && (
          <div className="text-xs text-ink-muted">≈ US$ {montoCorto(Number(e.amountUsd))}</div>
        )}
      </td>
    </>
  );
}
