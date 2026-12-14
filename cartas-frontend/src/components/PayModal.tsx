import { useEffect, useState } from "react";
import { api } from "../api/client";
import { traerTasa } from "../api/tasas";
import type { Currency } from "../api/types";
import { CURRENCY_SYMBOL, montoExacto, pesosAUsd } from "../format";
import { Modal } from "./Modal";

/**
 * Solo se vende lo que está disponible: si alguna carta no figura como llegada,
 * avisa que al confirmar el pago también se marca su llegada.
 */
export function AvisoSinLlegar({ nombres }: { nombres: string[] }) {
  if (nombres.length === 0) return null;
  return (
    <p className="text-xs bg-gold-soft/50 text-gold-dark border border-gold-soft rounded-md px-3 py-2">
      ⚠{" "}
      {nombres.length === 1 ? (
        <>
          <b>{nombres[0]}</b> todavía no figura como llegada.
        </>
      ) : (
        <>
          <b>{nombres.length} cartas</b> todavía no figuran como llegadas
          {nombres.length <= 5 && <>: {nombres.join(", ")}</>}.
        </>
      )}{" "}
      Si ya {nombres.length === 1 ? "la tenés" : "las tenés"}, al confirmar se {nombres.length === 1 ? "marca" : "marcan"} como{" "}
      {nombres.length === 1 ? "llegada" : "llegadas"} y se {nombres.length === 1 ? "cobra" : "cobran"}. Si no, cancelá.
    </p>
  );
}

/**
 * "Me pagó": cierra una venta pendiente. Viene completo con lo acordado; si fue
 * en pesos se pasa solo a USD con el dólar blue (venta) del día. Se puede
 * cambiar si pagó otro monto o en otra moneda. Recién en ese momento la venta
 * cuenta como ingreso y se calcula la ganancia.
 */
export function PayModal({
  card,
  buyer,
  saleId,
  onClose,
  onDone,
}: {
  card: string;
  buyer: string;
  saleId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [moneda, setMoneda] = useState<"USD" | "ARS">("ARS");
  const [monto, setMonto] = useState("");
  const [tasa, setTasa] = useState<{ pesosPorDolar: number | null; deDolarhoy: boolean } | null>(null);
  const [paidDate, setPaidDate] = useState(new Date().toISOString().slice(0, 10));
  // Cartas de la venta que no figuran como llegadas: se marcan al cobrar.
  const [sinLlegar, setSinLlegar] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cls = "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";

  useEffect(() => {
    let vigente = true;
    api
      .get<{ currency: Currency; sinLlegar: string[]; items: { quantity: number; unitPriceOriginal: number }[] }>(
        `/sales/${saleId}`
      )
      .then((s) => {
        if (!vigente) return;
        const acordado = s.items.reduce((a, i) => a + Number(i.unitPriceOriginal) * i.quantity, 0);
        setMoneda(s.currency === "USD" ? "USD" : "ARS");
        if (acordado > 0) setMonto(String(acordado));
        setSinLlegar(s.sinLlegar);
      })
      .catch(() => undefined);
    traerTasa("ARS")
      .then((r) => vigente && setTasa({ pesosPorDolar: r.unidadesPorDolar, deDolarhoy: r.deDolarhoy }))
      .catch(() => vigente && setTasa({ pesosPorDolar: null, deDolarhoy: false }));
    return () => {
      vigente = false;
    };
  }, [saleId]);

  // 0 vale: una carta regalada o que no se cobró igual cierra la venta.
  const valor = monto.trim() === "" ? NaN : Number(monto);
  const amountUsd =
    moneda === "USD" ? valor : tasa?.pesosPorDolar && valor >= 0 ? pesosAUsd(valor, tasa.pesosPorDolar) : null;

  async function submit() {
    if (!(valor >= 0)) return setErr(`Poné el monto recibido en ${moneda === "USD" ? "dólares" : "pesos"}.`);
    if (amountUsd == null) return setErr("No hay cotización del dólar para pasar los pesos a USD.");
    setSaving(true);
    setErr(null);
    try {
      await api.put(`/sales/${saleId}/pay`, { amountUsd, paidDate, marcarLlegada: sinLlegar.length > 0 });
      onDone();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Registrar pago · ${card}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          {buyer ? <>Pago de <b>{buyer}</b>. </> : null}Viene con lo acordado; si te pagó en pesos se pasa solo a
          USD. Cambialo si te pagó otro monto. Recién ahora cuenta como ingreso y se calcula la ganancia.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <input
            className={cls}
            type="number"
            step="any"
            min="0"
            placeholder={`Monto recibido (${CURRENCY_SYMBOL[moneda]})`}
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
          />
          <select
            className={cls}
            value={moneda}
            onChange={(e) => setMoneda(e.target.value as "USD" | "ARS")}
            aria-label="Moneda en que pagó"
          >
            <option value="ARS">Pesos (ARS)</option>
            <option value="USD">Dólares (USD)</option>
          </select>
          <input
            className={`${cls} col-span-2 sm:col-span-1`}
            type="date"
            value={paidDate}
            onChange={(e) => setPaidDate(e.target.value)}
          />
        </div>
        {moneda === "ARS" && (
          <div className="bg-paper border border-border rounded-md px-3 py-2 text-xs">
            {!tasa ? (
              <span className="text-ink-muted">Buscando la cotización del dólar...</span>
            ) : tasa.pesosPorDolar ? (
              <>
                <div>
                  Equivale a <b className="text-sm">US$ {amountUsd != null ? montoExacto(amountUsd) : "—"}</b>
                </div>
                <div className="text-ink-muted mt-0.5">
                  1 USD = $ {tasa.pesosPorDolar.toLocaleString("es-AR")} ·{" "}
                  {tasa.deDolarhoy ? (
                    <>
                      dólar blue venta de{" "}
                      <a href="https://dolarhoy.com/" target="_blank" rel="noreferrer" className="text-gold-dark hover:underline">
                        dolarhoy
                      </a>
                    </>
                  ) : (
                    "dolarhoy no respondió: es la última tasa cargada a mano"
                  )}
                </div>
              </>
            ) : (
              <span className="text-negative">
                No se pudo traer la cotización del dólar. Cargá el pago en dólares o probá de nuevo en un rato.
              </span>
            )}
          </div>
        )}
        <AvisoSinLlegar nombres={sinLlegar} />
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">Cancelar</button>
          <button onClick={submit} disabled={saving} className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50">
            {saving ? "Guardando..." : sinLlegar.length > 0 ? "Ya llegó: marcar y cobrar" : "Confirmar pago"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
