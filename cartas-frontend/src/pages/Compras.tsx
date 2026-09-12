import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Currency, Seller } from "../api/types";
import { TopBar } from "../components/TopBar";

interface PurchaseRow {
  id: string;
  date: string;
  currency: Currency;
  seller: { name: string };
  items: { quantity: number; unitPriceUsd: number; product: { name: string } }[];
}

const EMPTY_FORM = {
  sellerId: "",
  date: new Date().toISOString().slice(0, 10),
  currency: "CNY" as Currency,
  exchangeRate: "",
  productName: "",
  quantity: "1",
  unitPriceOriginal: "",
};

export function Compras() {
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function load() {
    api.get<PurchaseRow[]>("/purchases").then(setPurchases);
    api.get<Seller[]>("/sellers").then(setSellers);
  }

  useEffect(load, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.sellerId || !form.productName || !form.unitPriceOriginal) {
      setError("Completá vendedor, producto y precio.");
      return;
    }
    setSaving(true);
    try {
      await api.post("/purchases", {
        sellerId: form.sellerId,
        date: form.date,
        currency: form.currency,
        exchangeRate: Number(form.exchangeRate || 1),
        items: [
          {
            product: { type: "CARTA", name: form.productName },
            quantity: Number(form.quantity),
            unitPriceOriginal: Number(form.unitPriceOriginal),
          },
        ],
      });
      setForm(EMPTY_FORM);
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <TopBar title="Compras" subtitle="Registrar y ver compras" />

      <form onSubmit={submit} className="bg-surface border border-border rounded-lg p-4 mb-6 grid grid-cols-6 gap-3">
        <select
          value={form.sellerId}
          onChange={(e) => setForm({ ...form, sellerId: e.target.value })}
          className="col-span-2 border border-border rounded-md px-3 py-2 text-sm"
        >
          <option value="">Vendedor...</option>
          {sellers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={form.date}
          onChange={(e) => setForm({ ...form, date: e.target.value })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        />
        <input
          placeholder="Producto (ej: Luka Doncic Prizm Silver)"
          value={form.productName}
          onChange={(e) => setForm({ ...form, productName: e.target.value })}
          className="col-span-3 border border-border rounded-md px-3 py-2 text-sm"
        />
        <input
          type="number"
          min={1}
          value={form.quantity}
          onChange={(e) => setForm({ ...form, quantity: e.target.value })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        />
        <input
          type="number"
          step="0.01"
          placeholder="Precio unitario"
          value={form.unitPriceOriginal}
          onChange={(e) => setForm({ ...form, unitPriceOriginal: e.target.value })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        />
        <select
          value={form.currency}
          onChange={(e) => setForm({ ...form, currency: e.target.value as Currency })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        >
          <option value="CNY">CNY (¥)</option>
          <option value="USD">USD</option>
          <option value="ARS">ARS</option>
        </select>
        <input
          type="number"
          step="0.000001"
          placeholder="Tipo de cambio a USD"
          value={form.exchangeRate}
          onChange={(e) => setForm({ ...form, exchangeRate: e.target.value })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={saving}
          className="col-span-2 bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft disabled:opacity-50"
        >
          {saving ? "Guardando..." : "Agregar compra"}
        </button>
        {error && <p className="col-span-6 text-negative text-sm">{error}</p>}
      </form>

      <div className="bg-surface border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Fecha</th>
              <th className="px-4 py-2.5 font-medium">Vendedor</th>
              <th className="px-4 py-2.5 font-medium">Producto</th>
              <th className="px-4 py-2.5 font-medium">Cantidad</th>
              <th className="px-4 py-2.5 font-medium">Costo (USD)</th>
            </tr>
          </thead>
          <tbody>
            {purchases.flatMap((p) =>
              p.items.map((item, i) => (
                <tr key={`${p.id}-${i}`} className="border-b border-border last:border-0">
                  <td className="px-4 py-2.5">{new Date(p.date).toLocaleDateString("es-AR")}</td>
                  <td className="px-4 py-2.5">{p.seller.name}</td>
                  <td className="px-4 py-2.5">{item.product.name}</td>
                  <td className="px-4 py-2.5">{item.quantity}</td>
                  <td className="px-4 py-2.5">US$ {Number(item.unitPriceUsd).toFixed(2)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
