import { useState } from "react";
import { api } from "../../../api/client";
import { Modal } from "../../../components/Modal";

export function ImportChecklistModal({
  defaultSet,
  defaultSport,
  onClose,
  onDone,
}: {
  defaultSet: string;
  defaultSport: string;
  onClose: () => void;
  onDone: (setName: string, sport: string) => void;
}) {
  const [set, setSet] = useState(defaultSet);
  const [sport, setSport] = useState(defaultSport);
  const [year, setYear] = useState("");
  const [brand, setBrand] = useState("");
  const [insertsText, setInsertsText] = useState("");
  const [parallelsText, setParallelsText] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const cls = "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";
  const parseLines = (t: string) =>
    t
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  async function submit() {
    if (!set.trim()) return setErr("Poné el nombre de la colección.");
    setSaving(true);
    setErr(null);
    try {
      const res = await api.post<{ inserts: number; parallels: number }>("/checklists/import", {
        set: set.trim(),
        sport: sport.trim() || undefined,
        year: year.trim() || undefined,
        brand: brand.trim() || undefined,
        inserts: parseLines(insertsText),
        parallels: parseLines(parallelsText),
      });
      onDone(set.trim(), sport.trim());
      void res;
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Importar checklist" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          Pegá los inserts y paralelas de una colección (uno por línea, o separados por coma). Se agregan al
          checklist de esa colección para que aparezcan como sugerencias al cargar cartas.
        </p>
        <input className={cls} placeholder="Colección (ej: 2023 Panini Prizm)" value={set} onChange={(e) => setSet(e.target.value)} />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input className={cls} placeholder="Deporte" value={sport} onChange={(e) => setSport(e.target.value)} />
          <input className={cls} placeholder="Año" value={year} onChange={(e) => setYear(e.target.value)} />
          <input className={cls} placeholder="Marca" value={brand} onChange={(e) => setBrand(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label className="text-xs text-ink-muted">Inserts</label>
            <textarea className={`${cls} h-32 resize-none`} placeholder={"Base\nDowntown\nColor Blast"} value={insertsText} onChange={(e) => setInsertsText(e.target.value)} />
          </div>
          <div>
            <label className="text-xs text-ink-muted">Paralelas</label>
            <textarea className={`${cls} h-32 resize-none`} placeholder={"Silver\nGold /10\nBlack 1/1"} value={parallelsText} onChange={(e) => setParallelsText(e.target.value)} />
          </div>
        </div>
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cancelar
          </button>
          <button
            onClick={submit}
            disabled={saving}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving ? "Importando..." : "Importar"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
