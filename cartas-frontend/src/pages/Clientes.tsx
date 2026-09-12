import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Customer } from "../api/types";
import { TopBar } from "../components/TopBar";

export function Clientes() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");

  function load() {
    api.get<Customer[]>("/customers").then(setCustomers);
  }
  useEffect(load, []);

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    if (!name) return;
    await api.post("/customers", { name, contact });
    setName("");
    setContact("");
    load();
  }

  return (
    <div>
      <TopBar title="Clientes" subtitle={`${customers.length} clientes`} />

      <form onSubmit={crear} className="flex gap-3 mb-6">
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

      <div className="bg-surface border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Nombre</th>
              <th className="px-4 py-2.5 font-medium">Contacto</th>
            </tr>
          </thead>
          <tbody>
            {customers.map((c) => (
              <tr key={c.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5">{c.name}</td>
                <td className="px-4 py-2.5 text-ink-muted">{c.contact ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
