import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { SaleChannel } from "../api/types";
import { TopBar } from "../components/TopBar";

interface SaleRow {
  id: string;
  date: string;
  channel: SaleChannel;
  status: string;
  buyerName: string | null;
  customer: { name: string } | null;
  items: { quantity: number; unitPriceUsd: number; profitUsd: number; marginPct: number; product: { name: string } }[];
}

const CHANNEL_LABEL: Record<SaleChannel, string> = {
  INSTAGRAM: "Instagram",
  WHATSAPP: "WhatsApp",
  MERCADO_LIBRE: "Mercado Libre",
  PRESENCIAL: "Presencial",
  OTRO: "Otro",
};

export function Ventas() {
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  function load() {
    api.get<SaleRow[]>("/sales").then(setSales);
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

  return (
    <div>
      <TopBar title="Ventas" subtitle="Historial de ventas y ganancia por producto" />

      {error && <p className="text-negative text-sm mb-4">{error}</p>}

      <div className="bg-surface border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Fecha</th>
              <th className="px-4 py-2.5 font-medium">Producto</th>
              <th className="px-4 py-2.5 font-medium">Cliente</th>
              <th className="px-4 py-2.5 font-medium">Canal</th>
              <th className="px-4 py-2.5 font-medium">Estado</th>
              <th className="px-4 py-2.5 font-medium">Precio</th>
              <th className="px-4 py-2.5 font-medium">Ganancia</th>
              <th className="px-4 py-2.5 font-medium">Margen</th>
              <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {sales.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-6 text-center text-ink-muted">
                  Todavía no hay ventas registradas.
                </td>
              </tr>
            )}
            {sales.flatMap((s) =>
              s.items.map((item, i) => {
                const pendiente = s.status === "PENDIENTE";
                return (
                  <tr key={`${s.id}-${i}`} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5">{new Date(s.date).toLocaleDateString("es-AR")}</td>
                    <td className="px-4 py-2.5">{item.product.name}</td>
                    <td className="px-4 py-2.5">{s.customer?.name ?? s.buyerName ?? "—"}</td>
                    <td className="px-4 py-2.5">{CHANNEL_LABEL[s.channel] ?? s.channel}</td>
                    <td className="px-4 py-2.5">
                      {pendiente ? (
                        <span className="text-ink-muted">Pendiente de pago</span>
                      ) : (
                        <span className="text-positive">Cobrada</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">{pendiente ? "—" : `US$ ${Number(item.unitPriceUsd).toFixed(2)}`}</td>
                    <td className="px-4 py-2.5 text-positive">
                      {pendiente ? "—" : `US$ ${Number(item.profitUsd).toFixed(2)}`}
                    </td>
                    <td className="px-4 py-2.5">{pendiente ? "—" : `${Number(item.marginPct).toFixed(1)}%`}</td>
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
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
