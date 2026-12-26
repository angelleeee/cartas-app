import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { traerTasa } from "../api/tasas";
import type { Currency } from "../api/types";
import { TopBar } from "../components/TopBar";
import { StatCard } from "../components/StatCard";
import { Modal } from "../components/Modal";
import { useAvisoYuanes } from "../components/AvisoYuanes";
import { CURRENCY_SYMBOL, fechaCorta, montoConAdicionales, montoCorto } from "../format";

// Cada envío marítimo (barco) es como un pedido o una tanda: se le suman las
// compras que viajan en él y se le anotan sus gastos (flete, embalaje,
// aduana...). Los gastos se reparten entre todas sus cartas, así el costo
// real de cada carta y su ganancia ya incluyen su parte del barco.

type EstadoEnvio = "PENDIENTE" | "EN_TRANSITO" | "RECIBIDO";

interface Resumen {
  compras: number;
  cartas: number;
  cartasVendidas: number;
  comprasUsd: number;
  gastosUsd: number;
  invertidoUsd: number;
  gastoPorCartaUsd: number;
  vendidoUsd: number;
  gananciaVendidasUsd: number;
  resultadoUsd: number;
}

interface EnvioRow {
  id: string;
  name: string;
  status: EstadoEnvio;
  departureDate: string | null;
  arrivalDate: string | null;
  trackingNumber: string | null;
  notes: string | null;
  resumen: Resumen;
}

interface CartaDelEnvio {
  itemId: string;
  productId: string;
  name: string;
  player: string | null;
  set: string | null;
  insertName: string | null;
  parallel: string | null;
  quantity: number;
  compraUsd: number;
  barcoUsd: number;
  costoRealUsd: number;
  vendidas: number;
  reservada: boolean;
  vendidoUsd: number;
  gananciaUsd: number | null;
}

interface CompraDelEnvio {
  id: string;
  date: string;
  seller: { id: string; name: string };
  isLot: boolean;
  lotName: string | null;
  cartas: number;
  cargadas: number;
  costoUsd: number;
  items: CartaDelEnvio[];
}

interface GastoDelEnvio {
  id: string;
  category: string;
  description: string | null;
  amount: number;
  currency: Currency;
  amountUsd: number;
  date: string;
  extras: { id: string; description: string | null; amount: number; currency: Currency | null }[];
}

interface EnvioDetalle extends Omit<EnvioRow, "resumen"> {
  resumen: Resumen;
  compras: CompraDelEnvio[];
  gastos: GastoDelEnvio[];
}

const ESTADOS: { value: EstadoEnvio; label: string; cls: string }[] = [
  { value: "PENDIENTE", label: "Armando", cls: "bg-amber-100 text-amber-800" },
  { value: "EN_TRANSITO", label: "En camino", cls: "bg-sky-100 text-sky-800" },
  { value: "RECIBIDO", label: "Recibido", cls: "bg-emerald-100 text-emerald-800" },
];
const estado = (s: EstadoEnvio) => ESTADOS.find((e) => e.value === s) ?? ESTADOS[0];

// Lo que se paga para mover el barco. Es la misma lista que acepta el servidor.
const TIPOS_GASTO = [
  { value: "ENVIO_MARITIMO", label: "Envío marítimo (flete)" },
  { value: "ENVIO_CHINA_ARGENTINA", label: "Envío de China a Argentina" },
  { value: "ENVIO_DEPOSITO_COURIER", label: "Envío de depósito a courier" },
  { value: "EMBALAJE", label: "Embalaje / empaquetado" },
  { value: "ADUANA", label: "Aduana / impuestos" },
  { value: "OTROS", label: "Otro" },
];
const tipoLabel = (c: string) => TIPOS_GASTO.find((t) => t.value === c)?.label ?? c.replace(/_/g, " ");

const usd = (n: number) => `US$ ${montoCorto(n)}`;

/** Cómo va el barco: lo que falta para recuperar lo invertido o, si ya se superó, la ganancia. */
const recupero = (r: { resultadoUsd: number }) =>
  r.resultadoUsd < 0
    ? { label: "Falta recuperar", valor: usd(-r.resultadoUsd) }
    : { label: "Ganancia", valor: usd(r.resultadoUsd) };
const hoy = () => new Date().toISOString().slice(0, 10);
const inputCls =
  "border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40";

