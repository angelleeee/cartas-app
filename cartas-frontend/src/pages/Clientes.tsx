import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Customer } from "../api/types";
import { TopBar } from "../components/TopBar";
import { Modal } from "../components/Modal";

export function Clientes() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Customer | null>(null);

  function load() {
    api.get<Customer[]>("/customers").then(setCustomers);
  }
  useEffect(load, []);

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name) return;
    try {
      await api.post("/customers", { name, contact });
      setName("");
      setContact("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear el cliente.");
    }
  }

  async function guardarEdicion(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    try {
      await api.put(`/customers/${editing.id}`, { name: editing.name, contact: editing.contact });
      setEditing(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el cliente.");
    }
  }

  async function eliminar(c: Customer) {
    setError(null);
    if (!confirm(`¿Eliminar al cliente "${c.name}"? Esta acción no se puede deshacer.`)) return;
    try {
      await api.del(`/customers/${c.id}`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar el cliente.");
    }
  }

  return (
    <div>
      <TopBar title="Clientes" subtitle={`${customers.length} clientes`} />

      <form onSubmit={crear} className="flex gap-3 mb-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nombre"
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-64"
        />
        <input
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder="Contacto (opcional)"
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-64"
        />
        <button className="bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft">
          Agregar cliente
        </button>
      </form>

      {error && (
        <div className="mb-4 mt-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {error}
        </div>
      )}

      <div className="bg-surface border border-border rounded-lg overflow-hidden mt-4">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Nombre</th>
              <th className="px-4 py-2.5 font-medium">Contacto</th>
              <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {customers.map((c) => (
              <tr key={c.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5">{c.name}</td>
                <td className="px-4 py-2.5 text-ink-muted">{c.contact ?? "—"}</td>
                <td className="px-4 py-2.5 text-right">
                  <button
                    onClick={() => setEditing(c)}
                    className="text-ink-muted hover:text-ink mr-3"
                    title="Editar"
                  >
                    ✎
                  </button>
                  <button
                    onClick={() => eliminar(c)}
                    className="text-ink-muted hover:text-red-600"
                    title="Eliminar"
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
            {customers.length === 0 && (
              <tr>
                <td colSpan={3} className="px-4 py-8 text-center text-ink-muted">
                  Todavía no cargaste ningún cliente.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <Modal title="Editar cliente" onClose={() => setEditing(null)}>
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
              <span className="text-ink-muted">Contacto</span>
              <input
                value={editing.contact ?? ""}
                onChange={(e) => setEditing({ ...editing, contact: e.target.value })}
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
