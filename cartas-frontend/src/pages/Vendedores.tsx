import { useEffect, useState } from "react";
import { montoCorto } from "../format";
import { api } from "../api/client";
import type { Seller } from "../api/types";
import { TopBar } from "../components/TopBar";
import { Modal } from "../components/Modal";

export function Vendedores() {
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState("Card Hobby");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Seller | null>(null);

  function load() {
    api.get<Seller[]>("/sellers").then(setSellers);
  }
  useEffect(load, []);

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name) return;
    try {
      await api.post("/sellers", { name, platform });
      setName("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear el vendedor.");
    }
  }

  async function guardarEdicion(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    try {
      await api.put(`/sellers/${editing.id}`, { name: editing.name, platform: editing.platform });
      setEditing(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el vendedor.");
    }
  }

  async function eliminar(s: Seller) {
    setError(null);
    if (!confirm(`¿Eliminar al vendedor "${s.name}"? Esta acción no se puede deshacer.`)) return;
    try {
      await api.del(`/sellers/${s.id}`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar el vendedor.");
    }
  }

  return (
    <div>
      <TopBar title="Vendedores" subtitle={`${sellers.length} vendedores`} />

      <form onSubmit={crear} className="flex flex-col sm:flex-row sm:flex-wrap gap-3 mb-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nombre / usuario del vendedor"
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-full sm:w-72"
        />
        <input
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
          placeholder="Plataforma"
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-full sm:w-48"
        />
        <button className="bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft">
          Agregar vendedor
        </button>
      </form>

      {error && (
        <div className="mb-6 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">
        {sellers.map((s) => (
          <div key={s.id} className="bg-surface border border-border rounded-lg p-4 relative">
            <div className="absolute top-3 right-3 flex gap-2">
              <button
                onClick={() => setEditing(s)}
                title="Editar vendedor"
                className="text-ink-muted hover:text-ink text-sm"
              >
                ✎
              </button>
              <button
                onClick={() => eliminar(s)}
                title="Eliminar vendedor"
                className="text-ink-muted hover:text-red-600 text-sm"
              >
                ✕
              </button>
            </div>
            <p className="font-medium pr-12">{s.name}</p>
            <p className="text-xs text-ink-muted mb-3">{s.platform}</p>
            {s.resumen && (
              <div className="text-sm space-y-1">
                <p>Compras: {s.resumen.cantidadCompras}</p>
                <p>Gastado: US$ {montoCorto(s.resumen.totalGastadoUsd)}</p>
                <p>Precio promedio: US$ {montoCorto(s.resumen.precioPromedioUsd)}</p>
              </div>
            )}
          </div>
        ))}
      </div>

      {editing && (
        <Modal title="Editar vendedor" onClose={() => setEditing(null)}>
          <form onSubmit={guardarEdicion} className="space-y-3">
            <label className="block text-sm">
              <span className="text-ink-muted">Nombre</span>
              <input
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className="mt-1 w-full border border-border rounded-md px-3 py-2 text-sm bg-surface"
              />
            </label>
            <label className="block text-sm">
              <span className="text-ink-muted">Plataforma</span>
              <input
                value={editing.platform ?? ""}
                onChange={(e) => setEditing({ ...editing, platform: e.target.value })}
                className="mt-1 w-full border border-border rounded-md px-3 py-2 text-sm bg-surface"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="border border-border rounded-md px-4 py-2 text-sm hover:bg-paper"
              >
                Cancelar
              </button>
              <button className="bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft">
                Guardar
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
