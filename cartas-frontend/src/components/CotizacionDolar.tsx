import { cotizacionElegida, montoCompleto } from "../format";

/**
 * "1 USD = $ [1575]": la cotización con que se pasa un pago en pesos a USD.
 * Viene con el dólar blue del día y se puede cambiar; vale solo para ese pago,
 * no toca la tasa guardada.
 */
export function CotizacionDolar({
  texto,
  delDia,
  deDolarhoy,
  onChange,
}: {
  /** Lo escrito a mano; null mientras se use la del día. */
  texto: string | null;
  delDia: number | null;
  deDolarhoy: boolean;
  onChange: (texto: string | null) => void;
}) {
  const elegida = cotizacionElegida(texto, delDia);
  const editada = delDia !== null && elegida !== delDia;

  return (
    <div className="text-xs text-ink-muted">
      <label className="flex items-center gap-1.5">
        <span className="whitespace-nowrap">1 USD = $</span>
        <input
          type="text"
          inputMode="decimal"
          value={texto ?? (delDia !== null ? String(delDia) : "")}
          onChange={(e) => onChange(e.target.value)}
          placeholder="ej: 1500"
          aria-label="Cotización: cuántos pesos es 1 USD"
          className={`w-24 border rounded-md px-2 py-1 text-xs text-ink bg-surface focus:outline-none focus:ring-2 focus:ring-gold/40 ${
            elegida === null ? "border-negative/40" : "border-border"
          }`}
        />
      </label>
      <div className="mt-1">
        {delDia === null ? (
          "No se pudo traer la cotización del dólar: escribila a mano."
        ) : editada ? (
          <>
            Editada · {deDolarhoy ? "blue de hoy" : "última tasa cargada"}: $ {montoCompleto(delDia)}{" "}
            <button type="button" onClick={() => onChange(null)} className="text-gold-dark hover:underline">
              usar
            </button>
          </>
        ) : deDolarhoy ? (
          <>
            Dólar blue venta de hoy, de{" "}
            <a href="https://dolarhoy.com/" target="_blank" rel="noreferrer" className="text-gold-dark hover:underline">
              dolarhoy
            </a>
          </>
        ) : (
          "dolarhoy no respondió: es la última tasa cargada a mano"
        )}
      </div>
    </div>
  );
}
