import { useRef, useState } from "react";
import { api } from "../../../api/client";
import type { ExpenseRow } from "../tipos";

/**
 * Código de seguimiento de un envío, editable en la misma fila: casi siempre
 * llega después de pagar el gasto, así que tiene que ser un clic y escribir.
 * Enter o salir del campo guarda; Escape deja todo como estaba; vacío lo borra.
 */
export function Seguimiento({
  expense,
  onSaved,
  onError,
}: {
  expense: ExpenseRow;
  onSaved: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const guardado = expense.trackingCode ?? "";
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(guardado);
  const [saving, setSaving] = useState(false);
  // Escape cierra el campo, y eso dispara el onBlur: sin esto se guardaría
  // igual lo que se estaba por descartar.
  const cancelado = useRef(false);

  function abrir() {
    setValor(guardado);
    cancelado.current = false;
    setEditando(true);
  }

  async function guardar() {
    if (cancelado.current || saving) return;
    const limpio = valor.trim();
    if (limpio === guardado) return setEditando(false);
    setSaving(true);
    try {
      await api.put(`/expenses/${expense.id}/tracking`, { trackingCode: limpio });
      setEditando(false);
      onSaved(limpio ? `Seguimiento guardado: ${limpio}` : "Seguimiento borrado");
    } catch (err: any) {
      onError(err.message);
      setValor(guardado);
      setEditando(false);
    } finally {
      setSaving(false);
    }
  }

  if (!editando) {
    return (
      <button
        type="button"
        onClick={abrir}
        className={`text-xs rounded-md px-2 py-1 border border-transparent hover:border-border hover:bg-paper ${
          guardado ? "font-mono text-ink" : "text-ink-muted"
        }`}
        title={guardado ? "Editar el código de seguimiento" : "Agregar el código de seguimiento"}
      >
        {guardado || "+ código"}
      </button>
    );
  }

  return (
    <input
      autoFocus
      value={valor}
      disabled={saving}
      onChange={(ev) => setValor(ev.target.value)}
      onBlur={guardar}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          void guardar();
        } else if (ev.key === "Escape") {
          cancelado.current = true;
          setValor(guardado);
          setEditando(false);
        }
      }}
      placeholder="Código"
      className="border border-border rounded-md px-2 py-1 text-xs font-mono w-36 focus:outline-none focus:ring-2 focus:ring-gold/40"
    />
  );
}
