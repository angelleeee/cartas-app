import { useState } from "react";
import { api } from "../api/client";

/**
 * Marca si una carta tiene detalles (golpe, marca...). El dato es de la carta:
 * se guarda al tocar y se ve igual desde Inventario y desde Gastos.
 */
export function BotonDetalles({
  productId,
  value,
  onChange,
  onError,
  className = "",
}: {
  productId: string;
  value: boolean;
  onChange: (hasDetails: boolean) => void;
  onError: (msg: string) => void;
  className?: string;
}) {
  const [guardando, setGuardando] = useState(false);

  async function alternar() {
    setGuardando(true);
    try {
      await api.put(`/products/${productId}`, { hasDetails: !value });
      onChange(!value);
    } catch (e: any) {
      onError(e.message);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <button
      type="button"
      onClick={alternar}
      disabled={guardando}
      aria-pressed={value}
      title={value ? "La carta tiene detalles; tocá para sacar la marca" : "Tocá si la carta tiene detalles"}
      className={`text-xs px-2 py-1 rounded-md border disabled:opacity-50 ${
        value
          ? "border-negative/40 text-negative bg-negative-soft font-medium"
          : "border-border text-ink-muted hover:text-ink hover:border-ink/40"
      } ${className}`}
    >
      {value ? "⚠ Con detalles" : "Sin detalles"}
    </button>
  );
}
