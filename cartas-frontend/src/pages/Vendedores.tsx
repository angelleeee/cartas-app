import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Seller } from "../api/types";
import { TopBar } from "../components/TopBar";

export function Vendedores() {
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState("Card Hobby");

  function load() {
    api.get<Seller[]>("/sellers").then(setSellers);
  }
  useEffect(load, []);

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    if (!name) return;
    await api.post("/sellers", { name, platform });
    setName("");
    load();
  }

  return (
    <div>
      <TopBar title="Vendedores" subtitle={`${sellers.length} vendedores`} />

      <form onSubmit={crear} className="flex gap-3 mb-6">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nombre / usuario del vendedor"
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-72"
        />
        <input
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-48"
        />
        <button className="bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft">
          Agregar vendedor
        </button>
      </form>

      <div className="grid grid-cols-3 gap-4">
        {sellers.map((s) => (
          <div key={s.id} className="bg-surface border border-border rounded-lg p-4">
            <p className="font-medium">{s.name}</p>
            <p className="text-xs text-ink-muted mb-3">{s.platform}</p>
            {s.resumen && (
              <div className="text-sm space-y-1">
                <p>Compras: {s.resumen.cantidadCompras}</p>
                <p>Gastado: US$ {s.resumen.totalGastadoUsd.toFixed(2)}</p>
                <p>Precio promedio: US$ {s.resumen.precioPromedioUsd.toFixed(2)}</p>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
