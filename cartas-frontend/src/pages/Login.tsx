import { useState } from "react";
import { iniciarSesion } from "../api/client";
import { Icono } from "../components/Iconos";

/** Pantalla de entrada: una sola clave (APP_PASSWORD del backend). */
export function Login({ onEntrar }: { onEntrar: () => void }) {
  const [clave, setClave] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [entrando, setEntrando] = useState(false);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setEntrando(true);
    setError(null);
    try {
      await iniciarSesion(clave);
      onEntrar();
    } catch (err) {
      setError((err as Error).message);
      setEntrando(false);
    }
  }

  return (
    <div className="min-h-screen grid place-items-center bg-ink px-4">
      <form onSubmit={entrar} className="w-full max-w-sm bg-surface border border-border rounded-lg p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="grid place-items-center w-9 h-9 rounded-md bg-gold text-white">
            <Icono nombre="inventario" />
          </span>
          <div>
            <p className="text-[15px] font-semibold tracking-tight leading-tight">Card Hobby ERP</p>
            <p className="text-xs text-ink-muted leading-tight">Ingresá la clave para entrar</p>
          </div>
        </div>
        <input
          type="password"
          autoFocus
          autoComplete="current-password"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
          placeholder="Clave"
          aria-label="Clave"
          className="border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40"
        />
        {error && <p className="text-sm text-negative">{error}</p>}
        <button
          type="submit"
          disabled={entrando || clave === ""}
          className="w-full bg-ink text-white rounded-md px-5 py-2 text-sm font-medium hover:bg-ink-soft disabled:opacity-50"
        >
          {entrando ? "Entrando…" : "Entrar"}
        </button>
      </form>
    </div>
  );
}
