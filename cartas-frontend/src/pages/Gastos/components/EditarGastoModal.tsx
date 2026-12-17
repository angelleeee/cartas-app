import { useState } from "react";
import { api } from "../../../api/client";
import { Modal } from "../../../components/Modal";
import { montoConAdicionales, montoCorto } from "../../../format";
import { nuevoUidExtra, extraUsd, extrasParaGuardar } from "../adicionales";
import { campoCls, CON_GASTOS_ADICIONALES } from "../constantes";
import { tipoLabel } from "../helpers";
import type { ExpenseRow, ExtraDraft } from "../tipos";
import { Campo, MontoYMoneda, TotalGasto } from "./CamposDelGasto";
import { TablaAdicionales } from "./TablaAdicionales";

/**
 * Corregir un gasto ya cargado. Se edita lo que suele salir mal al tipear
 * (monto, descripción, fecha y los adicionales del envío); la moneda y la
 * tasa quedan fijas, porque cambiarlas es rehacer el gasto.
 */
export function EditarGastoModal({
  expense,
  onClose,
  onDone,
}: {
  expense: ExpenseRow;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [amount, setAmount] = useState(String(Number(expense.amount)));
  const [description, setDescription] = useState(expense.description ?? "");
  const [trackingCode, setTrackingCode] = useState(expense.trackingCode ?? "");
  const [date, setDate] = useState(expense.date.slice(0, 10));
  const [extras, setExtras] = useState<ExtraDraft[]>(() =>
    expense.extras.map((x) => {
      const currency = x.currency ?? expense.currency;
      // La cotización guardada, en el formato del formulario (unidades por dólar).
      const rate = Number(x.exchangeRate);
      const unitsPerUsd = currency !== expense.currency && currency !== "USD" && rate > 0 ? String(Math.round((1 / rate) * 10000) / 10000) : "";
      return { uid: nuevoUidExtra(), description: x.description ?? "", amount: String(Number(x.amount)), currency, unitsPerUsd };
    })
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const conAdicionales = CON_GASTOS_ADICIONALES.includes(expense.category);
  // Se avisa antes de guardar: cambiar el monto mueve el envío de cada carta.
  const repartido = expense.category === "CARDHOBBY" && expense.distributions.length + (expense.lots?.length ?? 0) > 0;

  const cargados = conAdicionales ? extras.filter((e) => Number(e.amount) > 0) : [];
  const unitsEnvio = expense.currency === "USD" ? 1 : 1 / Number(expense.exchangeRate);
  const usdAdicionales = cargados.map((x) => extraUsd(x, { currency: expense.currency, unitsPerUsd: unitsEnvio }));
  const faltaCotizacion = usdAdicionales.some((u) => u == null);
  const totalUsd = (Number(amount) || 0) / unitsEnvio + usdAdicionales.reduce<number>((a, u) => a + (u ?? 0), 0);

  async function guardar() {
    setErr(null);
    if (!(Number(amount) > 0)) return setErr("El monto tiene que ser mayor a 0.");
    if (faltaCotizacion) return setErr("Cargá la cotización de los gastos adicionales en otra moneda.");
    setSaving(true);
    try {
      await api.put(`/expenses/${expense.id}`, {
        amount: Number(amount),
        description,
        trackingCode,
        date,
        extras: conAdicionales ? extrasParaGuardar(extras, expense.currency) : undefined,
      });
      onDone(repartido ? "Gasto actualizado y envío repartido de nuevo" : "Gasto actualizado");
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  return (
    <Modal title="Editar gasto" onClose={onClose} medium={conAdicionales}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          {tipoLabel(expense.category)}
          {expense.seller && ` · ${expense.seller.name}`}
          {expense.currency !== "USD" && ` · cotización 1 USD = ${montoCorto(unitsEnvio)} ${expense.currency}`}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Campo label={conAdicionales ? "Monto del envío" : "Monto"}>
            <MontoYMoneda
              amount={amount}
              onAmount={setAmount}
              currency={expense.currency}
              placeholder="Monto"
              ariaMoneda="Moneda del gasto"
            />
          </Campo>
          <Campo label="Fecha">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={campoCls} />
          </Campo>
          <Campo label="Descripción" className={expense.category === "ENVIO_CHINA_ARGENTINA" ? "sm:col-span-2" : ""}>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Opcional"
              className={campoCls}
            />
          </Campo>
          {expense.category !== "ENVIO_CHINA_ARGENTINA" && (
            <Campo label="Código de seguimiento">
              <input
                value={trackingCode}
                onChange={(e) => setTrackingCode(e.target.value)}
                placeholder="Opcional: se completa cuando llega"
                className={`${campoCls} font-mono`}
              />
            </Campo>
          )}
        </div>

        {conAdicionales && (
          <TablaAdicionales extras={extras} setExtras={setExtras} monedaEnvio={expense.currency} unitsEnvio={unitsEnvio} />
        )}

        <TotalGasto
          porMoneda={montoConAdicionales(Number(amount) || 0, expense.currency, cargados)}
          usd={faltaCotizacion ? null : totalUsd}
        />

        {repartido && (
          <p className="text-xs text-gold-dark">
            Este envío está repartido entre {expense.distributions.length} carta(s): al guardar se vuelve a repartir
            con el monto nuevo, sobre las mismas cartas.
          </p>
        )}

        {err && <p className="text-negative text-sm">{err}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cancelar
          </button>
          <button
            onClick={guardar}
            disabled={saving}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
