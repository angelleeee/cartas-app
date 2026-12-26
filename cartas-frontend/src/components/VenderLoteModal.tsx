import { useState } from "react";
import { api } from "../api/client";
import type { Currency } from "../api/types";
import { Modal } from "./Modal";
import { CURRENCY_SYMBOL, montoCorto, montoCompleto } from "../format";

/**
 * Vender un lote entero en una sola venta: todas sus cartas libres se van
 * juntas al mismo comprador por un precio total, que se reparte entre ellas
 * según lo que costó cada una, así la ganancia por carta queda realista.
 * Queda PENDIENTE de pago, igual que una venta suelta: recién al cobrarla
 * cuenta como ingreso. Se usa desde Compras (tarjeta del lote) y desde
 * Inventario (fila del lote).
 */
export function VenderLoteModal({
  purchaseId,
  nombre,
  libres,
  yaVendidas,
  costoUsd,
  precio = null,
  sinLlegar = 0,
  onClose,
  onDone,
}: {
  purchaseId: string;
  nombre: string;
  // Cartas del lote sin ninguna venta: las que se venden juntas.
  libres: number;
  // Cartas del lote ya vendidas o reservadas sueltas (no entran).
  yaVendidas: number;
  // Lo que costaron las libres: lo pagado al vendedor más su parte del envío.
  costoUsd: number;
  // Precio anotado del lote: la venta arranca con ese monto y esa moneda.
  precio?: { amount: number; currency: Currency } | null;
  // De las libres, cuántas no están disponibles: con alguna, el lote se reserva.
  sinLlegar?: number;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [buyerName, setBuyerName] = useState("");
  const [buyerContact, setBuyerContact] = useState("");
  const [amount, setAmount] = useState(precio ? String(precio.amount) : "");
  const [currency, setCurrency] = useState<Currency>(precio?.currency ?? "ARS");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const reservar = sinLlegar > 0;
  const monto = Number(amount) || 0;
  const porCarta = libres > 0 ? monto / libres : 0;
  // La ganancia solo se puede anticipar si el precio ya está en dólares; en
  // pesos depende de la tasa del día en que cobres.
  const gananciaUsd = currency === "USD" ? monto - costoUsd : null;

  async function guardar() {
    setErr(null);
    if (!buyerName.trim()) return setErr("Cargá a quién se lo vendiste.");
    if (!(monto > 0)) return setErr("Cargá el precio de venta del lote.");
    setSaving(true);
    try {
      const r = await api.post<{ cartas: number }>("/sales/lot", {
        purchaseId,
        buyerName: buyerName.trim(),
        buyerContact: buyerContact.trim() || null,
        amountOriginal: monto,
        currency,
        date,
      });
      onDone(`Lote ${reservar ? "reservado para" : "vendido a"} ${buyerName.trim()}: ${r.cartas} carta(s) reservadas, a cobrar`);
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  const cls = "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";

  return (
    <Modal title={`${reservar ? "Reservar" : "Vender"} lote · ${nombre}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          Se {reservar ? "reservan" : "venden"} juntas las <b>{libres} carta(s)</b> libres del lote
          {yaVendidas > 0 && <> (hay {yaVendidas} que ya vendiste o reservaste suelta(s) y no entran)</>}. El precio
          se reparte entre ellas según lo que costó cada una. Queda a cobrar: recién cuando registres el pago cuenta
          como ingreso.
        </p>
        {reservar && (
          <p className="text-xs text-gold-dark">
            {sinLlegar === libres ? "Todavía no figura como llegado" : `${sinLlegar} todavía no figuran como llegadas`}: queda
            reservado y lo vas a poder cobrar cuando llegue.
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            className={cls}
            placeholder="¿A quién se lo vendiste?"
            value={buyerName}
            onChange={(e) => setBuyerName(e.target.value)}
          />
          <input
            className={cls}
            placeholder="Contacto (opcional)"
            value={buyerContact}
            onChange={(e) => setBuyerContact(e.target.value)}
          />
          <div className="flex gap-2">
            <input
              className={cls}
              type="number"
              step="any"
              placeholder="Precio del lote (total)"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <select
              className={`${cls} w-28`}
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
            >
              <option value="ARS">ARS</option>
              <option value="USD">USD</option>
            </select>
          </div>
          <input className={cls} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>

        <div className="text-xs text-ink-muted border-t border-border pt-2 space-y-0.5">
          <div>
            Costo de las cartas: <b className="text-ink">US$ {montoCorto(costoUsd)}</b> (con envío)
          </div>
          {monto > 0 && (
            <div>
              Precio: {CURRENCY_SYMBOL[currency]} {montoCompleto(monto)} ·{" "}
              {CURRENCY_SYMBOL[currency]} {montoCorto(porCarta)} por carta
              {gananciaUsd != null && (
                <>
                  {" · "}
                  <b className={gananciaUsd >= 0 ? "text-positive" : "text-negative"}>
                    ganancia US$ {montoCorto(gananciaUsd)}
                  </b>
                </>
              )}
            </div>
          )}
        </div>

        {err && <p className="text-negative text-sm">{err}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cancelar
          </button>
          <button
            onClick={guardar}
            disabled={saving || libres === 0}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving ? "Guardando..." : reservar ? "Reservar lote" : "Vender lote"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
