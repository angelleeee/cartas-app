import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import type { Currency, Seller, Shipment, ShipmentType } from "../api/types";
import { TopBar } from "../components/TopBar";

const CURRENCY_SYMBOL: Record<Currency, string> = { CNY: "¥", USD: "US$", ARS: "$" };

const TYPE_LABELS: Record<ShipmentType, string> = {
  DEPOSITO: "Cardhobby → depósito",
  DEPOSITO_COURIER: "Depósito → courier",
  INTERNACIONAL: "Internacional (Marítima/Aérea)",
};

const EMPTY = {
  name: "",
  type: "DEPOSITO" as ShipmentType,
  sellerId: "",
  currency: "CNY" as Currency,
  shippingCost: "",
  otherCosts: "0",
  unitsPerUsd: "",
};

export function Envios() {
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function load() {
    api.get<Shipment[]>("/shipments").then(setShipments);
  }
  useEffect(() => {
    load();
    api.get<Seller[]>("/sellers").then(setSellers);
    api.get<{ unitsPerUsd: number }>("/exchange-rate?from=CNY").then((r) =>
      setForm((f) => ({ ...f, unitsPerUsd: String(r.unitsPerUsd) }))
    );
  }, []);

  const patch = (p: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...p }));

  const usdPreview = useMemo(() => {
    const total = Number(form.shippingCost || 0) + Number(form.otherCosts || 0);
    if (!total) return null;
    if (form.currency === "USD") return total;
    const units = Number(form.unitsPerUsd);
    return units > 0 ? total / units : null;
  }, [form.shippingCost, form.otherCosts, form.currency, form.unitsPerUsd]);

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.name || !form.shippingCost) return setError("Completá nombre y costo de envío.");
    const units = Number(form.unitsPerUsd);
    if (form.currency !== "USD" && (!units || units <= 0))
      return setError("Cargá la tasa de cambio (ej: 6.7).");

    const exchangeRate = form.currency === "USD" ? 1 : 1 / units;
    await api.post("/shipments", {
      name: form.name,
      type: form.type,
      sellerId: form.type === "DEPOSITO" && form.sellerId ? form.sellerId : undefined,
      shippingCost: Number(form.shippingCost),
      otherCosts: Number(form.otherCosts || 0),
      currency: form.currency,
      exchangeRate,
    });
    setForm((f) => ({ ...EMPTY, unitsPerUsd: f.unitsPerUsd }));
    load();
  }

  async function eliminar(s: Shipment) {
    setMessage(null);
    if (!confirm(`¿Eliminar el envío "${s.name}"? Se quitará la distribución de costos de sus productos.`)) return;
    try {
      await api.del(`/shipments/${s.id}`);
      load();
    } catch (err: any) {
      setMessage(err.message);
    }
  }

  async function distribuir(id: string) {
    setMessage(null);
    try {
      const result = await api.post<{ distributed: boolean; reason?: string; totalCostUsd?: number }>(
        `/shipments/${id}/distribute`,
        {}
      );
      setMessage(
        result.distributed
          ? `Distribuido — costo total repartido: US$ ${result.totalCostUsd?.toFixed(2)}`
          : `No se distribuyó: ${result.reason}`
      );
      load();
    } catch (err: any) {
      setMessage(err.message);
    }
  }

  const inputCls =
    "border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40";

  return (
    <div>
      <TopBar
        title="Envíos"
        subtitle="Cardhobby → depósito (por vendedor), depósito → courier, e internacional"
      />

      <form onSubmit={crear} className="bg-surface border border-border rounded-lg p-4 mb-4 space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <input
            placeholder="Nombre (ej: Marítima #003)"
            value={form.name}
            onChange={(e) => patch({ name: e.target.value })}
            className={`${inputCls} md:col-span-2`}
          />
          <select value={form.type} onChange={(e) => patch({ type: e.target.value as ShipmentType })} className={inputCls}>
            <option value="DEPOSITO">{TYPE_LABELS.DEPOSITO}</option>
            <option value="DEPOSITO_COURIER">{TYPE_LABELS.DEPOSITO_COURIER}</option>
            <option value="INTERNACIONAL">{TYPE_LABELS.INTERNACIONAL}</option>
          </select>
          <select value={form.currency} onChange={(e) => patch({ currency: e.target.value as Currency })} className={inputCls}>
            <option value="CNY">CNY (¥)</option>
            <option value="USD">USD</option>
            <option value="ARS">ARS</option>
          </select>
        </div>

        {form.type === "DEPOSITO" && (
          <select value={form.sellerId} onChange={(e) => patch({ sellerId: e.target.value })} className={`${inputCls} w-full`}>
            <option value="">¿De qué vendedor es este envío? (Cardhobby → depósito)</option>
            {sellers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-center">
          <input
            type="number"
            step="0.01"
            placeholder={`Costo de envío (${CURRENCY_SYMBOL[form.currency]})`}
            value={form.shippingCost}
            onChange={(e) => patch({ shippingCost: e.target.value })}
            className={inputCls}
          />
          <input
            type="number"
            step="0.01"
            placeholder={`Otros gastos (${CURRENCY_SYMBOL[form.currency]})`}
            value={form.otherCosts}
            onChange={(e) => patch({ otherCosts: e.target.value })}
            className={inputCls}
          />
          <div className="flex items-center gap-1">
            <span className="text-xs text-ink-muted whitespace-nowrap">1 USD =</span>
            <input
              type="number"
              step="0.0001"
              value={form.unitsPerUsd}
              onChange={(e) => patch({ unitsPerUsd: e.target.value })}
              className={`${inputCls} w-full`}
              title="Cuántos CNY equivalen a 1 USD"
              disabled={form.currency === "USD"}
            />
            <span className="text-xs text-ink-muted">{form.currency}</span>
          </div>
          <div className="text-sm text-ink-muted text-right">
            {usdPreview != null && <span>≈ US$ {usdPreview.toFixed(2)}</span>}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button className="bg-ink text-white rounded-md px-5 py-2 text-sm font-medium hover:bg-ink-soft">
            Crear envío
          </button>
          {error && <span className="text-negative text-sm">{error}</span>}
        </div>
      </form>

      {message && <p className="text-sm text-ink-muted mb-4">{message}</p>}

      <div className="bg-surface border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Envío</th>
              <th className="px-4 py-2.5 font-medium">Tipo</th>
              <th className="px-4 py-2.5 font-medium">Costo</th>
              <th className="px-4 py-2.5 font-medium">Distribución</th>
              <th className="px-4 py-2.5 font-medium"></th>
            </tr>
          </thead>
          <tbody>
            {shipments.map((s) => {
              const orig = Number(s.shippingCost) + Number(s.otherCosts);
              const usd = s.currency === "USD" ? orig : orig * Number(s.exchangeRate ?? 0);
              return (
                <tr key={s.id} className="border-b border-border last:border-0">
                  <td className="px-4 py-2.5 font-medium">{s.name}</td>
                  <td className="px-4 py-2.5">
                    {TYPE_LABELS[s.type]}
                    {s.type === "DEPOSITO" && s.seller && (
                      <div className="text-xs text-ink-muted">Vendedor: {s.seller.name}</div>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    {CURRENCY_SYMBOL[s.currency]} {orig.toFixed(2)}
                    {s.currency !== "USD" && <span className="text-ink-muted"> · ≈ US$ {usd.toFixed(2)}</span>}
                  </td>
                  <td className="px-4 py-2.5 text-ink-muted">
                    {s.type === "INTERNACIONAL" ? "No se distribuye (gasto general)" : "Automática (por cantidad)"}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => distribuir(s.id)}
                        className="text-xs border border-border rounded px-2 py-1 hover:bg-paper"
                      >
                        Recalcular
                      </button>
                      <button onClick={() => eliminar(s)} className="text-ink-muted hover:text-negative" title="Eliminar envío">
                        ✕
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {shipments.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-ink-muted">
                  Todavía no creaste ningún envío.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
