import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Currency, Customer } from "../api/types";
import { Modal } from "./Modal";
import { CURRENCY_SYMBOL, fechaCorta, montoCorto } from "../format";
import { CamposComprador } from "./CamposComprador";
import { useComprador } from "./useComprador";

// Lo necesario para mostrar a qué precio se compró la carta.
interface ProductDetail {
  costo: { compraUsd: number; envioUsd: number; costoRealTotalUsd: number; costoRealUnitarioUsd: number };
  purchaseItems: {
    quantity: number;
    unitPriceOriginal: number;
    purchase: { date: string; currency: Currency; seller: { name: string } | null };
  }[];
}

/**
 * "Se la vendí a alguien": anota comprador y monto acordado. La venta queda
 * pendiente de pago (la carta reservada) hasta que se registre el cobro.
 * Si todavía no llegó (`reservar`) es lo mismo, pero se presenta como reserva.
 * De un producto con stock (`disponibles` > 1) se elige cuántas unidades y el
 * precio es por unidad.
 */
export function SellModal({
  card,
  productId,
  disponibles = 1,
  precio = null,
  reservar = false,
  customers,
  onClose,
  onDone,
}: {
  card: string;
  productId: string;
  disponibles?: number;
  // Precio anotado en Inventario: la venta arranca con ese monto y esa moneda.
  precio?: { amount: number; currency: Currency } | null;
  // Todavía no está disponible: se reserva en vez de venderse.
  reservar?: boolean;
  customers: Customer[];
  onClose: () => void;
  onDone: () => void;
}) {
  const comprador = useComprador(customers);
  const { buyerName, buyerContact, customerId } = comprador;
  const [amount, setAmount] = useState(precio ? String(precio.amount) : "");
  const [cantidad, setCantidad] = useState("1");
  const conStock = disponibles > 1;
  const unidades = Number(cantidad);
  const cantidadValida = Number.isInteger(unidades) && unidades >= 1 && unidades <= disponibles;
  const [currency, setCurrency] = useState<Currency>(precio?.currency ?? "ARS");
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
  // Con stock se muestra lo de UNA unidad (el total es de todas las compradas).
  const unidadesCompradas = compra?.quantity ?? 1;
  const costoUsd = detalle ? Number(detalle.costo.costoRealUnitarioUsd) : 0;
  const envioUsd = detalle ? Number(detalle.costo.envioUsd) / unidadesCompradas : 0;

  async function submit() {
    if (!buyerName.trim()) return setErr("Elegí o escribí el comprador.");
    if (!amount) return setErr(conStock ? "Poné el precio por unidad." : "Poné el monto acordado.");
    if (!cantidadValida) return setErr(`La cantidad tiene que ser entre 1 y ${disponibles}.`);
    setSaving(true);
    setErr(null);
    try {
      await api.post("/sales/quick", {
        productId,
        quantity: unidades,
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
    <Modal title={`${reservar ? "Reservar" : "Vender"} · ${card}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          {reservar ? (
            <>
              Todavía no figura como llegada, así que queda <b>reservada</b>: anotá para quién y el monto acordado. La
              vas a poder cobrar cuando llegue.
            </>
          ) : (
            <>
              Anotá a quién se la vendés y el monto acordado. Queda <b>pendiente de pago</b>; el ingreso en USD lo cargás
              cuando te pague.
            </>
          )}
        </p>

        {compra && (
          <div className="bg-paper border border-border rounded-md px-3 py-2 text-xs">
            <div>
              La compraste a{" "}
              <b>
                {CURRENCY_SYMBOL[compra.purchase.currency]} {montoCorto(Number(compra.unitPriceOriginal))}
              </b>
              {compra.quantity > 1 && <> c/u ({compra.quantity} unidades)</>}{" "}
              el {fechaCorta(compra.purchase.date)}
              {compra.purchase.seller && ` · ${compra.purchase.seller.name}`}
            </div>
            <div className="text-ink-muted mt-0.5">
              Costo{conStock ? " por unidad" : ""} {envioUsd > 0 ? "con envío" : "en dólares"}: <b>US$ {montoCorto(costoUsd)}</b>
              {envioUsd > 0 && ` (incluye US$ ${montoCorto(envioUsd)} de envío)`}
            </div>
          </div>
        )}
        <CamposComprador comprador={comprador} customers={customers} cls={cls} />
        {conStock && (
          <label className="flex items-center gap-2 text-sm">
            <span className="text-ink-muted">Cantidad</span>
            <input
              className={`${cls} !w-24`}
              type="number"
              min={1}
              max={disponibles}
              step={1}
              value={cantidad}
              onChange={(e) => setCantidad(e.target.value)}
            />
            <span className="text-xs text-ink-muted">de {disponibles} disponibles</span>
          </label>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <input className={`${cls} col-span-1`} type="number" step="any" placeholder={conStock ? "Precio c/u" : "Monto"} value={amount} onChange={(e) => setAmount(e.target.value)} />
          <select className={cls} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            <option value="ARS">ARS</option>
            <option value="USD">USD</option>
          </select>
          <input className={`${cls} col-span-2 sm:col-span-1`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        {conStock && Number(amount) > 0 && cantidadValida && (
          <p className="text-sm text-right">
            Total: <b>{CURRENCY_SYMBOL[currency]} {montoCorto(Number(amount) * unidades)}</b>{" "}
            <span className="text-xs text-ink-muted">({unidades} × {CURRENCY_SYMBOL[currency]} {montoCorto(Number(amount))})</span>
          </p>
        )}
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">Cancelar</button>
          <button onClick={submit} disabled={saving} className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50">
            {saving ? "Guardando..." : reservar ? "Reservar" : "Anotar venta"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
