import type { Currency } from "../../../api/types";
import { montoCorto } from "../../../format";
import { campoCls } from "../constantes";

/** Un campo con su título arriba. */
export function Campo({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block space-y-1 ${className}`}>
      <span className="text-xs text-ink-muted">{label}</span>
      {children}
    </label>
  );
}

/**
 * Monto y moneda en una sola caja: «12000 | ARS». Sin `onMoneda` la moneda
 * queda fija (al editar un gasto) y solo se muestra.
 */
export function MontoYMoneda({
  amount,
  onAmount,
  currency,
  onMoneda,
  placeholder,
  ariaMoneda,
}: {
  amount: string;
  onAmount: (v: string) => void;
  currency: Currency;
  onMoneda?: (c: Currency) => void;
  placeholder: string;
  ariaMoneda: string;
}) {
  return (
    <div className="flex rounded-md border border-border bg-surface focus-within:ring-2 focus-within:ring-gold/40">
      <input
        type="number"
        step="0.01"
        min="0"
        placeholder={placeholder}
        value={amount}
        onChange={(e) => onAmount(e.target.value)}
        className="min-w-0 flex-1 rounded-l-md bg-transparent px-3 py-2 text-sm focus:outline-none"
      />
      {onMoneda ? (
        <select
          value={currency}
          onChange={(e) => onMoneda(e.target.value as Currency)}
          aria-label={ariaMoneda}
          className="rounded-r-md border-l border-border bg-paper px-2 text-sm focus:outline-none"
        >
          <option value="ARS">$ ARS</option>
          <option value="USD">US$</option>
          <option value="CNY">¥ CNY</option>
        </select>
      ) : (
        <span className="flex items-center rounded-r-md border-l border-border bg-paper px-3 text-sm text-ink-muted">
          {currency}
        </span>
      )}
    </div>
  );
}

/** «1 USD = [6.5] CNY»: cuántas unidades de la moneda vale un dólar. */
export function Cotizacion({
  value,
  onChange,
  currency,
  compacta,
}: {
  value: string;
  onChange: (v: string) => void;
  currency: Currency;
  compacta?: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5 text-xs text-ink-muted">
      <span className="whitespace-nowrap">1 USD =</span>
      <input
        type="number"
        step="0.0001"
        min="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${campoCls} ${compacta ? "!py-1.5" : ""} min-w-0`}
        title={`Cuántos ${currency} equivalen a 1 USD`}
        aria-label={`Cotización: cuántos ${currency} equivalen a 1 USD`}
      />
      <span>{currency}</span>
    </div>
  );
}

/** El total del gasto: por moneda y, debajo, en dólares. */
export function TotalGasto({ porMoneda, usd }: { porMoneda: string; usd: number | null }) {
  return (
    <div className="text-right leading-tight">
      <div className="text-xs text-ink-muted">Total {porMoneda}</div>
      <div className="text-lg font-semibold">{usd != null ? `≈ US$ ${montoCorto(usd)}` : "—"}</div>
    </div>
  );
}
