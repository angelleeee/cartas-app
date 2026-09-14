import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Product, SaleChannel } from "../api/types";
import { TopBar } from "../components/TopBar";

interface SaleRow {
  id: string;
  date: string;
  channel: SaleChannel;
  items: { quantity: number; unitPriceUsd: number; profitUsd: number; marginPct: number; product: { name: string } }[];
}

const EMPTY = {
  productId: "",
  quantity: "1",
  unitPriceOriginal: "",
  channel: "MERCADO_LIBRE" as SaleChannel,
};

export function Ventas() {
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function load() {
    api.get<SaleRow[]>("/sales").then(setSales);
    api.get<Product[]>("/products?status=DISPONIBLE").then(setProducts);
  }
  useEffect(load, []);

  async function eliminar(saleId: string) {
    setError(null);
    if (!confirm("¿Anular esta venta? Se va a devolver el stock al inventario.")) return;
    try {
      await api.del(`/sales/${saleId}`);
      load();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.productId || !form.unitPriceOriginal) {
      setError("Elegí un producto y el precio de venta.");
      return;
    }
    setSaving(true);
    try {
      await api.post("/sales", {
        date: new Date().toISOString(),
        currency: "USD",
        channel: form.channel,
        items: [
          {
            productId: form.productId,
            quantity: Number(form.quantity),
            unitPriceOriginal: Number(form.unitPriceOriginal),
          },
        ],
      });
      setForm(EMPTY);
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <TopBar title="Ventas" subtitle="Registrar venta y ver ganancia por producto" />

      <form onSubmit={submit} className="bg-surface border border-border rounded-lg p-4 mb-6 grid grid-cols-5 gap-3">
        <select
          value={form.productId}
          onChange={(e) => setForm({ ...form, productId: e.target.value })}
          className="col-span-2 border border-border rounded-md px-3 py-2 text-sm"
        >
          <option value="">Producto disponible...</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.quantity} disp.)
            </option>
          ))}
        </select>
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
          placeholder="Precio de venta (USD)"
          value={form.unitPriceOriginal}
          onChange={(e) => setForm({ ...form, unitPriceOriginal: e.target.value })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        />
        <select
          value={form.channel}
          onChange={(e) => setForm({ ...form, channel: e.target.value as SaleChannel })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        >
          <option value="INSTAGRAM">Instagram</option>
          <option value="WHATSAPP">WhatsApp</option>
          <option value="MERCADO_LIBRE">Mercado Libre</option>
          <option value="PRESENCIAL">Presencial</option>
          <option value="OTRO">Otro</option>
        </select>
        <button
          disabled={saving}
          className="col-span-5 bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft disabled:opacity-50"
        >
          {saving ? "Guardando..." : "Registrar venta"}
        </button>
        {error && <p className="col-span-5 text-negative text-sm">{error}</p>}
      </form>

      <div className="bg-surface border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Fecha</th>
              <th className="px-4 py-2.5 font-medium">Producto</th>
              <th className="px-4 py-2.5 font-medium">Canal</th>
              <th className="px-4 py-2.5 font-medium">Precio</th>
              <th className="px-4 py-2.5 font-medium">Ganancia</th>
              <th className="px-4 py-2.5 font-medium">Margen</th>
              <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {sales.flatMap((s) =>
              s.items.map((item, i) => (
                <tr key={`${s.id}-${i}`} className="border-b border-border last:border-0">
                  <td className="px-4 py-2.5">{new Date(s.date).toLocaleDateString("es-AR")}</td>
                  <td className="px-4 py-2.5">{item.product.name}</td>
                  <td className="px-4 py-2.5">{s.channel}</td>
                  <td className="px-4 py-2.5">US$ {Number(item.unitPriceUsd).toFixed(2)}</td>
                  <td className="px-4 py-2.5 text-positive">US$ {Number(item.profitUsd).toFixed(2)}</td>
                  <td className="px-4 py-2.5">{Number(item.marginPct).toFixed(1)}%</td>
                  <td className="px-4 py-2.5 text-right">
                    {i === 0 && (
                      <button
                        onClick={() => eliminar(s.id)}
                        className="text-ink-muted hover:text-red-600"
                        title="Anular venta"
                      >
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
