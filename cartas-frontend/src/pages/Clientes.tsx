import { useEffect, useState } from "react";
import { api } from "../api/client";
import { fechaCorta, montoCorto } from "../format";
import { useAviso } from "../useAviso";
import type { Customer, CustomerWish, WishMatch } from "../api/types";
import { TopBar } from "../components/TopBar";
import { Modal } from "../components/Modal";
import { CampoContacto } from "../components/CampoContacto";
import { linkWhatsapp, telefonoWhatsapp } from "../aviso";
import { armarOferta, describirCarta } from "../oferta";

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
  const [flash, avisar] = useAviso();
  const [editing, setEditing] = useState<Customer | null>(null);
  const [historial, setHistorial] = useState<CustomerDetail | null>(null);
  const [deseosDe, setDeseosDe] = useState<Customer | null>(null);
  const [paraOfrecer, setParaOfrecer] = useState<WishMatch[]>([]);

  function load() {
    api
      .get<Customer[]>("/customers")
      .then(setCustomers)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar los clientes."));
    api.get<WishMatch[]>("/wishes/matches").then(setParaOfrecer).catch(() => undefined);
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
        <CampoContacto
          valor={contact}
          onChange={setContact}
          placeholder="Contacto (opcional)"
          className="w-full sm:w-96"
        />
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

      <ParaOfrecer matches={paraOfrecer} />

      <div className="bg-surface border border-border rounded-lg overflow-x-auto mt-4">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Nombre</th>
              <th className="px-4 py-2.5 font-medium">Contacto</th>
              <th className="px-4 py-2.5 font-medium">Estado</th>
              <th className="px-4 py-2.5 font-medium">Compras concretadas</th>
              <th className="px-4 py-2.5 font-medium">Reservas</th>
              <th className="px-4 py-2.5 font-medium">Busca</th>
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
                        · US$ {montoCorto(c.resumen.totalCompradoUsd)}
                      </span>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-4 py-2.5 text-ink-muted">{c.resumen?.ventasPendientes ?? 0}</td>
                <td className="px-4 py-2.5">
                  <button
                    onClick={() => setDeseosDe(c)}
                    className="text-xs border border-border rounded-md px-2 py-1 text-ink-muted hover:text-ink whitespace-nowrap"
                    title="Cartas que anda buscando este cliente"
                  >
                    {c.deseos ? `${c.deseos} carta(s)` : "+ Anotar"}
                  </button>
                </td>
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
                <td colSpan={7} className="px-4 py-8 text-center text-ink-muted">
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
              <CampoContacto
                valor={editing.contact ?? ""}
                onChange={(contacto) => setEditing({ ...editing, contact: contacto })}
                className="mt-1"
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

      {historial && <HistorialModal detalle={historial} onClose={() => setHistorial(null)} />}

      {deseosDe && <DeseosModal cliente={deseosDe} onClose={() => setDeseosDe(null)} onCambio={load} />}
    </div>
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
                          {fechaCorta(s.paidDate ?? s.date)}
                        </td>
                        <td className="px-3 py-2">
                          {item.quantity > 1 && `${item.quantity} × `}
                          {item.product.player || item.product.name}
                          {item.product.set && <span className="text-ink-muted"> · {item.product.set}</span>}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          US$ {montoCorto(Number(item.unitPriceUsd) * item.quantity)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <p className="text-sm text-right">
              Total comprado: <b>US$ {montoCorto(totalUsd)}</b>
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}

/**
 * Cartas del inventario que buscan los clientes: a quién ofrecerle qué, con el
 * mensaje de WhatsApp ya armado.
 */
function ParaOfrecer({ matches }: { matches: WishMatch[] }) {
  if (matches.length === 0) return null;
  return (
    <div className="mt-4 bg-gold-soft/30 border border-gold-soft rounded-lg p-4">
      <h2 className="text-sm font-semibold mb-1">Para ofrecer</h2>
      <p className="text-xs text-ink-muted mb-3">
        Cartas sin vender que coinciden con lo que te pidieron. Incluye las que todavía están en camino.
      </p>
      <ul className="space-y-3">
        {matches.map((m) => {
          const telefono = telefonoWhatsapp(m.customer.contact);
          return (
            <li key={m.wish.id} className="flex flex-col sm:flex-row sm:items-start gap-2 justify-between">
              <div className="text-sm min-w-0">
                <p>
                  <b>{m.customer.name}</b>{" "}
                  <span className="text-ink-muted">
                    busca {m.wish.player}
                    {m.wish.set && ` (${m.wish.set})`}
                    {m.wish.notes && ` · ${m.wish.notes}`}
                  </span>
                </p>
                <ul className="mt-1 text-ink-muted">
                  {m.products.map((p) => (
                    <li key={p.id} className="truncate">
                      ▪️ {describirCarta(p)}
                    </li>
                  ))}
                </ul>
              </div>
              {telefono ? (
                <a
                  href={linkWhatsapp(telefono, armarOferta(m.customer.name, m.products))}
                  className="shrink-0 text-xs border border-positive/40 text-positive rounded-md px-2.5 py-1 hover:bg-positive-soft text-center"
                >
                  Ofrecer por WhatsApp
                </a>
              ) : (
                <span className="shrink-0 text-xs text-ink-muted">Sin WhatsApp cargado</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Lo que anda buscando un cliente: se anota acá y se avisa cuando entra. */
function DeseosModal({
  cliente,
  onClose,
  onCambio,
}: {
  cliente: Customer;
  onClose: () => void;
  onCambio: () => void;
}) {
  const [deseos, setDeseos] = useState<CustomerWish[] | null>(null);
  const [player, setPlayer] = useState("");
  const [set, setSet] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  function cargar() {
    api
      .get<CustomerWish[]>(`/wishes?customerId=${cliente.id}`)
      .then(setDeseos)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudo cargar la lista."));
  }
  useEffect(cargar, [cliente.id]);

  async function agregar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!player.trim()) return setError("Cargá el jugador que busca.");
    try {
      await api.post("/wishes", { customerId: cliente.id, player, set, notes });
      setPlayer("");
      setSet("");
      setNotes("");
      cargar();
      onCambio();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo anotar.");
    }
  }

  async function quitar(d: CustomerWish) {
    setError(null);
    try {
      await api.del(`/wishes/${d.id}`);
      cargar();
      onCambio();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo quitar.");
    }
  }

  return (
    <Modal title={`${cliente.name} busca...`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-xs text-ink-muted">
          Cuando cargues en Compras una carta que coincida, te avisa. Sin colección, sirve cualquier carta del
          jugador.
        </p>

        {deseos === null ? (
          <p className="text-sm text-ink-muted">Cargando...</p>
        ) : deseos.length === 0 ? (
          <p className="text-sm text-ink-muted">Todavía no anotaste nada.</p>
        ) : (
          <ul className="border border-border rounded-md divide-y divide-border">
            {deseos.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span>
                  {d.player}
                  {d.set && <span className="text-ink-muted"> · {d.set}</span>}
                  {d.notes && <span className="text-ink-muted"> · {d.notes}</span>}
                </span>
                <button onClick={() => quitar(d)} className="text-ink-muted hover:text-negative px-1" title="Ya no la busca">
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={agregar} className="space-y-2">
          <input
            value={player}
            onChange={(e) => setPlayer(e.target.value)}
            placeholder="Jugador (ej: Mbappé)"
            className="w-full border border-border rounded-md px-3 py-2 text-sm bg-surface"
          />
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={set}
              onChange={(e) => setSet(e.target.value)}
              placeholder="Colección (opcional)"
              className="flex-1 border border-border rounded-md px-3 py-2 text-sm bg-surface"
            />
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Nota (ej: solo numeradas)"
              className="flex-1 border border-border rounded-md px-3 py-2 text-sm bg-surface"
            />
          </div>
          {error && <p className="text-sm text-negative">{error}</p>}
          <div className="flex justify-end">
            <button className="bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft">
              Anotar
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
