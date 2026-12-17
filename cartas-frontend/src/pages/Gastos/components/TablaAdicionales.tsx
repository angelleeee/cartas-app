import type { Currency } from "../../../api/types";
import { montoCorto } from "../../../format";
import { newExtra, extraUsd, cambiarMonedaExtra } from "../adicionales";
import { campoCls, COLUMNAS_ADICIONAL } from "../constantes";
import type { ExtraDraft } from "../tipos";
import { MontoYMoneda, Cotizacion } from "./CamposDelGasto";

/**
 * Los gastos adicionales de un envío como una tablita: descripción, monto con
 * su moneda, cotización (solo si no es la del envío ni dólares) y cuánto es en
 * dólares. Se usa al cargar el gasto y al editarlo.
 */
export function TablaAdicionales({
  extras,
  setExtras,
  monedaEnvio,
  unitsEnvio,
}: {
  extras: ExtraDraft[];
  setExtras: React.Dispatch<React.SetStateAction<ExtraDraft[]>>;
  monedaEnvio: Currency;
  // Cotización del envío (unidades por dólar), para lo que va en su moneda.
  unitsEnvio: number;
}) {
  const patchExtra = (uid: number, p: Partial<Omit<ExtraDraft, "uid">>) =>
    setExtras((xs) => xs.map((x) => (x.uid === uid ? { ...x, ...p } : x)));
  const agregar = () => setExtras((xs) => [...xs, newExtra(monedaEnvio)]);

  return (
    <div className="@container rounded-lg border border-border bg-paper/60 p-3 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-sm font-medium">Gastos adicionales</span>
        <span className="text-xs text-ink-muted">Aduana, embalaje, courier… cada uno en su moneda. Se suman al envío.</span>
      </div>

      {extras.length > 0 && (
        <div className={`hidden @xl:grid ${COLUMNAS_ADICIONAL} gap-2 px-0.5 text-xs text-ink-muted`}>
          <span>Descripción</span>
          <span>Monto</span>
          <span>Cotización</span>
          <span className="text-right">En dólares</span>
          <span />
        </div>
      )}

      {extras.map((x) => {
        const usd = Number(x.amount) > 0 ? extraUsd(x, { currency: monedaEnvio, unitsPerUsd: unitsEnvio }) : null;
        return (
          <div
            key={x.uid}
            className={`grid grid-cols-[minmax(0,1fr)_auto_1.5rem] ${COLUMNAS_ADICIONAL} items-center gap-2 border-b border-border/60 pb-2 last:border-0 @xl:border-0 @xl:pb-0`}
          >
            <input
              placeholder="Descripción (ej: aduana)"
              value={x.description}
              onChange={(e) => patchExtra(x.uid, { description: e.target.value })}
              className={`${campoCls} col-span-2 @xl:col-span-1`}
            />
            <button
              type="button"
              onClick={() => setExtras((xs) => xs.filter((o) => o.uid !== x.uid))}
              className="order-none @xl:order-last text-ink-muted hover:text-negative text-sm"
              title="Quitar este gasto adicional"
            >
              ✕
            </button>
            <div className="col-span-3 @xl:col-span-1">
              <MontoYMoneda
                amount={x.amount}
                onAmount={(v) => patchExtra(x.uid, { amount: v })}
                currency={x.currency}
                onMoneda={(c) => cambiarMonedaExtra(x, c, patchExtra)}
                placeholder="Monto"
                ariaMoneda="Moneda del gasto adicional"
              />
            </div>
            <div>
              {x.currency !== monedaEnvio && x.currency !== "USD" ? (
                <Cotizacion
                  value={x.unitsPerUsd}
                  onChange={(v) => patchExtra(x.uid, { unitsPerUsd: v })}
                  currency={x.currency}
                  compacta
                />
              ) : (
                <span className="text-xs text-ink-muted">
                  {x.currency === "USD" ? "—" : "La del envío"}
                </span>
              )}
            </div>
            <span className="col-span-2 @xl:col-span-1 text-sm text-right whitespace-nowrap">
              {usd != null ? (
                <span className="text-ink-muted">US$ {montoCorto(usd)}</span>
              ) : Number(x.amount) > 0 ? (
                <span className="text-xs text-negative">Falta cotización</span>
              ) : null}
            </span>
          </div>
        );
      })}

      <button type="button" onClick={agregar} className="text-sm text-gold-dark hover:underline">
        + Agregar gasto adicional
      </button>
    </div>
  );
}
