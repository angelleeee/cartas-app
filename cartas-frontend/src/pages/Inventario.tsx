import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Product, ProductStatus, ProductType } from "../api/types";
import { TopBar } from "../components/TopBar";

const STATUS_LABEL: Record<ProductStatus, string> = {
  EN_TRANSITO_DEPOSITO: "En tránsito al depósito",
  EN_DEPOSITO: "En depósito",
  EN_TRANSITO_ARGENTINA: "En tránsito a Argentina",
  EN_ARGENTINA: "En Argentina",
  DISPONIBLE: "Disponible",
  RESERVADO: "Reservado",
  VENDIDO: "Vendido",
};

export function Inventario() {
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState("");
  const [type, setType] = useState<ProductType | "">("");
  const [status, setStatus] = useState<ProductStatus | "">("");
  const [loading, setLoading] = useState(true);

  function load() {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (type) params.set("type", type);
    if (status) params.set("status", status);
    setLoading(true);
    api
      .get<Product[]>(`/products?${params.toString()}`)
      .then(setProducts)
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    const t = setTimeout(load, 250); // debounce de la búsqueda
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, type, status]);

  return (
    <div>
      <TopBar title="Inventario" subtitle={`${products.length} productos`} />

      <div className="flex gap-3 mb-4">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por jugador, set, insert..."
          className="flex-1 border border-border rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-gold/40"
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value as ProductType | "")}
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface"
        >
          <option value="">Todos los tipos</option>
          <option value="CARTA">Cartas</option>
          <option value="ACCESORIO">Accesorios</option>
          <option value="GENERAL">General</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as ProductStatus | "")}
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface"
        >
          <option value="">Todos los estados</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-surface border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Producto</th>
              <th className="px-4 py-2.5 font-medium">Jugador / detalle</th>
              <th className="px-4 py-2.5 font-medium">Cantidad</th>
              <th className="px-4 py-2.5 font-medium">Estado</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.id} className="border-b border-border last:border-0 hover:bg-paper/60">
                <td className="px-4 py-2.5">{p.name}</td>
                <td className="px-4 py-2.5 text-ink-muted">
                  {[p.player, p.set, p.insertName, p.parallel].filter(Boolean).join(" · ") || "—"}
                </td>
                <td className="px-4 py-2.5">{p.quantity}</td>
                <td className="px-4 py-2.5">
                  <span className="text-xs bg-gold-soft text-gold-dark px-2 py-1 rounded">
                    {STATUS_LABEL[p.status]}
                  </span>
                </td>
              </tr>
            ))}
            {!loading && products.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-ink-muted">
                  No hay productos que coincidan con la búsqueda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
