import { useState } from "react";
import { api } from "../api/client";
import { Modal } from "./Modal";

/**
 * "Me pagó": cierra una venta pendiente cargando el monto recibido en USD.
 * Recién en ese momento la venta cuenta como ingreso y se calcula la ganancia.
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
  const [amountUsd, setAmountUsd] = useState("");
  const [paidDate, setPaidDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cls = "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";

  async function submit() {
    if (!amountUsd) return setErr("Poné el monto recibido en USD.");
    setSaving(true);
    setErr(null);
    try {
      await api.put(`/sales/${saleId}/pay`, { amountUsd: Number(amountUsd), paidDate });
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
          {buyer ? <>Pago de <b>{buyer}</b>. </> : null}Cargá el <b>monto recibido en USD</b>. Recién ahora cuenta como ingreso y se calcula la ganancia.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input className={cls} type="number" step="0.01" placeholder="Monto recibido (US$)" value={amountUsd} onChange={(e) => setAmountUsd(e.target.value)} />
          <input className={cls} type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
        </div>
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">Cancelar</button>
          <button onClick={submit} disabled={saving} className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50">
            {saving ? "Guardando..." : "Confirmar pago"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
