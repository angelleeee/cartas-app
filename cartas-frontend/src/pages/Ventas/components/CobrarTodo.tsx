import { useState } from "react";
import { api } from "../../../api/client";
import type { Currency } from "../../../api/types";
import { cotizacionElegida, enMoneda, montoCompleto, pesosAUsd } from "../../../format";
import { AvisoSinLlegar } from "../../../components/PayModal";
import { CotizacionDolar } from "../../../components/CotizacionDolar";
import { Modal } from "../../../components/Modal";
import type { GrupoCliente } from "../tipos";
import { filasDe } from "../filas";

/**
 * "Me pagó todo": cobra juntas todas las ventas pendientes de un cliente, cada
 * una por lo acordado. Las que se acordaron en pesos pasan a USD con la
 * cotización de la página (dólar blue venta de dolarhoy), que se puede cambiar
 * para este pago.
 */
export function CobrarTodo({
  grupo,
  tasaDe,
  deDolarhoy,
  onClose,
  onDone,
}: {
  grupo: GrupoCliente;
  tasaDe: (moneda: Currency) => number | null;
  /** true si la cotización de los pesos es el blue de dolarhoy de hoy. */
  deDolarhoy: boolean;
  onClose: () => void;
  onDone: (cobradas: number) => void;
}) {
  // La cotización escrita a mano para este pago; null = la del día.
  const [cotizacion, setCotizacion] = useState<string | null>(null);
  const [paidDate, setPaidDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const tasaArs = cotizacionElegida(cotizacion, tasaDe("ARS"));
  const pagos = grupo.ventas.map((s) => {
    const acordado = s.items.reduce((a, i) => a + Number(i.unitPriceOriginal) * i.quantity, 0);
    const tasa = s.currency === "ARS" ? tasaArs : tasaDe(s.currency);
    const usd = s.currency === "USD" ? acordado : tasa ? pesosAUsd(acordado, tasa) : null;
    return { sale: s, titulo: filasDe(s).map((f) => f.titulo).join(", "), acordado, usd };
  });
  const sinLlegar = grupo.ventas.flatMap((s) => s.sinLlegar ?? []);
  const faltaTasa = pagos.some((p) => p.usd == null);
  const totalUsd = Math.round(pagos.reduce((a, p) => a + (p.usd ?? 0), 0) * 1000) / 1000;

  async function confirmar() {
    setSaving(true);
    setErr(null);
    try {
      const r = await api.post<{ cobradas: number }>("/sales/pay-batch", {
        pagos: pagos.map((p) => ({ saleId: p.sale.id, amountUsd: p.usd })),
        paidDate,
        marcarLlegada: sinLlegar.length > 0,
      });
      onDone(r.cobradas);
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  return (
    <Modal title={`Todo pagado · ${grupo.nombre}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          Se cobran juntas sus <b>{pagos.length} venta(s)</b> pendientes, cada una por lo acordado. Lo que fue en pesos
          se pasa a USD.
        </p>
        <ul className="border border-border rounded-md divide-y divide-border max-h-64 overflow-y-auto text-sm">
          {pagos.map((p) => (
            <li key={p.sale.id} className="px-3 py-2 flex items-start justify-between gap-3">
              <span className="min-w-0 truncate" title={p.titulo}>
                {p.titulo}
              </span>
              <span className="text-right whitespace-nowrap">
                <span>{enMoneda(p.acordado, p.sale.currency)}</span>
                {p.sale.currency !== "USD" && (
                  <span className="block text-xs text-ink-muted">
                    {p.usd != null ? `≈ US$ ${montoCompleto(p.usd)}` : `falta tasa ${p.sale.currency}`}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div>
              Total: <b>US$ {montoCompleto(totalUsd)}</b>
            </div>
            {pagos.some((p) => p.sale.currency === "ARS") && (
              <div className="mt-1">
                <CotizacionDolar
                  texto={cotizacion}
                  delDia={tasaDe("ARS")}
                  deDolarhoy={deDolarhoy}
                  onChange={setCotizacion}
                />
              </div>
            )}
          </div>
          <input
            type="date"
            value={paidDate}
            onChange={(e) => setPaidDate(e.target.value)}
            aria-label="Fecha del pago"
            className="border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40"
          />
        </div>
        <AvisoSinLlegar nombres={sinLlegar} />
        {faltaTasa && <p className="text-negative text-sm">Falta la cotización del dólar para pasar los pesos a USD.</p>}
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cancelar
          </button>
          <button
            onClick={confirmar}
            disabled={saving || faltaTasa}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving ? "Guardando..." : sinLlegar.length > 0 ? "Ya llegó todo: marcar y cobrar" : "Confirmar pago"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
