import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { traerTasa } from "../api/tasas";
import { TASA_MAXIMA, TASA_MINIMA, unitsPerUsdDesdePesos, type CambioYuan, type Yuanes as DatosYuanes } from "../api/yuan";
import { Modal } from "../components/Modal";
import { StatCard } from "../components/StatCard";
import { TopBar } from "../components/TopBar";
import { fechaCorta, leerNumero, montoCorto, tasaCorta } from "../format";
import { useAviso } from "../useAviso";

/**
 * Yuanes: los cambios que hago con mis contactos y el saldo que me queda.
 * El saldo y la tasa promedio los calcula el servidor desde los cambios y lo
 * gastado en compras y gastos en CNY; esa tasa promedio es la que se propone
 * en Compras, Gastos y Envíos al elegir yuanes.
 */

const inputCls = "border border-border rounded-md px-3 py-2 text-sm bg-surface w-full";
const hoy = () => new Date().toISOString().slice(0, 10);
const tasa = tasaCorta;
/** Con separador de miles, para leer rápido los montos grandes: 220.000. */
const miles = montoCorto;

type Modo = "tasa" | "pesos";

interface FormCambio {
  modo: Modo;
  date: string;
  contact: string;
  yuan: string;
  unitsPerUsd: string;
  pesos: string;
  blue: string;
  isInitial: boolean;
}

const formVacio = (): FormCambio => ({
  modo: "tasa",
  date: hoy(),
  contact: "",
  yuan: "",
  unitsPerUsd: "",
  pesos: "",
  blue: "",
  isInitial: false,
});

const formDe = (c: CambioYuan): FormCambio => ({
  modo: c.pesos != null ? "pesos" : "tasa",
  date: c.date.slice(0, 10),
  contact: c.contact,
  yuan: String(c.yuan),
  unitsPerUsd: String(c.unitsPerUsd),
  pesos: c.pesos != null ? String(c.pesos) : "",
  blue: c.blue != null ? String(c.blue) : "",
  isInitial: c.isInitial,
});

/**
 * Los números del formulario, leídos a la argentina: "220.000" pesos son
 * 220000 (un campo numérico del navegador lo leía como 220 y la tasa salía
 * disparatada). La tasa se lee sin puntos de miles: "6.7" es 6,7.
 */
function numerosDelForm(f: FormCambio) {
  return {
    yuan: leerNumero(f.yuan),
    pesos: leerNumero(f.pesos),
    blue: leerNumero(f.blue),
    unitsPerUsd: leerNumero(f.unitsPerUsd, false),
  };
}

/** La tasa que sale del formulario (la escrita o la calculada desde los pesos). */
function tasaDelForm(f: FormCambio): number | null {
  const n = numerosDelForm(f);
  if (f.modo === "pesos") return unitsPerUsdDesdePesos(n.yuan, n.pesos, n.blue);
  return n.unitsPerUsd > 0 ? n.unitsPerUsd : null;
}

const tasaCreible = (u: number) => u >= TASA_MINIMA && u <= TASA_MAXIMA;

function cuerpo(f: FormCambio) {
  const n = numerosDelForm(f);
  const base = { date: f.date, contact: f.contact.trim(), yuan: n.yuan, isInitial: f.isInitial };
  return f.modo === "pesos" ? { ...base, pesos: n.pesos, blue: n.blue } : { ...base, unitsPerUsd: n.unitsPerUsd };
}

