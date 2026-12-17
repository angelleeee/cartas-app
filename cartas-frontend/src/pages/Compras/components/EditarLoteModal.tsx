import { useState } from "react";
import { api } from "../../../api/client";
import { Modal } from "../../../components/Modal";
import { CURRENCY_SYMBOL } from "../../../format";
import { modalInputCls } from "../constantes";
import { avisoSueltas } from "../lotes";
import type { PurchaseRow } from "../tipos";

/** Corregir los datos de un lote (precio, cantidad, nombre, fecha). */
export function EditarLoteModal({
  lote,
  onClose,
  onCargar,
  onDone,
}: {
  lote: PurchaseRow;
  onClose: () => void;
  onCargar: () => void;
  onDone: (msg: string) => void;
}) {
  const [name, setName] = useState(lote.lotName ?? "");
  const [price, setPrice] = useState(String(Number(lote.lotTotalOriginal ?? 0)));
  const [quantity, setQuantity] = useState(lote.lotQuantity ? String(lote.lotQuantity) : String(lote.items.length || ""));
  const [missing, setMissing] = useState(String(lote.lotMissingQty ?? 0));
  const [date, setDate] = useState(lote.date.slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sym = CURRENCY_SYMBOL[lote.currency];

  async function guardar() {
    setErr(null);
    setSaving(true);
    try {
      const guardado = await api.put<{ lotDisassembledAt: string | null }>(`/purchases/lots/${lote.id}`, {
        name,
        date,
        totalPrice: Number(price),
        quantity: Number(quantity),
        missingQty: Number(missing) || 0,
      });
      onDone(
        (lote.items.length > 0 ? "Lote actualizado: se volvió a repartir el costo." : "Lote actualizado.") +
          avisoSueltas(lote, guardado)
      );
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  return (
    <Modal title="Editar lote" onClose={onClose}>
      <div className="space-y-3">
        <label className="block text-sm">
          <span className="text-ink-muted">Nombre</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={`${modalInputCls} mt-1`} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm">
            <span className="text-ink-muted">Precio del lote ({sym})</span>
            <input type="number" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className={`${modalInputCls} mt-1`} />
          </label>
          <label className="block text-sm">
            <span className="text-ink-muted">Cantidad de cartas</span>
            <input type="number" min={Math.max(lote.items.length, 1)} value={quantity} onChange={(e) => setQuantity(e.target.value)} className={`${modalInputCls} mt-1`} />
          </label>
          <label className="block text-sm">
            <span className="text-ink-muted">No llegaron</span>
            <input type="number" min={0} value={missing} onChange={(e) => setMissing(e.target.value)} className={`${modalInputCls} mt-1`} />
          </label>
          <label className="block text-sm">
            <span className="text-ink-muted">Fecha</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${modalInputCls} mt-1`} />
          </label>
        </div>
        <p className="text-xs text-ink-muted">
          {lote.seller.name} · {lote.items.length} carta(s) cargadas. Para corregir o quitar una carta, usá ✎ en su fila de la
          tabla.
        </p>
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          <button onClick={onCargar} className="text-sm text-gold-dark hover:underline">
            + Cargar cartas
          </button>
          <div className="flex gap-2">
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
      </div>
    </Modal>
  );
}
