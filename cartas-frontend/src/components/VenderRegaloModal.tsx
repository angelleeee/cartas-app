import { useEffect, useState } from "react";
import { api } from "../api/client";
import { traerTasa } from "../api/tasas";
import type { Customer } from "../api/types";
import { CURRENCY_SYMBOL, montoCompleto, pesosAUsd } from "../format";
import { CardFields } from "../pages/Compras/components/CardFields";
import { esPokemon } from "../pages/Compras/cartas";
import { useSugerenciasDeCarta } from "../pages/Compras/hooks/useOpcionesDeCarta";
import type { CardValues } from "../pages/Compras/tipos";
import { CamposComprador } from "./CamposComprador";
import { useComprador } from "./useComprador";
import { Modal } from "./Modal";

const CARTA_VACIA: CardValues = {
  player: "",
  set: "",
  cardNumber: "",
  language: "",
  insertName: "",
  parallel: "",
  sport: "",
};

/**
 * Anotar la venta de una carta que me regalaron. Como no está en el sistema, se
 * cargan acá sus datos; no tiene costo, así que todo lo cobrado es ganancia.
 * Puede quedar a cobrar, como cualquier venta, o ya cobrada.
 */
export function VenderRegaloModal({ onClose, onDone }: { onClose: () => void; onDone: (msg: string) => void }) {
  const opts = useSugerenciasDeCarta();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const comprador = useComprador(customers);
  const [card, setCard] = useState<CardValues>(CARTA_VACIA);
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<"ARS" | "USD">("ARS");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [pagada, setPagada] = useState(false);
  // Pesos por dólar (dólar blue venta), para pasar a USD lo que ya se cobró.
  const [tasa, setTasa] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cls = "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";

  useEffect(() => {
    api.get<Customer[]>("/customers").then(setCustomers).catch(() => undefined);
    traerTasa("ARS")
      .then((r) => setTasa(r.unidadesPorDolar))
      .catch(() => undefined);
  }, []);

  const monto = Number(amount);
  const amountUsd = currency === "USD" ? monto : tasa ? pesosAUsd(monto, tasa) : null;

  async function guardar() {
    if (!card.player.trim()) return setErr("Cargá el nombre del jugador.");
    if (!card.sport) return setErr("Elegí la categoría.");
    if (!comprador.buyerName.trim()) return setErr("Elegí o escribí el comprador.");
    if (!(monto > 0)) return setErr("Poné el precio de venta.");
    if (pagada && amountUsd == null) {
      return setErr("No hay cotización del dólar para pasar los pesos a USD. Dejala a cobrar o poné el precio en dólares.");
    }
    setSaving(true);
    setErr(null);
    try {
      const pokemon = esPokemon(card.sport);
      await api.post("/sales/gift", {
        card: { ...card, cardNumber: pokemon ? card.cardNumber : "", language: pokemon ? card.language : "" },
        customerId: comprador.customerId ?? undefined,
        buyerName: comprador.buyerName.trim(),
        buyerContact: comprador.buyerContact.trim() || undefined,
        amountOriginal: monto,
        currency,
        date,
        amountUsd: pagada ? amountUsd : undefined,
      });
      onDone(pagada ? "Venta del regalo anotada y cobrada" : "Venta del regalo anotada (pendiente de pago)");
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  return (
    <Modal title="🎁 Vender una carta de regalo" onClose={onClose}>
      <div className="space-y-4">
        <div className="space-y-2">
          <p className="text-xs text-ink-muted">La carta. No tiene costo: todo lo que cobres es ganancia.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <CardFields card={card} onChange={(p) => setCard((c) => ({ ...c, ...p }))} opts={opts} cls={cls} />
          </div>
        </div>

        <div className="space-y-2 border-t border-border pt-3">
          <p className="text-xs text-ink-muted">La venta.</p>
          <CamposComprador comprador={comprador} customers={customers} cls={cls} />
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <input
              className={cls}
              type="number"
              step="any"
              min="0"
              placeholder="Precio"
              aria-label="Precio de venta"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <select
              className={cls}
              value={currency}
              onChange={(e) => setCurrency(e.target.value as "ARS" | "USD")}
              aria-label="Moneda"
            >
              <option value="ARS">ARS</option>
              <option value="USD">USD</option>
            </select>
            <input
              className={`${cls} col-span-2 sm:col-span-1`}
              type="date"
              aria-label="Fecha de la venta"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-sm w-fit">
            <input type="checkbox" checked={pagada} onChange={(e) => setPagada(e.target.checked)} />
            Ya me la pagó
            {pagada && currency === "ARS" && monto > 0 && amountUsd != null && (
              <span className="text-xs text-ink-muted">
                {CURRENCY_SYMBOL.ARS} {montoCompleto(monto)} ≈ US$ {montoCompleto(amountUsd)}
              </span>
            )}
          </label>
        </div>

        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cancelar
          </button>
          <button
            onClick={guardar}
            disabled={saving}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving ? "Guardando..." : "Anotar venta"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