/** Formulario de un cambio, para cargar uno nuevo o corregir uno del historial. */
function CamposCambio({
  form,
  setForm,
  contactos,
  inicial,
}: {
  form: FormCambio;
  setForm: (f: (prev: FormCambio) => FormCambio) => void;
  contactos: string[];
  /** El saldo inicial vigente (para avisar si la fecha queda antes), o null. */
  inicial: { id: string; date: string } | null;
}) {
  const patch = (p: Partial<FormCambio>) => setForm((f) => ({ ...f, ...p }));
  const units = tasaDelForm(form);
  const { yuan, pesos, blue } = numerosDelForm(form);
  const usd = units && yuan > 0 ? yuan / units : null;
  // Un cambio con fecha anterior al saldo inicial no suma: ya está dentro de él.
  const antesDelInicial = inicial != null && !form.isInitial && form.date < inicial.date.slice(0, 10);

  // Pagando en pesos, el blue se propone con el de hoy (editable: el cambio
  // puede ser de otro día).
  // El blue venta de hoy, de dolarhoy.com (GET /exchange-rate?from=ARS, el
  // mismo que usan Ventas e Inventario). Si dolarhoy no responde, la API
  // manda la última tasa cargada a mano y deDolarhoy viene en false.
  const [blueHoy, setBlueHoy] = useState<{ valor: number; deDolarhoy: boolean } | null>(null);
  function traerBlue() {
    traerTasa("ARS")
      .then(({ unidadesPorDolar: u, deDolarhoy }) => {
        if (!u) return;
        setBlueHoy({ valor: u, deDolarhoy });
        // Solo se completa si está vacío: al editar un cambio viejo se respeta su blue.
        setForm((f) => (f.blue ? f : { ...f, blue: String(u) }));
      })
      .catch(() => undefined);
  }
  useEffect(() => {
    if (form.modo === "pesos") traerBlue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function elegirModo(modo: Modo) {
    patch({ modo });
    if (modo === "pesos" && !blueHoy) traerBlue();
  }

  const tab = (modo: Modo, texto: string) => (
    <button
      type="button"
      onClick={() => elegirModo(modo)}
      className={`px-3 py-1.5 text-sm rounded-md ${form.modo === modo ? "bg-ink text-white" : "text-ink-muted hover:bg-paper"}`}
    >
      {texto}
    </button>
  );


  return (
    <div className="space-y-4">
      <div className="inline-flex gap-1 border border-border rounded-lg p-1 bg-surface">
        {tab("tasa", "Me dio la tasa")}
        {tab("pesos", "Pagué en pesos")}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="text-sm">
          <span className="text-ink-muted">Fecha</span>
          <input type="date" value={form.date} onChange={(e) => patch({ date: e.target.value })} className={`mt-1 ${inputCls}`} />
        </label>
        <label className="text-sm sm:col-span-2">
          <span className="text-ink-muted">Contacto</span>
          <input
            value={form.contact}
            onChange={(e) => patch({ contact: e.target.value })}
            list="contactos-yuan"
            placeholder="A quién le compré los yuanes"
            className={`mt-1 ${inputCls}`}
          />
          <datalist id="contactos-yuan">
            {contactos.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-stretch">
        <label className="text-sm">
          <span className="text-ink-muted">Yuanes que entraron</span>
          <input
            type="text"
            inputMode="decimal"
            value={form.yuan}
            onChange={(e) => patch({ yuan: e.target.value })}
            placeholder="¥"
            className={`mt-1 ${inputCls}`}
          />
        </label>
        {form.modo === "tasa" ? (
          <label className="text-sm">
            <span className="text-ink-muted">Tasa: ¥ por 1 USD</span>
            <input
              type="text"
              inputMode="decimal"
              value={form.unitsPerUsd}
              onChange={(e) => patch({ unitsPerUsd: e.target.value })}
              placeholder="ej: 6.7"
              className={`mt-1 ${inputCls}`}
            />
          </label>
        ) : (
          <>
            <label className="text-sm">
              <span className="text-ink-muted">Pesos que pagué</span>
              <input
                type="text"
                inputMode="decimal"
                value={form.pesos}
                onChange={(e) => patch({ pesos: e.target.value })}
                placeholder="$"
                className={`mt-1 ${inputCls}`}
              />
            </label>
            <label className="text-sm">
              <span className="text-ink-muted">Dólar blue de ese día</span>
              <input
                type="text"
                inputMode="decimal"
                value={form.blue}
                onChange={(e) => patch({ blue: e.target.value })}
                placeholder="ej: 1500"
                className={`mt-1 ${inputCls}`}
              />
              {blueHoy && (
                <span className="block mt-1 text-[11px] text-ink-muted leading-tight">
                  {blue === blueHoy.valor ? (
                    blueHoy.deDolarhoy ? (
                      "Blue venta de hoy (dolarhoy.com)"
                    ) : (
                      "dolarhoy no respondió: última tasa cargada"
                    )
                  ) : (
                    <>
                      Editado · hoy {blueHoy.deDolarhoy ? "en dolarhoy" : ""}: $ {miles(blueHoy.valor)}{" "}
                      <button
                        type="button"
                        onClick={() => patch({ blue: String(blueHoy.valor) })}
                        className="text-gold-dark hover:underline"
                      >
                        usar
                      </button>
                    </>
                  )}
                </span>
              )}
            </label>
          </>
        )}

        {/* El resultado: la tasa en ¥ por 1 USD (en pesos, calculada) y lo que costó en dólares. */}
        <div
          className={`rounded-md border border-gold-soft bg-gold-soft/30 px-3 py-2 text-sm ${
            form.modo === "tasa" ? "col-span-2" : "col-span-2 md:col-span-1"
          }`}
        >
          <p className="text-ink-muted">{form.modo === "pesos" ? "Tasa que sale" : "Me costó"}</p>
          {form.modo === "pesos" ? (
            units ? (
              <>
                <p className={`text-lg font-semibold leading-tight ${tasaCreible(units) ? "" : "text-negative"}`}>
                  {tasa(units)} <span className="text-sm font-normal">¥ por 1 USD</span>
                </p>
                <p className="text-xs text-ink-muted">
                  ({miles(yuan)} ¥ ÷ $ {miles(pesos)}) × {miles(blue)} · US$ {miles(usd ?? 0)}
                </p>
              </>
            ) : (
              <p className="text-xs text-ink-muted mt-1">(yuanes ÷ pesos) × blue: completá los tres.</p>
            )
          ) : usd != null ? (
            <p className="text-lg font-semibold leading-tight">US$ {miles(usd)}</p>
          ) : (
            <p className="text-xs text-ink-muted mt-1">Completá yuanes y tasa.</p>
          )}
          {units && !tasaCreible(units) && (
            <p className="text-xs text-negative mt-1">
              No parece real: tiene que estar entre {TASA_MINIMA} y {TASA_MAXIMA} ¥ por USD. Revisá{" "}
              {form.modo === "pesos" ? "pesos y blue" : "la tasa"}.
            </p>
          )}
        </div>
      </div>

      <label
        className="inline-flex items-center gap-2 text-sm text-ink-muted"
        title="Lo que tenía al empezar. Lo cargado antes no descuenta del saldo."
      >
        <input type="checkbox" checked={form.isInitial} onChange={(e) => patch({ isInitial: e.target.checked })} />
        Es el saldo inicial (lo de antes no descuenta)
      </label>
      {antesDelInicial && (
        <p className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-3 py-2">
          ⚠️ La fecha es anterior al saldo inicial ({fechaCorta(inicial!.date)}): este cambio queda en el historial pero
          no suma al saldo ni al promedio, porque el saldo inicial ya lo incluye. Si son yuanes nuevos, poné la fecha
          de hoy; si querés que el saldo arranque antes, marcá este como saldo inicial.
        </p>
      )}
    </div>
  );
}

export function Yuanes() {
  const [datos, setDatos] = useState<DatosYuanes | null>(null);
  const [form, setForm] = useState<FormCambio>(formVacio);
  const [editando, setEditando] = useState<{ id: string; form: FormCambio } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, avisar] = useAviso();

  function load() {
    api
      .get<DatosYuanes>("/yuan")
      .then((d) => {
        setDatos(d);
        // El primer cambio que se carga es el saldo inicial.
        if (d.cambios.length === 0) setForm((f) => ({ ...f, isInitial: true }));
      })
      .catch((err) => setError(err.message));
  }
  useEffect(load, []);

  const contactos = useMemo(() => [...new Set((datos?.cambios ?? []).map((c) => c.contact))].sort(), [datos]);

  function validar(f: FormCambio): string | null {
    if (!f.contact.trim()) return "Cargá a quién le compraste los yuanes.";
    const n = numerosDelForm(f);
    if (!(n.yuan > 0)) return "Cargá cuántos yuanes entraron.";
    if (f.modo === "pesos" && !(n.pesos > 0)) return "Cargá cuántos pesos pagaste.";
    if (f.modo === "pesos" && !(n.blue > 0)) return "Cargá el dólar blue de ese día.";
    const u = tasaDelForm(f);
    if (!u) return "Cargá la tasa: cuántos yuanes es 1 USD (ej: 6.7).";
    if (!tasaCreible(u))
      return `La tasa da ${tasa(u)} ¥ por 1 USD, que no parece real: revisá ${f.modo === "pesos" ? "pesos y blue" : "la tasa"}.`;
    return null;
  }

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const problema = validar(form);
    if (problema) return setError(problema);
    try {
      await api.post("/yuan", cuerpo(form));
      // Se conservan fecha, contacto y forma de pago para cargar varios seguidos.
      setForm((f) => ({ ...f, yuan: "", unitsPerUsd: "", pesos: "", isInitial: false }));
      avisar(`Cambio cargado: ¥ ${miles(leerNumero(form.yuan))}`);
      load();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function guardarEdicion(e: React.FormEvent) {
    e.preventDefault();
    if (!editando) return;
    setError(null);
    const problema = validar(editando.form);
    if (problema) return setError(problema);
    try {
      await api.put(`/yuan/${editando.id}`, cuerpo(editando.form));
      setEditando(null);
      avisar("Cambio corregido");
      load();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function borrar(c: CambioYuan) {
    setError(null);
    if (!confirm(`¿Borrar el cambio de ¥ ${montoCorto(c.yuan)} con ${c.contact} del ${fechaCorta(c.date)}?`)) return;
    try {
      await api.del(`/yuan/${c.id}`);
      avisar("Cambio borrado");
      load();
    } catch (err: any) {
      setError(err.message);
    }
  }

  const saldo = datos?.saldo;
  const negativo = saldo != null && saldo.yuan < 0;

  return (
    <div>
      <TopBar title="Yuanes" subtitle="Cambios con mis contactos y lo que me queda" />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <StatCard
          label="Saldo"
          value={saldo ? `¥ ${miles(saldo.yuan)}` : "…"}
          tone={negativo ? "negative" : "default"}
          hint={negativo ? "Falta cargar un cambio" : undefined}
        />
        <StatCard
          label="Tasa promedio (¥ por 1 USD)"
          value={saldo?.unitsPerUsd ? `${tasa(saldo.unitsPerUsd)} ¥` : "—"}
          hint="Se propone al elegir CNY en Compras, Gastos y Envíos"
        />
        <StatCard label="Costo de lo que queda" value={saldo ? `US$ ${miles(saldo.costoUsd)}` : "…"} />
      </div>

      {saldo && saldo.faltantes.length > 0 && (
        <div className="mb-6 text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-3 py-2">
          ⚠️ Hubo {saldo.faltantes.length === 1 ? "un gasto" : `${saldo.faltantes.length} gastos`} sin yuanes suficientes:{" "}
          {saldo.faltantes
            .map((f) => `${f.tipo} del ${fechaCorta(f.date)} (faltaron ¥ ${montoCorto(f.faltan)})`)
            .join(", ")}
          . Cargá el cambio con su fecha para que el saldo cierre.
        </div>
      )}

      <form onSubmit={crear} className="bg-surface border border-border rounded-lg p-4 mb-6 space-y-3">
        <h2 className="font-medium">Cargar un cambio</h2>
        <CamposCambio form={form} setForm={setForm} contactos={contactos} inicial={datos?.saldo.inicial ?? null} />
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button className="bg-ink text-white rounded-md px-5 py-2 text-sm font-medium hover:bg-ink-soft">Cargar cambio</button>
          {flash && <span className="text-positive text-sm">✓ {flash}</span>}
          {error && !editando && <span className="text-negative text-sm">{error}</span>}
        </div>
      </form>

      {datos && datos.contactos.length > 0 && (
        <div className="mb-6">
          <h2 className="font-medium mb-2">Por contacto</h2>
          <div className="bg-surface border border-border rounded-lg overflow-x-auto">
            <table className="tabla-tarjetas w-full text-sm">
              <thead className="text-ink-muted text-left border-b border-border">
                <tr>
                  <th className="px-3 py-2 font-normal">Contacto</th>
                  <th className="px-3 py-2 font-normal text-right">Cambios</th>
                  <th className="px-3 py-2 font-normal text-right">Yuanes</th>
                  <th className="px-3 py-2 font-normal text-right">Pagado</th>
                  <th className="px-3 py-2 font-normal text-right" title="Más yuanes por dólar = mejor">
                    ¥ por USD (promedio)
                  </th>
                </tr>
              </thead>
              <tbody>
                {datos.contactos.map((c, i) => (
                  <tr key={c.contacto} className="border-b border-border last:border-0">
                    <td className="tt-titulo px-3 py-2">
                      {c.contacto}
                      {i === 0 && datos.contactos.length > 1 && (
                        <span className="ml-2 text-[11px] text-positive">mejor tasa</span>
                      )}
                    </td>
                    <td data-label="Cambios" className="px-3 py-2 text-right">{c.cambios}</td>
                    <td data-label="Yuanes" className="px-3 py-2 text-right">¥ {miles(c.yuan)}</td>
                    <td data-label="Pagado" className="px-3 py-2 text-right">US$ {miles(c.costoUsd)}</td>
                    <td data-label="¥ por USD (promedio)" className="px-3 py-2 text-right font-medium">{tasa(c.unitsPerUsd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <h2 className="font-medium mb-2">Historial</h2>
      {datos && datos.cambios.length === 0 ? (
        <p className="text-sm text-ink-muted">Todavía no cargaste ningún cambio. El primero es tu saldo inicial.</p>
      ) : (
        <div className="bg-surface border border-border rounded-lg overflow-x-auto">
          <table className="tabla-tarjetas w-full text-sm">
            <thead className="text-ink-muted text-left border-b border-border">
              <tr>
                <th className="px-3 py-2 font-normal">Fecha</th>
                <th className="px-3 py-2 font-normal">Contacto</th>
                <th className="px-3 py-2 font-normal text-right">Yuanes</th>
                <th className="px-3 py-2 font-normal text-right">¥ por USD</th>
                <th className="px-3 py-2 font-normal">Pago en pesos</th>
                <th className="px-3 py-2 font-normal text-right">US$</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {(datos?.cambios ?? []).map((c) => (
                <tr
                  key={c.id}
                  className={`border-b border-border last:border-0 ${c.cuenta ? "" : "text-ink-muted"}`}
                  title={c.cuenta ? undefined : "Anterior al saldo inicial: no suma al saldo ni al promedio"}
                >
                  <td className="tt-titulo px-3 py-2 whitespace-nowrap">
                    {fechaCorta(c.date)}
                    {c.isInitial && <span className="ml-2 text-[11px] text-gold-dark">saldo inicial</span>}
                    {!c.cuenta && <span className="ml-2 text-[11px] text-amber-700">no suma (antes del inicial)</span>}
                  </td>
                  <td data-label="Contacto" className="px-3 py-2">{c.contact}</td>
                  <td data-label="Yuanes" className="px-3 py-2 text-right">¥ {miles(c.yuan)}</td>
                  <td data-label="¥ por USD" className="px-3 py-2 text-right">{tasa(c.unitsPerUsd)}</td>
                  <td data-label="Pago en pesos" className={`px-3 py-2 text-ink-muted ${c.pesos != null ? "" : "tt-vacia"}`}>
                    {c.pesos != null ? `$ ${miles(c.pesos)} · blue ${miles(c.blue ?? 0)}` : "—"}
                  </td>
                  <td data-label="US$" className="px-3 py-2 text-right">{miles(c.usd)}</td>
                  <td className="tt-acciones px-3 py-2 text-right whitespace-nowrap">
                    <button
                      onClick={() => setEditando({ id: c.id, form: formDe(c) })}
                      title="Editar cambio"
                      className="text-ink-muted hover:text-ink mr-3"
                    >
                      ✎
                    </button>
                    <button onClick={() => borrar(c)} title="Borrar cambio" className="text-ink-muted hover:text-red-600">
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editando && (
        <Modal title="Editar cambio" onClose={() => setEditando(null)} wide>
          <form onSubmit={guardarEdicion} className="space-y-4">
            <CamposCambio
              form={editando.form}
              setForm={(fn) => setEditando((e) => (e ? { ...e, form: fn(e.form) } : e))}
              contactos={contactos}
              inicial={datos?.saldo.inicial ?? null}
            />
            {error && <p className="text-negative text-sm">{error}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditando(null)}
                className="border border-border rounded-md px-4 py-2 text-sm hover:bg-paper"
              >
                Cancelar
              </button>
              <button className="bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft">Guardar</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
