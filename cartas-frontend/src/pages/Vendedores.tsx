import { useEffect, useState } from "react";
import { montoCorto } from "../format";
import { api } from "../api/client";
import type { Seller } from "../api/types";
import { TopBar } from "../components/TopBar";
import { Modal } from "../components/Modal";
import { NombreVendedor } from "../components/NombreVendedor";
import { extraerCardhobbyId, linkCardhobby } from "../cardhobby";

const ID_INVALIDO = "El ID de CardHobby tiene que ser un número (ej: 464532) o el link del perfil con sellerId=...";

/**
 * Campo «ID en CardHobby»: se puede escribir el número o pegar el link entero
 * del perfil. Debajo muestra qué número se va a guardar y el link resultante.
 */
function CampoCardhobby({
  value,
  onChange,
  autoFocus,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
  className: string;
}) {
  const id = extraerCardhobbyId(value);
  return (
    <div>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="ID en CardHobby (o pegá el link del perfil)"
        autoFocus={autoFocus}
        className={className}
      />
      {value.trim() && (
        <p className={`mt-1 text-xs ${id ? "text-ink-muted" : "text-negative"}`}>
          {id ? (
            <>
              Se guarda el ID <b className="text-ink">{id}</b> ·{" "}
              <a href={linkCardhobby(id)} target="_blank" rel="noreferrer" className="text-gold-dark hover:underline">
                probar link ↗
              </a>
            </>
          ) : (
            ID_INVALIDO
          )}
        </p>
      )}
    </div>
  );
}

export function Vendedores() {
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [name, setName] = useState("");
  const [platform, setPlatform] = useState("Card Hobby");
  const [cardhobby, setCardhobby] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Al editar, el ID de CardHobby se maneja como texto (puede ser un link pegado).
  const [editing, setEditing] = useState<(Seller & { cardhobbyTexto: string }) | null>(null);
  // Se abrió la edición desde «+ link CardHobby»: el foco va a ese campo.
  const [soloLink, setSoloLink] = useState(false);

  function load() {
    api.get<Seller[]>("/sellers").then(setSellers);
  }
  useEffect(load, []);

  function editar(s: Seller, desdeLink = false) {
    setSoloLink(desdeLink);
    setEditing({ ...s, cardhobbyTexto: s.cardhobbyId ?? "" });
  }

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name) return;
    const cardhobbyId = extraerCardhobbyId(cardhobby);
    if (cardhobbyId === null) return setError(ID_INVALIDO);
    try {
      await api.post("/sellers", { name, platform, cardhobbyId: cardhobbyId || null });
      setName("");
      setCardhobby("");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear el vendedor.");
    }
  }

  async function guardarEdicion(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    const cardhobbyId = extraerCardhobbyId(editing.cardhobbyTexto);
    if (cardhobbyId === null) return setError(ID_INVALIDO);
    try {
      await api.put(`/sellers/${editing.id}`, {
        name: editing.name,
        platform: editing.platform,
        cardhobbyId: cardhobbyId || null,
      });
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

      <form onSubmit={crear} className="flex flex-col sm:flex-row sm:flex-wrap sm:items-start gap-3 mb-2">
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
        <div className="w-full sm:w-80">
          <CampoCardhobby
            value={cardhobby}
            onChange={setCardhobby}
            className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-full"
          />
        </div>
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
                onClick={() => editar(s)}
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
            <p className="font-medium pr-12">
              <NombreVendedor seller={s} />
            </p>
            <p className="text-xs text-ink-muted mb-3">
              {s.platform}
              {!s.cardhobbyId && (
                <button
                  onClick={() => editar(s, true)}
                  className="ml-2 text-[11px] text-gold-dark hover:underline"
                  title="Cargar su ID de CardHobby para que el nombre abra su perfil"
                >
                  + link CardHobby
                </button>
              )}
            </p>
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
            <label className="block text-sm">
              <span className="text-ink-muted">ID en CardHobby</span>
              <CampoCardhobby
                value={editing.cardhobbyTexto}
                onChange={(v) => setEditing({ ...editing, cardhobbyTexto: v })}
                autoFocus={soloLink}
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
