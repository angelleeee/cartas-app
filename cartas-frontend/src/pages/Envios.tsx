import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Shipment, ShipmentType } from "../api/types";
import { TopBar } from "../components/TopBar";

const EMPTY = {
  name: "",
  type: "DEPOSITO" as ShipmentType,
  shippingCost: "",
  otherCosts: "0",
};

export function Envios() {
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [message, setMessage] = useState<string | null>(null);

  function load() {
    api.get<Shipment[]>("/shipments").then(setShipments);
  }
  useEffect(load, []);

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name || !form.shippingCost) return;
    await api.post("/shipments", {
      name: form.name,
      type: form.type,
      shippingCost: Number(form.shippingCost),
      otherCosts: Number(form.otherCosts || 0),
      currency: "USD",
    });
    setForm(EMPTY);
    load();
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

  return (
    <div>
      <TopBar
        title="Envíos"
        subtitle="Depósito (Card Hobby → depósito) y envíos internacionales (Marítima/Aérea)"
      />

      <form onSubmit={crear} className="bg-surface border border-border rounded-lg p-4 mb-4 grid grid-cols-5 gap-3">
        <input
          placeholder="Nombre (ej: Marítima #003)"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        />
        <select
          value={form.type}
          onChange={(e) => setForm({ ...form, type: e.target.value as ShipmentType })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        >
          <option value="DEPOSITO">Depósito (China-China)</option>
          <option value="INTERNACIONAL">Internacional (Marítima/Aérea)</option>
        </select>
        <input
          type="number"
          step="0.01"
          placeholder="Costo de envío (USD)"
          value={form.shippingCost}
          onChange={(e) => setForm({ ...form, shippingCost: e.target.value })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        />
        <input
          type="number"
          step="0.01"
          placeholder="Otros gastos (USD)"
          value={form.otherCosts}
          onChange={(e) => setForm({ ...form, otherCosts: e.target.value })}
          className="border border-border rounded-md px-3 py-2 text-sm"
        />
        <button className="bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft">
          Crear envío
        </button>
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
            {shipments.map((s) => (
              <tr key={s.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5 font-medium">{s.name}</td>
                <td className="px-4 py-2.5">
                  {s.type === "DEPOSITO" ? "Depósito" : "Internacional"}
                </td>
                <td className="px-4 py-2.5">
                  {s.currency} {(Number(s.shippingCost) + Number(s.otherCosts)).toFixed(2)}
                </td>
                <td className="px-4 py-2.5 text-ink-muted">
                  {s.type === "DEPOSITO"
                    ? "Automática (por cantidad)"
                    : "No se distribuye (gasto general)"}
                </td>
                <td className="px-4 py-2.5">
                  <button
                    onClick={() => distribuir(s.id)}
                    className="text-xs border border-border rounded px-2 py-1 hover:bg-paper"
                  >
                    Recalcular
                  </button>
                </td>
              </tr>
            ))}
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
