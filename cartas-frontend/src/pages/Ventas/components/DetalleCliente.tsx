import type { Currency } from "../../../api/types";
import { fechaCorta, montoCorto } from "../../../format";
import { Modal } from "../../../components/Modal";
import { conMoneda, telefonoWhatsapp } from "../../../aviso";
import type { SaleRow, Fila, GrupoCliente } from "../tipos";
import { filasDe } from "../filas";

/**
 * El pedido completo de un cliente: qué cartas tiene reservadas, a cuánto cada
 * una y cuánto suma. Desde acá se le avisa por WhatsApp, se registra el pago de
 * cada venta o se anula.
 */
export function DetalleCliente({
  grupo,
  tasaDe,
  onClose,
  onCobrar,
  onAnular,
  onAvisar,
  onCobrarTodo,
}: {
  grupo: GrupoCliente;
  tasaDe: (moneda: Currency) => number | null;
  onClose: () => void;
  onCobrar: (sale: SaleRow, fila: Fila) => void;
  onAnular: (saleId: string) => void;
  onAvisar: () => void;
  onCobrarTodo: () => void;
}) {
  const telefono = telefonoWhatsapp(grupo.contacto);

  return (
    <Modal title={`Pedido de ${grupo.nombre}`} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted mb-3">
        <span>{grupo.contacto ?? "sin contacto"}</span>
        <span>
          {grupo.cartas} carta(s) en {grupo.ventas.length} venta(s)
        </span>
        <span>
          Esperando desde {fechaCorta(grupo.desde)}
        </span>
        {grupo.blocked && (
          <span className="bg-negative-soft text-negative px-1.5 py-0.5 rounded">bloqueado</span>
        )}
      </div>

      <div className="space-y-3">
        {grupo.ventas.map((s) => {
          const filas = filasDe(s);
          const total = filas.reduce((a, f) => a + f.acordado, 0);
          return (
            <div key={s.id} className="border border-border rounded-lg overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-paper px-3 py-2 border-b border-border">
                <span className="text-xs text-ink-muted">
                  Venta del {fechaCorta(s.date)} ·{" "}
                  {conMoneda(total, s.currency)}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onCobrar(s, filas[0])}
                    className="text-xs border border-positive/40 text-positive rounded-md px-2 py-1 hover:bg-positive-soft"
                  >
                    Marcar pagado
                  </button>
                  <button
                    onClick={() => onAnular(s.id)}
                    className="text-xs border border-border text-ink-muted rounded-md px-2 py-1 hover:border-negative/40 hover:text-negative"
                    title="Anular esta venta"
                  >
                    Anular
                  </button>
                </div>
              </div>
              <table className="w-full text-sm">
                <tbody>
                  {filas.map((f) => (
                    <tr key={f.key} className="border-b border-border last:border-0">
                      <td className="px-3 py-2">
                        <div>{f.titulo}</div>
                        <div className="text-xs text-ink-muted">{f.detalle}</div>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap align-top">
                        <div>{conMoneda(f.acordado, s.currency)}</div>
                        {s.currency !== "USD" && (
                          <div className="text-xs text-ink-muted">
                            {tasaDe(s.currency)
                              ? `≈ US$ ${montoCorto(f.acordado / tasaDe(s.currency)!)}`
                              : `falta tasa ${s.currency}`}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border mt-4 pt-3">
        <span className="font-medium">
          Total: {grupo.totales.map(([moneda, monto]) => conMoneda(monto, moneda)).join(" + ")}
        </span>
        <div className="flex items-center gap-2">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cerrar
          </button>
          <button
            onClick={onCobrarTodo}
            className="text-sm px-4 py-2 rounded-md border border-positive/40 text-positive font-medium hover:bg-positive-soft"
          >
            Todo pagado
          </button>
          <button
            onClick={onAvisar}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft"
            title={
              telefono
                ? "Arma el listado y lo abre en WhatsApp"
                : "Arma el listado; vas a tener que escribir el teléfono"
            }
          >
            Avisar por WhatsApp
          </button>
        </div>
      </div>
    </Modal>
  );
}