export function EnviosMaritimos() {
  const [envios, setEnvios] = useState<EnvioRow[]>([]);
  const [params, setParams] = useSearchParams();
  const seleccionado = params.get("id");
  const [nuevo, setNuevo] = useState("");
  const [error, setError] = useState<string | null>(null);

  function load() {
    api
      .get<EnvioRow[]>("/shipments")
      .then(setEnvios)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar los envíos."));
  }
  useEffect(load, []);

  const elegir = (id: string | null) => setParams(id ? { id } : {});

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!nuevo.trim()) return setError("Poné un nombre para el envío (ej: Barco octubre).");
    try {
      const creado = await api.post<{ id: string }>("/shipments", { name: nuevo.trim() });
      setNuevo("");
      load();
      elegir(creado.id);
    } catch (err: any) {
      setError(err.message);
    }
  }

  return (
    <div>
      <TopBar
        title="Envíos marítimos"
        subtitle="Cada barco junta sus compras y sus gastos; los gastos se reparten entre sus cartas."
      />

      <form onSubmit={crear} className="flex flex-wrap gap-2 mb-4">
        <input
          placeholder="Nombre del envío nuevo (ej: Barco octubre)"
          value={nuevo}
          onChange={(e) => setNuevo(e.target.value)}
          className={`${inputCls} flex-1 min-w-[220px] max-w-md`}
        />
        <button className="bg-ink text-white rounded-md px-5 py-2 text-sm font-medium hover:bg-ink-soft">
          + Nuevo envío
        </button>
        {error && <span className="text-negative text-sm self-center">{error}</span>}
      </form>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 mb-6">
        {envios.length === 0 && (
          <p className="text-sm text-ink-muted">Todavía no hay envíos marítimos. Creá el primero arriba.</p>
        )}
        {envios.map((e) => {
          const r = e.resumen;
          const activo = e.id === seleccionado;
          return (
            <button
              key={e.id}
              onClick={() => elegir(activo ? null : e.id)}
              className={`text-left bg-surface border rounded-lg px-4 py-3 transition-colors ${
                activo ? "border-gold ring-2 ring-gold/30" : "border-border hover:border-ink-muted"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">🚢 {e.name}</p>
                <span className={`text-[11px] rounded-full px-2 py-0.5 whitespace-nowrap ${estado(e.status).cls}`}>
                  {estado(e.status).label}
                </span>
              </div>
              <p className="text-xs text-ink-muted mt-1">
                {r.compras} compra(s) · {r.cartas} carta(s) · {r.cartasVendidas} vendida(s)
              </p>
              <div className="flex justify-between text-sm mt-2">
                <span className="text-ink-muted">Invertido</span>
                <span>{usd(r.invertidoUsd)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-ink-muted">{recupero(r).label}</span>
                <span className={r.resultadoUsd > 0 ? "text-positive" : ""}>{recupero(r).valor}</span>
              </div>
            </button>
          );
        })}
      </div>

      {seleccionado && (
        <DetalleEnvio
          key={seleccionado}
          id={seleccionado}
          onChanged={load}
          onDeleted={() => {
            elegir(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function DetalleEnvio({ id, onChanged, onDeleted }: { id: string; onChanged: () => void; onDeleted: () => void }) {
  const [envio, setEnvio] = useState<EnvioDetalle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [agregar, setAgregar] = useState(false);
  const [editar, setEditar] = useState(false);

  function load() {
    api
      .get<EnvioDetalle>(`/shipments/${id}`)
      .then(setEnvio)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudo cargar el envío."));
  }
  useEffect(load, [id]);

  // Cualquier cambio mueve los números del barco: se recarga el detalle y la lista.
  const refrescar = (msg?: string) => {
    load();
    onChanged();
    if (msg) {
      setFlash(msg);
      setTimeout(() => setFlash(null), 2500);
    }
  };
  const fallar = (err: any) => setError(err.message);

  async function cambiarEstado(status: EstadoEnvio) {
    setError(null);
    try {
      await api.put(`/shipments/${id}`, { status });
      refrescar(`Estado: ${estado(status).label}`);
    } catch (err) {
      fallar(err);
    }
  }

  async function eliminar() {
    if (!envio) return;
    setError(null);
    if (!confirm(`¿Eliminar «${envio.name}»? Sus compras quedan sin envío (no se borran).`)) return;
    try {
      await api.del(`/shipments/${id}`);
      onDeleted();
    } catch (err) {
      fallar(err);
    }
  }

  async function sacarCompra(c: CompraDelEnvio) {
    setError(null);
    const nombre = c.isLot ? `el lote «${c.lotName || "sin nombre"}»` : `la compra a ${c.seller.name} del ${fechaCorta(c.date)}`;
    if (!confirm(`¿Sacar ${nombre} de este envío? Sus cartas dejan de llevar parte de los gastos del barco.`)) return;
    try {
      await api.del(`/shipments/${id}/purchases/${c.id}`);
      refrescar("Compra sacada del envío");
    } catch (err) {
      fallar(err);
    }
  }

  if (!envio) return error ? <p className="text-negative text-sm">{error}</p> : null;
  const r = envio.resumen;

  return (
    <section className="space-y-6">
      <div className="bg-surface border border-border rounded-lg p-4 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[200px]">
          <h2 className="text-lg font-semibold">🚢 {envio.name}</h2>
          <p className="text-xs text-ink-muted">
            {envio.departureDate ? `Salió ${fechaCorta(envio.departureDate)}` : "Sin fecha de salida"}
            {envio.arrivalDate && ` · Llegó ${fechaCorta(envio.arrivalDate)}`}
            {envio.trackingNumber && ` · Seguimiento ${envio.trackingNumber}`}
          </p>
          {envio.notes && <p className="text-xs text-ink-muted mt-0.5">{envio.notes}</p>}
        </div>
        <select
          value={envio.status}
          onChange={(e) => cambiarEstado(e.target.value as EstadoEnvio)}
          className={inputCls}
          title="Estado del envío"
        >
          {ESTADOS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <button
          onClick={() => setEditar(true)}
          className="text-sm border border-border rounded-md px-3 py-2 text-ink-muted hover:text-ink"
        >
          ✎ Editar
        </button>
        <button onClick={eliminar} className="text-sm text-ink-muted hover:text-negative px-2" title="Eliminar envío">
          ✕
        </button>
      </div>

      {(flash || error) && (
        <p className={`text-sm ${error ? "text-negative" : "text-positive"}`}>{error ?? `✓ ${flash}`}</p>
      )}

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <StatCard label="Cartas" value={String(r.cartas)} hint={`${r.cartasVendidas} vendida(s) · ${r.compras} compra(s)`} />
        <StatCard label="Compras" value={usd(r.comprasUsd)} hint="Lo que se pagó por las cartas" />
        <StatCard label="Gastos del barco" value={usd(r.gastosUsd)} hint={`${usd(r.gastoPorCartaUsd)} por carta`} />
        <StatCard label="Invertido" value={usd(r.invertidoUsd)} hint="Compras + gastos" />
        <StatCard label="Vendido" value={usd(r.vendidoUsd)} hint="Ventas cobradas de sus cartas" />
        <StatCard
          label="Ganancia de lo vendido"
          value={usd(r.gananciaVendidasUsd)}
          tone={r.gananciaVendidasUsd >= 0 ? "positive" : "negative"}
          hint="Venta − costo real (con su parte del barco)"
        />
        <StatCard
          label={recupero(r).label}
          value={recupero(r).valor}
          tone={r.resultadoUsd > 0 ? "positive" : "default"}
          hint={r.resultadoUsd >= 0 ? "Ya se recuperó lo invertido" : "Invertido − vendido"}
        />
      </div>

      <GastosDelEnvio envio={envio} onChanged={refrescar} onError={fallar} />

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="font-medium">Compras del envío</h3>
          <button
            onClick={() => setAgregar(true)}
            className="bg-ink text-white rounded-md px-4 py-1.5 text-sm font-medium hover:bg-ink-soft"
          >
            + Agregar compras
          </button>
        </div>
        <div className="bg-surface border border-border rounded-lg overflow-x-auto">
          <table className="tabla-tarjetas w-full text-sm">
            <thead className="bg-paper border-b border-border text-left text-ink-muted">
              <tr>
                <th className="px-3 py-2.5 font-medium">Carta</th>
                <th className="px-3 py-2.5 font-medium text-right">Compra</th>
                <th className="px-3 py-2.5 font-medium text-right" title="Parte de los gastos de este barco">
                  Barco
                </th>
                <th className="px-3 py-2.5 font-medium text-right" title="Compra + todos sus envíos">
                  Costo real
                </th>
                <th className="px-3 py-2.5 font-medium text-right">Venta</th>
                <th className="px-3 py-2.5 font-medium text-right">Ganancia</th>
              </tr>
            </thead>
            <tbody>
              {envio.compras.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-ink-muted">
                    Este envío todavía no tiene compras. Sumalas con «Agregar compras» o elegí el envío al cargar
                    una compra.
                  </td>
                </tr>
              )}
              {envio.compras.map((c) => (
                <CompraFilas key={c.id} compra={c} onSacar={() => sacarCompra(c)} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {agregar && (
        <AgregarComprasModal
          envioId={id}
          onClose={() => setAgregar(false)}
          onDone={(n) => {
            setAgregar(false);
            refrescar(`${n} compra(s) agregada(s) al envío`);
          }}
        />
      )}
      {editar && (
        <EditarEnvioModal
          envio={envio}
          onClose={() => setEditar(false)}
          onDone={() => {
            setEditar(false);
            refrescar("Envío actualizado");
          }}
        />
      )}
    </section>
  );
}

function CompraFilas({ compra: c, onSacar }: { compra: CompraDelEnvio; onSacar: () => void }) {
  const faltan = c.isLot ? c.cartas - c.cargadas : 0;
  return (
    <>
      <tr className="bg-paper/60 border-b border-border">
        <td colSpan={6} className="px-3 py-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium">
              {c.isLot ? `Lote «${c.lotName || "sin nombre"}»` : "Compra"} · {c.seller.name}
            </span>
            <span className="text-xs text-ink-muted">
              {fechaCorta(c.date)} · {c.cartas} carta(s) · {usd(c.costoUsd)}
              {faltan > 0 && ` · ${faltan} todavía sin cargar`}
            </span>
            <button onClick={onSacar} className="ml-auto text-xs text-ink-muted hover:text-negative">
              Sacar del envío
            </button>
          </div>
        </td>
      </tr>
      {c.isLot ? (
        <FilaResumenLote items={c.items} />
      ) : (
        c.items.map((i) => (
        <tr key={i.itemId} className="border-b border-border last:border-0">
          <td className="tt-titulo px-3 py-2 pl-6">
            <div>
              {i.player || i.name}
              {i.quantity > 1 && <span className="text-ink-muted"> ×{i.quantity}</span>}
            </div>
            <div className="text-xs text-ink-muted">
              {[i.set, i.insertName, i.parallel].filter(Boolean).join(" · ")}
            </div>
          </td>
          <td data-label="Compra" className="px-3 py-2 text-right whitespace-nowrap">{usd(i.compraUsd)}</td>
          <td data-label="Barco" className="px-3 py-2 text-right whitespace-nowrap text-ink-muted">{usd(i.barcoUsd)}</td>
          <td data-label="Costo real" className="px-3 py-2 text-right whitespace-nowrap font-medium">{usd(i.costoRealUsd)}</td>
          <td data-label="Venta" className="px-3 py-2 text-right whitespace-nowrap">
            {i.vendidas > 0 ? usd(i.vendidoUsd) : i.reservada ? <span className="text-xs text-ink-muted">Reservada</span> : "—"}
          </td>
          <td
            data-label="Ganancia"
            className={`px-3 py-2 text-right whitespace-nowrap ${
              i.gananciaUsd == null ? "text-ink-muted" : i.gananciaUsd >= 0 ? "text-positive" : "text-negative"
            }`}
          >
            {i.gananciaUsd == null ? "—" : usd(i.gananciaUsd)}
          </td>
        </tr>
        ))
      )}
    </>
  );
}

/**
 * Un lote en el barco va en una sola fila con la suma de sus cartas: listar
 * las 300 cartas de un set entero no aporta nada acá (están en Compras).
 */
function FilaResumenLote({ items }: { items: CartaDelEnvio[] }) {
  const sumar = (f: (i: CartaDelEnvio) => number) => items.reduce((a, i) => a + f(i), 0);
  const cartas = sumar((i) => i.quantity);
  const vendidas = sumar((i) => i.vendidas);
  const reservadas = items.filter((i) => i.reservada).length;
  const conGanancia = items.filter((i) => i.gananciaUsd != null);
  const ganancia = conGanancia.reduce((a, i) => a + (i.gananciaUsd ?? 0), 0);
  return (
    <tr className="border-b border-border last:border-0">
      <td className="tt-titulo px-3 py-2 pl-6">
        <div>{cartas} carta(s) cargadas</div>
        <div className="text-xs text-ink-muted">
          {[vendidas > 0 && `${vendidas} vendida(s)`, reservadas > 0 && `${reservadas} reservada(s)`]
            .filter(Boolean)
            .join(" · ") || "Ninguna vendida todavía"}
        </div>
      </td>
      <td data-label="Compra" className="px-3 py-2 text-right whitespace-nowrap">{usd(sumar((i) => i.compraUsd))}</td>
      <td data-label="Barco" className="px-3 py-2 text-right whitespace-nowrap text-ink-muted">{usd(sumar((i) => i.barcoUsd))}</td>
      <td data-label="Costo real" className="px-3 py-2 text-right whitespace-nowrap font-medium">{usd(sumar((i) => i.costoRealUsd))}</td>
      <td data-label="Venta" className="px-3 py-2 text-right whitespace-nowrap">{vendidas > 0 ? usd(sumar((i) => i.vendidoUsd)) : "—"}</td>
      <td
        data-label="Ganancia"
        className={`px-3 py-2 text-right whitespace-nowrap ${
          conGanancia.length === 0 ? "text-ink-muted" : ganancia >= 0 ? "text-positive" : "text-negative"
        }`}
      >
        {conGanancia.length === 0 ? "—" : usd(ganancia)}
      </td>
    </tr>
  );
}

const GASTO_VACIO = {
  category: "ENVIO_MARITIMO",
  description: "",
  amount: "",
  currency: "CNY" as Currency,
  unitsPerUsd: "",
  date: hoy(),
};

function GastosDelEnvio({
  envio,
  onChanged,
  onError,
}: {
  envio: EnvioDetalle;
  onChanged: (msg?: string) => void;
  onError: (err: any) => void;
}) {
  const [form, setForm] = useState(GASTO_VACIO);
  const yuanes = useAvisoYuanes();
  // Envíos marítimos cargados en Gastos antes de que existieran los envíos:
  // se pueden traer a este barco.
  const [sueltos, setSueltos] = useState<GastoDelEnvio[]>([]);
  const patch = (p: Partial<typeof GASTO_VACIO>) => setForm((f) => ({ ...f, ...p }));

  // Al cambiar de moneda se trae su tasa vigente (ARS: blue venta de dolarhoy).
  function cambiarMoneda(currency: Currency) {
    patch({ currency });
    if (currency === "USD") return;
    traerTasa(currency)
      .then(({ unidadesPorDolar: u }) => u && setForm((f) => (f.currency === currency ? { ...f, unitsPerUsd: String(u) } : f)))
      .catch(() => undefined);
  }

  function loadSueltos() {
    api
      .get<(GastoDelEnvio & { shipment: unknown; isPersonal: boolean })[]>("/expenses")
      .then((xs) =>
        setSueltos(xs.filter((x) => !x.shipment && !x.isPersonal && TIPOS_GASTO.some((t) => t.value === x.category)))
      )
      .catch(() => undefined);
  }
  useEffect(() => {
    loadSueltos();
    traerTasa("CNY")
      .then(({ unidadesPorDolar: u }) => setForm((f) => (f.unitsPerUsd ? f : { ...f, unitsPerUsd: String(u ?? "") })))
      .catch(() => undefined);
  }, []);

  const usdPreview = useMemo(() => {
    const monto = Number(form.amount);
    if (!monto) return null;
    if (form.currency === "USD") return monto;
    const units = Number(form.unitsPerUsd);
    return units > 0 ? monto / units : null;
  }, [form.amount, form.currency, form.unitsPerUsd]);

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!(Number(form.amount) > 0)) return onError(new Error("Cargá el monto del gasto."));
    const units = Number(form.unitsPerUsd);
    if (form.currency !== "USD" && !(units > 0)) return onError(new Error("Cargá la tasa de cambio (ej: 6.7)."));
    try {
      await api.post("/expenses", {
        category: form.category,
        description: form.description.trim() || null,
        amount: Number(form.amount),
        currency: form.currency,
        exchangeRate: form.currency === "USD" ? 1 : 1 / units,
        date: form.date || hoy(),
        isPersonal: false,
        shipmentId: envio.id,
      });
      setForm((f) => ({ ...GASTO_VACIO, currency: f.currency, unitsPerUsd: f.unitsPerUsd }));
      onChanged("Gasto anotado y repartido entre las cartas");
      if (form.currency === "CNY") yuanes.revisar();
    } catch (err) {
      onError(err);
    }
  }

  async function borrar(g: GastoDelEnvio) {
    if (!confirm(`¿Eliminar el gasto «${g.description || tipoLabel(g.category)}»? Se les quita a las cartas del barco.`))
      return;
    try {
      await api.del(`/expenses/${g.id}`);
      onChanged("Gasto eliminado");
    } catch (err) {
      onError(err);
    }
  }

  async function mover(expenseId: string, shipmentId: string | null, msg: string) {
    try {
      await api.put(`/expenses/${expenseId}/shipment`, { shipmentId });
      loadSueltos();
      onChanged(msg);
    } catch (err) {
      onError(err);
    }
  }

  const total = envio.gastos.reduce((a, g) => a + Number(g.amountUsd), 0);

  return (
    <div>
      <h3 className="font-medium mb-2">Gastos del envío</h3>
      <form onSubmit={guardar} className="bg-surface border border-border rounded-lg p-4 mb-3 space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-center">
          <select
            value={form.category}
            onChange={(e) => patch({ category: e.target.value })}
            className={`${inputCls} col-span-2`}
          >
            {TIPOS_GASTO.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
          <input
            placeholder="Descripción (opcional)"
            value={form.description}
            onChange={(e) => patch({ description: e.target.value })}
            className={`${inputCls} col-span-2 md:col-span-3`}
          />
          <input type="date" value={form.date} onChange={(e) => patch({ date: e.target.value })} className={inputCls} />
        </div>
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-center">
          <input
            type="number"
            step="0.01"
            placeholder={`Monto (${CURRENCY_SYMBOL[form.currency]})`}
            value={form.amount}
            onChange={(e) => patch({ amount: e.target.value })}
            className={inputCls}
          />
          <select
            value={form.currency}
            onChange={(e) => cambiarMoneda(e.target.value as Currency)}
            className={inputCls}
          >
            <option value="CNY">CNY (¥)</option>
            <option value="USD">USD</option>
            <option value="ARS">ARS</option>
          </select>
          <div className="col-span-2 md:col-span-1 flex items-center gap-1">
            <span className="text-xs text-ink-muted whitespace-nowrap">1 USD =</span>
            <input
              type="number"
              step="0.0001"
              value={form.unitsPerUsd}
              onChange={(e) => patch({ unitsPerUsd: e.target.value })}
              className={`${inputCls} w-full`}
              disabled={form.currency === "USD"}
              title={`Cuántos ${form.currency} equivalen a 1 USD`}
            />
            <span className="text-xs text-ink-muted">{form.currency}</span>
          </div>
          <span className="text-sm text-ink-muted">{usdPreview != null && `≈ ${usd(usdPreview)}`}</span>
          <button className="col-span-2 bg-ink text-white rounded-md px-5 py-2 text-sm font-medium hover:bg-ink-soft">
            Anotar gasto
          </button>
        </div>
        {yuanes.aviso}
      </form>

      <div className="bg-surface border border-border rounded-lg overflow-x-auto">
        <table className="tabla-tarjetas w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-3 py-2.5 font-medium">Fecha</th>
              <th className="px-3 py-2.5 font-medium">Tipo</th>
              <th className="px-3 py-2.5 font-medium">Descripción</th>
              <th className="px-3 py-2.5 font-medium text-right">Monto</th>
              <th className="px-3 py-2.5 font-medium text-right"></th>
            </tr>
          </thead>
          <tbody>
            {envio.gastos.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-ink-muted">
                  Sin gastos todavía: anotá el flete, el embalaje, la aduana…
                </td>
              </tr>
            )}
            {envio.gastos.map((g) => {
              return (
                <tr key={g.id} className="border-b border-border last:border-0">
                  <td data-label="Fecha" className="px-3 py-2 whitespace-nowrap">{fechaCorta(g.date)}</td>
                  <td className="tt-titulo px-3 py-2">{tipoLabel(g.category)}</td>
                  <td data-label="Descripción" className="px-3 py-2 text-ink-muted">
                    {g.description ?? "—"}
                    {g.extras.map((x) => (
                      <div key={x.id} className="text-xs">
                        + {x.description ?? "adicional"}: {CURRENCY_SYMBOL[x.currency ?? g.currency]} {montoCorto(Number(x.amount))}
                      </div>
                    ))}
                  </td>
                  <td data-label="Monto" className="px-3 py-2 text-right whitespace-nowrap">
                    {montoConAdicionales(Number(g.amount), g.currency, g.extras)}
                    {(g.currency !== "USD" || g.extras.some((x) => (x.currency ?? g.currency) !== "USD")) && (
                      <div className="text-xs text-ink-muted">≈ {usd(Number(g.amountUsd))}</div>
                    )}
                  </td>
                  <td className="tt-acciones px-3 py-2 text-right whitespace-nowrap">
                    <button
                      onClick={() => mover(g.id, null, "Gasto sacado del envío (queda en Gastos)")}
                      className="text-xs text-ink-muted hover:text-ink px-1"
                      title="Sacar del envío: el gasto queda en Gastos, sin repartir"
                    >
                      Sacar
                    </button>
                    <button onClick={() => borrar(g)} className="text-ink-muted hover:text-negative px-1" title="Eliminar">
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {envio.gastos.length > 0 && (
            <tfoot>
              <tr className="border-t border-border">
                <td colSpan={3} className="tt-vacia px-3 py-2 text-right text-ink-muted">
                  Total
                </td>
                <td data-label="Total" className="px-3 py-2 text-right font-medium">{usd(total)}</td>
                <td className="tt-vacia" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {sueltos.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mt-2 text-sm">
          <span className="text-ink-muted">Traer un gasto ya cargado en Gastos:</span>
          <select
            value=""
            onChange={(e) => e.target.value && mover(e.target.value, envio.id, "Gasto agregado al envío")}
            className={`${inputCls} py-1.5`}
          >
            <option value="">Elegir…</option>
            {sueltos.map((g) => (
              <option key={g.id} value={g.id}>
                {fechaCorta(g.date)} · {tipoLabel(g.category)}
                {g.description ? ` · ${g.description}` : ""} · {usd(Number(g.amountUsd))}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

interface Candidata {
  id: string;
  date: string;
  seller: string;
  isLot: boolean;
  lotName: string | null;
  cartas: number;
  costoUsd: number;
  nombres: string[];
}

function AgregarComprasModal({
  envioId,
  onClose,
  onDone,
}: {
  envioId: string;
  onClose: () => void;
  onDone: (n: number) => void;
}) {
  // Vacío = últimos 90 días.
  const [month, setMonth] = useState("");
  // Las candidatas se guardan con la consulta de la que salieron: al cambiar
  // de mes, hasta que lleguen las nuevas no hay ninguna ("Cargando…").
  const consulta = `/shipments/${envioId}/candidates${month ? `?month=${month}` : ""}`;
  const [cargadas, setCargadas] = useState<{ consulta: string; lista: Candidata[] } | null>(null);
  const candidatas = cargadas?.consulta === consulta ? cargadas.lista : null;
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get<Candidata[]>(consulta)
      .then((lista) => setCargadas({ consulta, lista }))
      .catch((err) => setError(err.message));
  }, [consulta]);

  const toggle = (id: string) =>
    setElegidas((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  async function guardar() {
    if (elegidas.size === 0) return setError("Elegí al menos una compra.");
    setSaving(true);
    try {
      await api.post(`/shipments/${envioId}/purchases`, { purchaseIds: [...elegidas] });
      onDone(elegidas.size);
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  }

  const cartas = (candidatas ?? []).filter((c) => elegidas.has(c.id)).reduce((a, c) => a + c.cartas, 0);

  return (
    <Modal title="Agregar compras al envío" onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-2 mb-3 text-sm">
        <span className="text-ink-muted">Compras sin envío marítimo de</span>
        <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className={`${inputCls} py-1.5`} />
        {month && (
          <button onClick={() => setMonth("")} className="text-xs text-gold-dark hover:underline">
            Ver últimos 90 días
          </button>
        )}
        {candidatas && candidatas.length > 0 && (
          <button
            onClick={() =>
              setElegidas(elegidas.size === candidatas.length ? new Set() : new Set(candidatas.map((c) => c.id)))
            }
            className="ml-auto text-xs text-gold-dark hover:underline"
          >
            {elegidas.size === candidatas.length ? "Ninguna" : "Elegir todas"}
          </button>
        )}
      </div>

      <div className="border border-border rounded-md divide-y divide-border max-h-[50vh] overflow-y-auto">
        {candidatas == null && <p className="px-3 py-4 text-sm text-ink-muted">Cargando…</p>}
        {candidatas?.length === 0 && (
          <p className="px-3 py-4 text-sm text-ink-muted">No hay compras sin envío marítimo en ese período.</p>
        )}
        {candidatas?.map((c) => (
          <label key={c.id} className="flex items-start gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-paper">
            <input type="checkbox" checked={elegidas.has(c.id)} onChange={() => toggle(c.id)} className="mt-1" />
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap justify-between gap-x-3">
                <span className="font-medium">
                  {fechaCorta(c.date)} · {c.seller}
                  {c.isLot && ` · Lote «${c.lotName || "sin nombre"}»`}
                </span>
                <span className="text-ink-muted whitespace-nowrap">
                  {c.cartas} carta(s) · {usd(c.costoUsd)}
                </span>
              </div>
              {c.nombres.length > 0 && (
                <p className="text-xs text-ink-muted truncate">{c.nombres.join(", ")}</p>
              )}
            </div>
          </label>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 mt-4">
        <button
          onClick={guardar}
          disabled={saving || elegidas.size === 0}
          className="bg-ink text-white rounded-md px-5 py-2 text-sm font-medium hover:bg-ink-soft disabled:opacity-50"
        >
          Agregar {elegidas.size > 0 ? `${elegidas.size} compra(s) · ${cartas} carta(s)` : ""}
        </button>
        {error && <span className="text-negative text-sm">{error}</span>}
      </div>
    </Modal>
  );
}

function EditarEnvioModal({
  envio,
  onClose,
  onDone,
}: {
  envio: EnvioDetalle;
  onClose: () => void;
  onDone: () => void;
}) {
  const [form, setForm] = useState({
    name: envio.name,
    departureDate: envio.departureDate?.slice(0, 10) ?? "",
    arrivalDate: envio.arrivalDate?.slice(0, 10) ?? "",
    trackingNumber: envio.trackingNumber ?? "",
    notes: envio.notes ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const patch = (p: Partial<typeof form>) => setForm((f) => ({ ...f, ...p }));

  async function guardar() {
    try {
      await api.put(`/shipments/${envio.id}`, form);
      onDone();
    } catch (err: any) {
      setError(err.message);
    }
  }

  const campo = "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";
  return (
    <Modal title="Editar envío" onClose={onClose}>
      <div className="space-y-3 text-sm">
        <label className="block">
          <span className="text-ink-muted">Nombre</span>
          <input value={form.name} onChange={(e) => patch({ name: e.target.value })} className={campo} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-ink-muted">Salida</span>
            <input
              type="date"
              value={form.departureDate}
              onChange={(e) => patch({ departureDate: e.target.value })}
              className={campo}
            />
          </label>
          <label className="block">
            <span className="text-ink-muted">Llegada</span>
            <input
              type="date"
              value={form.arrivalDate}
              onChange={(e) => patch({ arrivalDate: e.target.value })}
              className={campo}
            />
          </label>
        </div>
        <label className="block">
          <span className="text-ink-muted">Seguimiento</span>
          <input
            value={form.trackingNumber}
            onChange={(e) => patch({ trackingNumber: e.target.value })}
            className={campo}
          />
        </label>
        <label className="block">
          <span className="text-ink-muted">Notas</span>
          <textarea value={form.notes} onChange={(e) => patch({ notes: e.target.value })} className={campo} rows={2} />
        </label>
        <div className="flex items-center gap-3">
          <button onClick={guardar} className="bg-ink text-white rounded-md px-5 py-2 font-medium hover:bg-ink-soft">
            Guardar
          </button>
          {error && <span className="text-negative">{error}</span>}
        </div>
      </div>
    </Modal>
  );
}
