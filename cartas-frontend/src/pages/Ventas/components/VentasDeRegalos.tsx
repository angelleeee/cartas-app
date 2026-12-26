import { enMoneda, montoCompleto, fechaCorta } from "../../../format";
import type { SaleRow } from "../tipos";
import { esPendiente, filasDe } from "../filas";

/**
 * Las ventas de cartas que me regalaron: se anotan desde acá, cargando los datos
 * de la carta, porque no vienen de ninguna compra. No tienen costo, así que lo
 * cobrado es todo ganancia. Se cobran y se anulan como cualquier otra.
 */
export function VentasDeRegalos({
  ventas,
  onVender,
  onCobrar,
  onAnular,
}: {
  ventas: SaleRow[];
  onVender: () => void;
  onCobrar: (v: { saleId: string; card: string; buyer: string }) => void;
  onAnular: (saleId: string) => void;
}) {
  const cobradas = ventas.filter((s) => !esPendiente(s));
  const ganadoUsd = cobradas.reduce((a, s) => a + s.items.reduce((b, i) => b + Number(i.unitPriceUsd) * i.quantity, 0), 0);
  const aCobrar = ventas.length - cobradas.length;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <p className="text-sm text-ink-muted">
          Cartas que te regalaron: no tienen costo, todo lo cobrado es ganancia.
          {ventas.length > 0 && (
            <>
              {" "}
              Ganaste <b className="text-positive">US$ {montoCompleto(Math.round(ganadoUsd * 100) / 100)}</b>
              {aCobrar > 0 && ` · ${aCobrar} a cobrar`}.
            </>
          )}
        </p>
        <button
          onClick={onVender}
          className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft"
        >
          + Vender un regalo
        </button>
      </div>
      <div className="bg-surface border border-border rounded-lg overflow-x-auto">
        <table className="tabla-tarjetas w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Fecha</th>
              <th className="px-4 py-2.5 font-medium">Carta</th>
              <th className="px-4 py-2.5 font-medium">Comprador</th>
              <th className="px-4 py-2.5 font-medium">Precio</th>
              <th className="px-4 py-2.5 font-medium">Cobrado</th>
              <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {ventas.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-ink-muted">
                  Todavía no anotaste ventas de cartas de regalo.
                </td>
              </tr>
            )}
            {ventas.flatMap((s) =>
              filasDe(s).map((f) => {
                const comprador = s.customer?.name ?? s.buyerName ?? "Sin comprador anotado";
                return (
                  <tr key={f.key} className="border-b border-border last:border-0">
                    <td data-label="Fecha" className="px-4 py-2.5 whitespace-nowrap">{fechaCorta(s.date)}</td>
                    <td className="tt-titulo px-4 py-2.5">
                      <div>{f.titulo}</div>
                      <div className="text-xs text-ink-muted">{f.detalle}</div>
                    </td>
                    <td data-label="Comprador" className="px-4 py-2.5">{comprador}</td>
                    <td data-label="Precio" className="px-4 py-2.5 whitespace-nowrap">{enMoneda(f.acordado, s.currency)}</td>
                    <td data-label="Cobrado" className="px-4 py-2.5 whitespace-nowrap">
                      {esPendiente(s) ? (
                        <span className="text-xs text-gold-dark">⏳ a cobrar</span>
                      ) : (
                        <span className="text-positive">US$ {montoCompleto(f.cobradoUsd)}</span>
                      )}
                    </td>
                    <td className="tt-acciones px-4 py-2.5 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-2">
                        {esPendiente(s) && (
                          <button
                            onClick={() => onCobrar({ saleId: s.id, card: f.titulo, buyer: comprador })}
                            className="text-xs border border-positive/40 text-positive rounded-md px-2 py-1 hover:bg-positive-soft"
                          >
                            Me pagó
                          </button>
                        )}
                        <button
                          onClick={() => onAnular(s.id)}
                          className="text-xs text-ink-muted hover:text-negative"
                          title="Anular la venta: la carta queda disponible en Inventario (desde ahí la podés editar o borrar)"
                        >
                          Anular
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
