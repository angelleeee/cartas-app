import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Currency, Customer } from "../api/types";
import { Modal } from "./Modal";
import { ComboBox } from "./ComboBox";
import { CURRENCY_SYMBOL } from "../format";
import { CampoContacto } from "./CampoContacto";

// Lo necesario para mostrar a qué precio se compró la carta.
interface ProductDetail {
  costo: { compraUsd: number; envioUsd: number; costoRealTotalUsd: number };
  purchaseItems: {
    quantity: number;
    unitPriceOriginal: number;
    purchase: { date: string; currency: Currency; seller: { name: string } | null };
  }[];
}

/**
 * "Se la vendí a alguien": anota comprador y monto acordado. La venta queda
 * pendiente de pago (la carta reservada) hasta que se registre el cobro.
 */
export function SellModal({
  card,
  productId,
  customers,
  onClose,
  onDone,
}: {
  card: string;
  productId: string;
  customers: Customer[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [buyerName, setBuyerName] = useState("");
  const [buyerContact, setBuyerContact] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>("ARS");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<ProductDetail | null>(null);
  const cls = "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";

  // A qué precio se compró esta carta, para no tener que ir a Compras.
  useEffect(() => {
    let vigente = true;
    api
      .get<ProductDetail>(`/products/${productId}`)
      .then((d) => vigente && setDetalle(d))
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [productId]);

  const compra = detalle?.purchaseItems?.[0];
  const costoUsd = detalle ? Number(detalle.costo.costoRealTotalUsd) : 0;
  const envioUsd = detalle ? Number(detalle.costo.envioUsd) : 0;

  function pickBuyer(name: string) {
    setBuyerName(name);
    const match = customers.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
    setCustomerId(match?.id ?? null);
    // autocompletar contacto si el cliente ya existe y no escribiste otro
    if (match && (!buyerContact || customerId)) setBuyerContact(match.contact ?? "");
    if (!match && customerId) setBuyerContact("");
  }

  const elegido = customers.find((c) => c.name.toLowerCase() === buyerName.trim().toLowerCase());
  const isNew = buyerName.trim() !== "" && !elegido;

  async function submit() {
    if (!buyerName.trim()) return setErr("Elegí o escribí el comprador.");
    if (!amount) return setErr("Poné el monto acordado.");
    setSaving(true);
    setErr(null);
    try {
      await api.post("/sales/quick", {
        productId,
        customerId: customerId ?? undefined,
        buyerName: buyerName.trim(),
        buyerContact: buyerContact.trim() || undefined,
        amountOriginal: Number(amount),
        currency,
        date,
      });
      onDone();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Vender · ${card}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          Anotá a quién se la vendés y el monto acordado. Queda <b>pendiente de pago</b>; el ingreso en USD lo cargás cuando te pague.
        </p>

        {compra && (
          <div className="bg-paper border border-border rounded-md px-3 py-2 text-xs">
            <div>
              La compraste a{" "}
              <b>
                {CURRENCY_SYMBOL[compra.purchase.currency]}{" "}
                {(Number(compra.unitPriceOriginal) * compra.quantity).toFixed(2)}
              </b>{" "}
              el {new Date(compra.purchase.date).toLocaleDateString("es-AR", { timeZone: "UTC" })}
              {compra.purchase.seller && ` · ${compra.purchase.seller.name}`}
            </div>
            <div className="text-ink-muted mt-0.5">
              Costo {envioUsd > 0 ? "con envío" : "en dólares"}: <b>US$ {costoUsd.toFixed(2)}</b>
              {envioUsd > 0 && ` (incluye US$ ${envioUsd.toFixed(2)} de envío)`}
            </div>
          </div>
        )}
        <div>
          <ComboBox
            value={buyerName}
            onChange={pickBuyer}
            options={customers.map((c) => c.name)}
            placeholder="Comprador (elegí o escribí uno nuevo)"
            className={cls}
          />
          {buyerName.trim() !== "" && (
            <p className={`text-xs mt-1 ${elegido?.blocked ? "text-negative" : "text-ink-muted"}`}>
              {elegido?.blocked
                ? "Este cliente está bloqueado: desbloquealo desde Clientes para venderle."
                : isNew
                  ? "Cliente nuevo: se agregará a tu lista."
                  : "Cliente existente."}
            </p>
          )}
        </div>
        <CampoContacto
          valor={buyerContact}
          onChange={setBuyerContact}
          placeholder="WhatsApp / contacto (opcional)"
        />
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <input className={`${cls} col-span-1`} type="number" step="any" placeholder="Monto" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <select className={cls} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            <option value="ARS">ARS</option>
            <option value="USD">USD</option>
          </select>
          <input className={`${cls} col-span-2 sm:col-span-1`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">Cancelar</button>
          <button onClick={submit} disabled={saving} className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50">
            {saving ? "Guardando..." : "Anotar venta"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
