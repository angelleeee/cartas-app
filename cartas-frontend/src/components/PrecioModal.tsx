import { useEffect, useState } from "react";
import { api } from "../api/client";
import { traerTasa } from "../api/tasas";
import type { Currency } from "../api/types";
import { Modal } from "./Modal";
import { CURRENCY_SYMBOL, enPesos, montoCorto } from "../format";

export type MonedaDePrecio = Extract<Currency, "ARS" | "USD">;
export interface Precio {
  amount: number;
  currency: MonedaDePrecio;
}

/**
 * Anotar a cuánto se ofrece una carta, o un lote entero: en pesos o en
 * dólares. Después se usa de entrada al venderla. Muestra lo que costó, para
 * ver cuánto queda, y el valor en la otra moneda al dólar de hoy.
 */
export function PrecioModal({
  ruta,
  nombre,
  etiqueta = "Precio",
  actual,
  costoUsd,
  onClose,
  onDone,
}: {
  // A dónde se guarda: /products/<id>/price o /purchases/lots/<id>/price.
  ruta: string;
  nombre: string;
  // "Precio" para una carta; «Precio del lote (total)» para un lote.
  etiqueta?: string;
  actual: Precio | null;
  // Lo que costó una unidad (compra + envío), en USD.
  costoUsd: number | null;
  onClose: () => void;
  onDone: (precio: Precio | null) => void;
}) {
  const [monto, setMonto] = useState(actual ? String(actual.amount) : "");
  const [moneda, setMoneda] = useState<MonedaDePrecio>(actual?.currency ?? "ARS");
  const [tasa, setTasa] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // La cotización sirve para pasar los pesos a dólares y ver la ganancia.
  useEffect(() => {
    traerTasa("ARS")
      .then((t) => setTasa(t.unidadesPorDolar))
      .catch(() => undefined);
  }, []);

  const valor = Number(monto);
  const hayValor = monto.trim() !== "" && Number.isFinite(valor) && valor >= 0;
  const enUsd = !hayValor ? null : moneda === "USD" ? valor : tasa ? valor / tasa : null;
  const ganancia = enUsd != null && costoUsd != null && costoUsd > 0 ? enUsd - costoUsd : null;

  async function guardar(quitar = false) {
    setErr(null);
    if (!quitar && !hayValor) return setErr("Poné el precio.");
    setSaving(true);
    try {
      await api.put(ruta, quitar ? { amount: null } : { amount: valor, currency: moneda });
      onDone(quitar ? null : { amount: valor, currency: moneda });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No se pudo guardar el precio.");
      setSaving(false);
    }
  }

  const cls = "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";

  return (
    <Modal title={`${etiqueta} · ${nombre}`} onClose={onClose}>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          guardar();
        }}
      >
        <div className="flex gap-2">
          <input
            className={cls}
            type="number"
            step="any"
            min="0"
            autoFocus
            placeholder={`${etiqueta} (${CURRENCY_SYMBOL[moneda]})`}
            aria-label="Precio"
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
          />
          <div className="flex shrink-0 rounded-md border border-border overflow-hidden" role="group" aria-label="Moneda">
            {(["ARS", "USD"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMoneda(m)}
                aria-pressed={moneda === m}
                className={`px-3 text-sm ${moneda === m ? "bg-ink text-white" : "bg-surface text-ink-muted hover:text-ink"}`}
              >
                {m === "ARS" ? "Pesos" : "USD"}
              </button>
            ))}
          </div>
        </div>

        <div className="text-xs text-ink-muted border-t border-border pt-2 space-y-0.5">
          {costoUsd != null && costoUsd > 0 && <div>Costo: <b className="text-ink">US$ {montoCorto(costoUsd)}</b> (con envío)</div>}
          {hayValor && (
            <div>
              {!tasa ? (
                "No hay cotización del dólar cargada."
              ) : moneda === "ARS" ? (
                <>≈ US$ {montoCorto(valor / tasa)} al dólar de hoy (${montoCorto(tasa)})</>
              ) : (
                <>
                  ≈ <b className="text-ink">${montoCorto(enPesos(valor, tasa))}</b> al dólar de hoy (${montoCorto(tasa)})
                </>
              )}
            </div>
          )}
          {ganancia != null && (
            <div>
              Ganancia aprox.:{" "}
              <b className={ganancia >= 0 ? "text-positive" : "text-negative"}>
                {ganancia >= 0 ? "+" : "−"}US$ {montoCorto(Math.abs(ganancia))}
              </b>
            </div>
          )}
        </div>

        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          {actual ? (
            <button type="button" onClick={() => guardar(true)} disabled={saving} className="text-sm text-negative hover:underline disabled:opacity-50">
              Quitar precio
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
              Cancelar
            </button>
            <button disabled={saving} className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50">
              {saving ? "Guardando..." : "Guardar"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
