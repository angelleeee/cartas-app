import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Currency, Customer, Product } from "../api/types";
import { Modal } from "./Modal";
import { CamposComprador, useComprador } from "./CamposComprador";
import { CURRENCY_SYMBOL, montoExacto, montoCorto } from "../format";

/** Unidades que quedan sin reservar (una carta: 1; un producto con stock: varias). */
const disponiblesDe = (c: Product) =>
  Math.max(
    c.quantity -
      (c.saleItems ?? []).filter((v) => v.sale.status === "PENDIENTE").reduce((a, v) => a + (v.quantity ?? 1), 0),
    0
  );

/** «Vender», «Reservar» o las dos, según si las cartas están disponibles. */
export function accionDeVenta(cards: Product[]) {
  const sinLlegar = cards.filter((c) => c.status !== "DISPONIBLE").length;
  if (sinLlegar === 0) return "Vender";
  return sinLlegar === cards.length ? "Reservar" : "Vender / reservar";
}

/**
 * Vender varias cartas a un mismo cliente: comprador, moneda y fecha son los
 * mismos para todas, y cada carta lleva su propio precio. Cada una queda como
 * una venta pendiente, igual que si se hubiera vendido sola.
 */
export function VenderVariasModal({
  cards,
  customers,
  onQuitar,
  onClose,
  onDone,
}: {
  cards: Product[];
  customers: Customer[];
  onQuitar: (productId: string) => void;
  onClose: () => void;
  onDone: (cartas: number, comprador: string) => void;
}) {
  const comprador = useComprador(customers);
  // Las cartas con precio anotado arrancan con él. La moneda es una sola para
  // toda la venta: es la de la primera carta con precio, y solo se prellenan
  // las que están en esa moneda (los otros precios quedan para poner a mano).
  const monedaInicial = cards.find((c) => c.salePriceCurrency)?.salePriceCurrency ?? "ARS";
  const [precios, setPrecios] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      cards
        .filter((c) => c.salePrice != null && c.salePriceCurrency === monedaInicial)
        .map((c) => [c.id, String(Number(c.salePrice))])
    )
  );
  // Cuántas unidades de cada producto con stock (las cartas son siempre 1).
  const [cantidades, setCantidades] = useState<Record<string, string>>({});
  const cantidadDe = (c: Product) => (disponiblesDe(c) > 1 ? Number(cantidades[c.id] ?? "1") : 1);
  const [costos, setCostos] = useState<Record<string, number>>({});
  const [currency, setCurrency] = useState<Currency>(monedaInicial);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cls = "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";

  // Cuánto costó cada carta, para poder ponerle precio sin ir a Compras.
  const [idsIniciales] = useState(() => cards.map((c) => c.id));
  useEffect(() => {
    let vigente = true;
    for (const id of idsIniciales) {
      api
        .get<{ costo: { costoRealUnitarioUsd: number } }>(`/products/${id}`)
        .then((d) => vigente && setCostos((c) => ({ ...c, [id]: Number(d.costo.costoRealUnitarioUsd) })))
        .catch(() => undefined);
    }
    return () => {
      vigente = false;
    };
  }, [idsIniciales]);

  const accion = accionDeVenta(cards);
  const total = cards.reduce((acc, c) => acc + (Number(precios[c.id]) || 0) * (cantidadDe(c) || 0), 0);

  async function submit() {
    if (!comprador.buyerName.trim()) return setErr("Elegí o escribí el comprador.");
    const sinPrecio = cards.find((c) => !(Number(precios[c.id]) > 0));
    if (sinPrecio) return setErr(`Falta el precio de ${sinPrecio.player || sinPrecio.name}.`);
    const malaCantidad = cards.find((c) => {
      const n = cantidadDe(c);
      return !Number.isInteger(n) || n < 1 || n > disponiblesDe(c);
    });
    if (malaCantidad) {
      return setErr(`La cantidad de ${malaCantidad.player || malaCantidad.name} tiene que ser entre 1 y ${disponiblesDe(malaCantidad)}.`);
    }
    setSaving(true);
    setErr(null);
    try {
      await api.post("/sales/quick-batch", {
        cards: cards.map((c) => ({ productId: c.id, amountOriginal: Number(precios[c.id]), quantity: cantidadDe(c) })),
        customerId: comprador.customerId ?? undefined,
        buyerName: comprador.buyerName.trim(),
        buyerContact: comprador.buyerContact.trim() || undefined,
        currency,
        date,
      });
      onDone(cards.length, comprador.buyerName.trim());
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  return (
    <Modal title={`${accion} ${cards.length} carta(s)`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          {accion === "Vender" ? (
            <>
              Anotá a quién se las vendés y el precio de cada una. Quedan <b>pendientes de pago</b>; el ingreso en USD lo
              cargás cuando te paguen.
            </>
          ) : (
            <>
              Anotá para quién son y el precio de cada una. Las que todavía no llegaron quedan <b>reservadas</b>: las vas
              a poder cobrar cuando lleguen.
            </>
          )}
        </p>

        <CamposComprador comprador={comprador} customers={customers} cls={cls} />

        <div className="grid grid-cols-2 gap-2">
          <select className={cls} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            <option value="ARS">ARS</option>
            <option value="USD">USD</option>
          </select>
          <input className={cls} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>

        <ul className="border border-border rounded-md divide-y divide-border max-h-72 overflow-y-auto">
          {cards.map((c) => (
            <li key={c.id} className="px-3 py-2 flex items-center gap-3">
              <div className="flex-1 min-w-0 text-sm">
                <div className="truncate">{c.player || c.name}</div>
                <div className="text-xs text-ink-muted truncate">
                  {[c.set, c.cardNumber && `#${c.cardNumber}`, c.language, c.insertName, c.parallel]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </div>
                <div className="text-xs text-ink-muted">
                  {costos[c.id] != null && <>Costo US$ {montoCorto(costos[c.id])}{disponiblesDe(c) > 1 && " c/u"}</>}
                  {c.hasDetails && <span className="text-negative"> ⚠ Con detalles</span>}
                  {c.status !== "DISPONIBLE" && <span className="text-gold-dark"> · se reserva, no llegó</span>}
                </div>
              </div>
              {disponiblesDe(c) > 1 && (
                <input
                  className={`${cls} !w-16 shrink-0`}
                  type="number"
                  min={1}
                  max={disponiblesDe(c)}
                  step={1}
                  title={`Cuántas (hay ${disponiblesDe(c)} disponibles)`}
                  aria-label={`Cantidad de ${c.player || c.name}`}
                  value={cantidades[c.id] ?? "1"}
                  onChange={(e) => setCantidades((q) => ({ ...q, [c.id]: e.target.value }))}
                />
              )}
              <input
                className={`${cls} !w-28 shrink-0`}
                type="number"
                step="any"
                min="0"
                placeholder={disponiblesDe(c) > 1 ? `c/u (${CURRENCY_SYMBOL[currency]})` : `Precio (${CURRENCY_SYMBOL[currency]})`}
                aria-label={`Precio de ${c.player || c.name}`}
                value={precios[c.id] ?? ""}
                onChange={(e) => setPrecios((p) => ({ ...p, [c.id]: e.target.value }))}
              />
              <button
                type="button"
                onClick={() => onQuitar(c.id)}
                className="text-ink-muted hover:text-negative"
                title="Sacar esta carta de la venta"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>

        <div className="text-sm text-right">
          Total: <b>{CURRENCY_SYMBOL[currency]} {montoExacto(total)}</b>
        </div>

        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cancelar
          </button>
          <button
            onClick={submit}
            disabled={saving}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving ? "Guardando..." : accion === "Reservar" ? "Reservar" : "Anotar venta"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
