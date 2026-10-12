import { useEffect, useState } from "react";
import { api } from "../api/client";
import { Modal } from "./Modal";

interface EstadoSheets {
  configurado: boolean;
}

/**
 * Exporta las cartas compradas en un mes a una planilla de Google Sheets
 * propia ("Inventario cartas YYYY-MM"). Volver a exportar el mismo mes
 * reemplaza el contenido de esa planilla.
 */
export function ExportSheetsModal({ onClose }: { onClose: () => void }) {
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [estado, setEstado] = useState<EstadoSheets | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hecho, setHecho] = useState<{ nombre: string; cartas: number; url: string } | null>(null);
  const cls = "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";

  useEffect(() => {
    api
      .get<EstadoSheets>("/export/sheets")
      .then(setEstado)
      .catch((e) => setErr(e.message));
  }, []);

  async function exportar() {
    setSaving(true);
    setErr(null);
    setHecho(null);
    try {
      setHecho(await api.post("/export/inventario", { month }));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Exportar a Google Sheets" onClose={onClose}>
      {estado && !estado.configurado ? (
        <div className="space-y-2 text-sm">
          <p>
            Falta conectar la API con Google Sheets: completá <code>GOOGLE_SCRIPT_URL</code> en el <code>.env</code> de{" "}
            <code>cartas-backend</code> con la URL de la aplicación web del Apps Script (termina en <code>/exec</code>).
          </p>
          <p className="text-ink-muted">Después reiniciá la API. El paso a paso está en el README.</p>
          <div className="flex justify-end pt-1">
            <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">Cerrar</button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-ink-muted">
            Se exportan las cartas <b>compradas en el mes</b>, con sus datos (colección, insert, paralela…), estado, costo
            real y venta, a una planilla nueva en la carpeta <b>Cartas - Exportaciones</b> de tu Drive. Si ese mes ya
            se exportó, se actualiza la misma planilla.
          </p>
          <input className={cls} type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          {err && <p className="text-negative text-sm">{err}</p>}
          {hecho && (
            <p className="text-positive text-sm">
              ✓ {hecho.cartas === 0 ? `No hay cartas compradas en ese mes: "${hecho.nombre}" quedó solo con el encabezado.` : `Se exportaron ${hecho.cartas} cartas a "${hecho.nombre}".`}{" "}
              <a href={hecho.url} target="_blank" rel="noreferrer" className="underline">
                Abrir planilla
              </a>
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">Cerrar</button>
            <button
              onClick={exportar}
              disabled={saving || !month || !estado}
              className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
            >
              {saving ? "Exportando..." : "Exportar"}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
