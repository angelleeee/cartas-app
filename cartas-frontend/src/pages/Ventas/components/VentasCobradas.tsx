import { fechaCorta } from "../../../format";
import type { SaleRow } from "../tipos";
import { CHANNEL_LABEL } from "../constantes";
import { filasDe, dosDecimales, margen } from "../filas";

/**
 * El detalle de las ventas cobradas de un cliente (al desplegar su renglón en
 * Concretadas): una sola tabla, con una fila por venta (una carta suelta o un
 * lote entero), para que los montos queden en columna y se puedan comparar.
 */
export function VentasCobradas({ ventas, onAnular }: { ventas: SaleRow[]; onAnular: (saleId: string) => void }) {
  const filas = ventas.flatMap((s) => filasDe(s).map((f) => ({ s, f })));
  const total = filas.reduce(
    (a, { f }) => ({
      costoUsd: a.costoUsd + f.costoUsd,
      cobradoUsd: a.cobradoUsd + f.cobradoUsd,
      gananciaUsd: a.gananciaUsd + f.gananciaUsd,
    }),
    { costoUsd: 0, cobradoUsd: 0, gananciaUsd: 0 }
  );
  const num = "px-3 py-2 text-right whitespace-nowrap tabular-nums";
  const colorGanancia = (n: number) => (n >= 0 ? "text-positive" : "text-negative");

  return (
    <div className="border border-border rounded-lg overflow-x-auto bg-surface">
      <table className="tabla-tarjetas w-full text-sm">
        <thead className="bg-paper border-b border-border text-xs text-ink-muted">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Fecha</th>
            <th className="px-3 py-2 text-left font-medium">Carta</th>
            <th className="px-3 py-2 text-right font-medium" title="Lo que costó: compra + envío repartido">
              Costo
            </th>
            <th className="px-3 py-2 text-right font-medium">Cobrado</th>
            <th className="px-3 py-2 text-right font-medium">Ganancia</th>
            <th className="px-3 py-2 text-right font-medium">Margen</th>
            <th className="px-3 py-2 w-px"></th>
          </tr>
        </thead>
        <tbody>
          {filas.map(({ s, f }) => (
            <tr key={f.key} className="border-b border-border last:border-0 align-top">
              <td data-label="Fecha" className="px-3 py-2 whitespace-nowrap">
                <div>{fechaCorta(s.date)}</div>
                <div className="text-xs text-ink-muted">{CHANNEL_LABEL[s.channel] ?? s.channel}</div>
              </td>
              <td className="tt-titulo px-3 py-2">
                <div>{f.titulo}</div>
                <div className="text-xs text-ink-muted truncate max-w-xs" title={f.detalle}>
                  {f.detalle}
                </div>
              </td>
              <td data-label="Costo" className={`${num} text-ink-muted`}>US$ {dosDecimales(f.costoUsd)}</td>
              <td data-label="Cobrado" className={num}>US$ {dosDecimales(f.cobradoUsd)}</td>
              <td data-label="Ganancia" className={`${num} ${colorGanancia(f.gananciaUsd)}`}>US$ {dosDecimales(f.gananciaUsd)}</td>
              <td data-label="Margen" className={`${num} ${colorGanancia(f.gananciaUsd)}`}>{margen(f.gananciaUsd, f.cobradoUsd)}</td>
              <td className={`px-3 py-2 text-right ${f.acciones ? "tt-acciones" : "tt-vacia"}`}>
                {f.acciones && (
                  <button
                    onClick={() => onAnular(s.id)}
                    className="text-xs text-ink-muted hover:text-negative"
                    title="Anular esta venta: la carta vuelve a estar disponible"
                  >
                    Anular
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
        {filas.length > 1 && (
          <tfoot className="bg-paper border-t border-border font-medium">
            <tr>
              <td className="px-3 py-2" colSpan={2}>
                Total
              </td>
              <td data-label="Costo" className={`${num} text-ink-muted`}>US$ {dosDecimales(total.costoUsd)}</td>
              <td data-label="Cobrado" className={num}>US$ {dosDecimales(total.cobradoUsd)}</td>
              <td data-label="Ganancia" className={`${num} ${colorGanancia(total.gananciaUsd)}`}>US$ {dosDecimales(total.gananciaUsd)}</td>
              <td data-label="Margen" className={`${num} ${colorGanancia(total.gananciaUsd)}`}>
                {margen(total.gananciaUsd, total.cobradoUsd)}
              </td>
              <td className="tt-vacia"></td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
