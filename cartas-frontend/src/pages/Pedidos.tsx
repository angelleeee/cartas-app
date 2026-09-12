import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Order } from "../api/types";
import { TopBar } from "../components/TopBar";

export function Pedidos() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [newNumber, setNewNumber] = useState("");

  function load() {
    api.get<Order[]>("/orders").then(setOrders);
  }
  useEffect(load, []);

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    if (!newNumber) return;
    await api.post("/orders", { number: newNumber, date: new Date().toISOString() });
    setNewNumber("");
    load();
  }

  return (
    <div>
      <TopBar title="Pedidos" subtitle={`${orders.length} pedidos`} />

      <form onSubmit={crear} className="flex gap-3 mb-6">
        <input
          value={newNumber}
          onChange={(e) => setNewNumber(e.target.value)}
          placeholder="Número de pedido (ej: 2026-08-01)"
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-72"
        />
        <button className="bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft">
          Nuevo pedido
        </button>
      </form>

      <div className="bg-surface border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Pedido</th>
              <th className="px-4 py-2.5 font-medium">Fecha</th>
              <th className="px-4 py-2.5 font-medium">Estado</th>
              <th className="px-4 py-2.5 font-medium">Productos</th>
              <th className="px-4 py-2.5 font-medium">Total (USD)</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5 font-medium">{o.number}</td>
                <td className="px-4 py-2.5">{new Date(o.date).toLocaleDateString("es-AR")}</td>
                <td className="px-4 py-2.5">{o.status}</td>
                <td className="px-4 py-2.5">{o.cantidadProductos ?? 0}</td>
                <td className="px-4 py-2.5">US$ {(o.totalUsd ?? 0).toFixed(2)}</td>
              </tr>
            ))}
            {orders.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-ink-muted">
                  Todavía no creaste ningún pedido.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
