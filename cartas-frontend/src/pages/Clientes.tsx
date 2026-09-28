import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { Customer } from "../api/types";
import { TopBar } from "../components/TopBar";
import { Modal } from "../components/Modal";
import { telefonoWhatsapp } from "../aviso";

interface CustomerDetail {
  id: string;
  name: string;
  contact: string | null;
  blocked: boolean;
  sales: {
    id: string;
    date: string;
    status: string;
    paidDate: string | null;
    items: {
      quantity: number;
      unitPriceUsd: number;
      product: { name: string; player?: string | null; set?: string | null; sport?: string | null };
    }[];
  }[];
}

export function Clientes() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [historial, setHistorial] = useState<CustomerDetail | null>(null);

  function load() {
    api
      .get<Customer[]>("/customers")
      .then(setCustomers)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar los clientes."));
  }
  useEffect(load, []);

  const avisar = (msg: string) => {
    setFlash(msg);
    setTimeout(() => setFlash(null), 3000);
  };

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

  async function bloquear(c: Customer) {
    setError(null);
    const reservas = c.resumen?.ventasPendientes ?? 0;
    const ok = confirm(
      `¿Bloquear a ${c.name}?\n\n` +
        `• Se dan de baja sus ${reservas} carta(s) reservada(s), que vuelven a estar disponibles.\n` +
        `• Sus ventas ya cobradas quedan intactas en el historial.\n` +
        `• No se le va a poder reservar nada nuevo hasta desbloquearlo.`
    );
    if (!ok) return;
    try {
      const r = await api.put<{ ventasCanceladas: number }>(`/customers/${c.id}/block`, {});
      load();
      avisar(`${c.name} quedó bloqueado · ${r.ventasCanceladas} reserva(s) dada(s) de baja`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo bloquear al cliente.");
    }
  }

  async function desbloquear(c: Customer) {
    setError(null);
    try {
      await api.put(`/customers/${c.id}/unblock`, {});
      load();
      avisar(`${c.name} quedó activo de nuevo`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo desbloquear al cliente.");
    }
  }

  async function verHistorial(c: Customer) {
    setError(null);
    try {
      setHistorial(await api.get<CustomerDetail>(`/customers/${c.id}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el historial.");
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

  const bloqueados = customers.filter((c) => c.blocked).length;

  return (
    <div>
      <TopBar
        title="Clientes"
        subtitle={`${customers.length} clientes${bloqueados > 0 ? ` · ${bloqueados} bloqueado(s)` : ""}`}
      />

      <form
        onSubmit={crear}
        className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start gap-3 mb-2"
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nombre"
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-full sm:w-64"
        />
        <div className="w-full sm:w-64">
          <input
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            placeholder="Contacto (opcional)"
            className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-full"
          />
          <PistaWhatsapp contacto={contact} />
        </div>
        <button className="bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft">
          Agregar cliente
        </button>
        {flash && <span className="text-positive text-sm sm:self-center">✓ {flash}</span>}
      </form>

      {error && (
        <div className="mb-4 mt-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {error}
        </div>
      )}

      <div className="bg-surface border border-border rounded-lg overflow-x-auto mt-4">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Nombre</th>
              <th className="px-4 py-2.5 font-medium">Contacto</th>
              <th className="px-4 py-2.5 font-medium">Estado</th>
              <th className="px-4 py-2.5 font-medium">Compras concretadas</th>
              <th className="px-4 py-2.5 font-medium">Reservas</th>
              <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {customers.map((c) => (
              <tr key={c.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5">{c.name}</td>
                <td className="px-4 py-2.5 text-ink-muted">{c.contact ?? "—"}</td>
                <td className="px-4 py-2.5">
                  {c.blocked ? (
                    <span className="text-xs bg-negative-soft text-negative px-2 py-0.5 rounded">Bloqueado</span>
                  ) : (
                    <span className="text-xs bg-positive-soft text-positive px-2 py-0.5 rounded">Activo</span>
                  )}
                </td>
                <td className="px-4 py-2.5">
                  {c.resumen ? (
                    <>
                      {c.resumen.ventasConcretadas}{" "}
                      <span className="text-ink-muted">
                        · US$ {c.resumen.totalCompradoUsd.toFixed(2)}
                      </span>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-4 py-2.5 text-ink-muted">{c.resumen?.ventasPendientes ?? 0}</td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      onClick={() => verHistorial(c)}
                      className="text-xs border border-border rounded-md px-2 py-1 text-ink-muted hover:text-ink"
                    >
                      Historial
                    </button>
                    {c.blocked ? (
                      <button
                        onClick={() => desbloquear(c)}
                        className="text-xs border border-positive/40 text-positive rounded-md px-2 py-1 hover:bg-positive-soft"
                      >
                        Desbloquear
                      </button>
                    ) : (
                      <button
                        onClick={() => bloquear(c)}
                        className="text-xs border border-border text-ink-muted rounded-md px-2 py-1 hover:border-negative/40 hover:text-negative"
                        title="No cumplió: bloquearlo y liberar sus cartas reservadas"
                      >
                        Bloquear
                      </button>
                    )}
                    <button onClick={() => setEditing(c)} className="text-ink-muted hover:text-ink px-1" title="Editar">
                      ✎
                    </button>
                    <button
                      onClick={() => eliminar(c)}
                      className="text-ink-muted hover:text-negative px-1"
                      title="Eliminar"
                    >
                      ✕
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {customers.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-ink-muted">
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
              <PistaWhatsapp contacto={editing.contact ?? ""} />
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

      {historial && <HistorialModal detalle={historial} onClose={() => setHistorial(null)} />}
    </div>
  );
}

/**
 * Cómo va a quedar el contacto a la hora de avisarle por WhatsApp desde
 * Ventas. Se ve mientras se escribe, así un número mal cargado se nota acá y
 * no recién cuando hay que mandar el listado del pedido.
 */
function PistaWhatsapp({ contacto }: { contacto: string }) {
  if (!contacto.trim()) return null;
  const telefono = telefonoWhatsapp(contacto);
  return telefono ? (
    <p className="text-xs text-positive mt-1">WhatsApp: +{telefono}</p>
  ) : (
    <p className="text-xs text-ink-muted mt-1">
      No se entiende como teléfono, así que no vas a poder avisarle por WhatsApp desde Ventas. Si es
      del exterior, escribilo con el + y el código de país.
    </p>
  );
}

function HistorialModal({ detalle, onClose }: { detalle: CustomerDetail; onClose: () => void }) {
  const concretadas = detalle.sales.filter((s) => s.status !== "PENDIENTE");
  const totalUsd = concretadas.reduce(
    (acc, s) => acc + s.items.reduce((a, i) => a + Number(i.unitPriceUsd) * i.quantity, 0),
    0
  );

  return (
    <Modal title={`Historial · ${detalle.name}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          Compras ya cobradas. Las reservas pendientes no aparecen acá: se ven en Ventas → A concretar.
        </p>
        {concretadas.length === 0 ? (
          <p className="text-sm text-ink-muted">Este cliente todavía no tiene compras cobradas.</p>
        ) : (
          <>
            <div className="border border-border rounded-md overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-paper text-left text-ink-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Fecha</th>
                    <th className="px-3 py-2 font-medium">Carta</th>
                    <th className="px-3 py-2 font-medium text-right">Cobrado</th>
                  </tr>
                </thead>
                <tbody>
                  {concretadas.flatMap((s) =>
                    s.items.map((item, i) => (
                      <tr key={`${s.id}-${i}`} className="border-t border-border">
                        <td className="px-3 py-2 whitespace-nowrap">
                          {new Date(s.paidDate ?? s.date).toLocaleDateString("es-AR", { timeZone: "UTC" })}
                        </td>
                        <td className="px-3 py-2">
                          {item.product.player || item.product.name}
                          {item.product.set && <span className="text-ink-muted"> · {item.product.set}</span>}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          US$ {Number(item.unitPriceUsd).toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <p className="text-sm text-right">
              Total comprado: <b>US$ {totalUsd.toFixed(2)}</b>
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
