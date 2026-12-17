import { useState } from "react";
import { api } from "../../../api/client";
import type { Currency } from "../../../api/types";

/**
 * Carga/actualiza la tasa de una moneda ("1 USD = X"). Queda historizada en el
 * backend, así que la misma tasa se usa después en el resto de la página.
 */
export function TasaInput({
  currency,
  value,
  onSaved,
}: {
  currency: Currency;
  value: number | null;
  onSaved: (unitsPerUsd: number) => void;
}) {
  // El padre remonta este componente cuando cambia la tasa guardada (key),
  // así el input arranca con el valor vigente sin sincronizarlo a mano.
  const [input, setInput] = useState(value != null ? String(value) : "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function guardar() {
    const units = Number(input);
    if (!units || units <= 0) return setErr("Poné un número mayor a 0");
    setSaving(true);
    setErr(null);
    try {
      await api.post("/exchange-rate", { from: currency, unitsPerUsd: units });
      onSaved(units);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  const sinCambios = input.trim() === "" || Number(input) === value;

  return (
    <span className="flex items-center gap-1.5">
      <span>1 USD =</span>
      <input
        type="number"
        step="0.0001"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder={value == null ? "cargar" : undefined}
        className={`w-24 border rounded-md px-2 py-1 text-xs bg-surface focus:outline-none focus:ring-2 focus:ring-gold/40 ${
          value == null ? "border-negative/40" : "border-border"
        }`}
      />
      <span>{currency}</span>
      <button
        type="button"
        onClick={guardar}
        disabled={saving || sinCambios}
        className="text-gold-dark border border-gold-soft rounded-md px-2 py-1 hover:bg-gold-soft/40 disabled:opacity-40"
      >
        {saving ? "..." : "Guardar"}
      </button>
      {err && <span className="text-negative">{err}</span>}
    </span>
  );
}
