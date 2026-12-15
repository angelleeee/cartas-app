import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api/client";
import { etiquetaVendedor, porFrecuencia } from "../vendedores";
import { traerTasa } from "../api/tasas";
import { CURRENCY_SYMBOL, fechaCorta, montoConAdicionales, montoCorto } from "../format";
import { useAviso } from "../useAviso";
import type { Currency, Seller } from "../api/types";
import { TopBar } from "../components/TopBar";
import { Modal } from "../components/Modal";
import { Link, useSearchParams } from "react-router-dom";
import { linkWhatsappSinChat } from "../aviso";
import { Paginacion } from "../components/Paginacion";
import { usePaginacion, type Paginado } from "../usePaginacion";

interface ExpenseRow {
  id: string;
  category: string;
  description: string | null;
  amount: number;
  extras: {
    id: string;
    description: string | null;
    amount: number;
    // Sin moneda: la del gasto.
    currency: Currency | null;
    exchangeRate: number | null;
  }[];
  currency: Currency;
  // USD que equivale 1 unidad de la moneda original (ver currency.service).
  exchangeRate: number;
  amountUsd: number;
  date: string;
  isPersonal: boolean;
  // Código de seguimiento del envío: se completa cuando el vendedor lo manda.
  trackingCode: string | null;
  seller: { id: string; name: string } | null;
  // Envío marítimo al que pertenece el gasto (se carga desde Envíos marítimos).
  shipment: { id: string; name: string } | null;
  distributions: { productId: string; assignedCostUsd: number }[];
  // Lotes sin detalle que cubre el envío (cuentan por su cantidad).
  lots: { purchase: { lotName: string | null; lotQuantity: number | null; _count: { items: number } } }[];
  // Cuándo se dio por terminado el envío desde Llegadas (botón Completado).
  arrivalsCompletedAt: string | null;
}

type PaginaGastos = Paginado<ExpenseRow> & { resumen: { totalNegocioUsd: number } };

// Una fila de "gastos adicionales" del envío: descripción + monto, en su
// moneda (puede no ser la del envío: la aduana se suele pagar en pesos).
interface ExtraDraft {
  uid: number;
  description: string;
  amount: string;
  currency: Currency;
  // Cuántas unidades de su moneda son 1 USD (solo si no es la del envío).
  unitsPerUsd: string;
}

let nextExtraUid = 1;
const newExtra = (currency: Currency): ExtraDraft => ({
  uid: nextExtraUid++,
  description: "",
  amount: "",
  currency,
  unitsPerUsd: "",
});

/** Lo que vale un adicional en dólares; null si falta su cotización. */
function extraUsd(x: ExtraDraft, padre: { currency: Currency; unitsPerUsd: number }): number | null {
  const monto = Number(x.amount) || 0;
  if (x.currency === "USD") return monto;
  const units = x.currency === padre.currency ? padre.unitsPerUsd : Number(x.unitsPerUsd);
  return units > 0 ? monto / units : null;
}

/** Lo que se manda al servidor de cada adicional con monto. */
const extrasParaGuardar = (extras: ExtraDraft[], monedaEnvio: Currency) =>
  extras
    .filter((e) => Number(e.amount) > 0)
    .map((e) => ({
      description: e.description,
      amount: Number(e.amount),
      currency: e.currency,
      ...(e.currency !== "USD" && e.currency !== monedaEnvio ? { exchangeRate: 1 / Number(e.unitsPerUsd) } : {}),
    }));

/**
 * Cambiar la moneda de un adicional: trae la cotización del día (pesos: blue
 * venta) para pasarlo a dólares.
 */
function cambiarMonedaExtra(
  x: ExtraDraft,
  currency: Currency,
  patchExtra: (uid: number, p: Partial<Omit<ExtraDraft, "uid">>) => void
) {
  patchExtra(x.uid, { currency, unitsPerUsd: "" });
  if (currency === "USD") return;
  traerTasa(currency)
    .then(({ unidadesPorDolar: u }) => u && patchExtra(x.uid, { unitsPerUsd: String(u) }))
    .catch(() => undefined);
}

const campoCls =
  "border border-border rounded-md px-3 py-2 text-sm w-full bg-surface focus:outline-none focus:ring-2 focus:ring-gold/40";

/** Un campo con su título arriba. */
function Campo({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block space-y-1 ${className}`}>
      <span className="text-xs text-ink-muted">{label}</span>
      {children}
    </label>
  );
}

/**
 * Monto y moneda en una sola caja: «12000 | ARS». Sin `onMoneda` la moneda
 * queda fija (al editar un gasto) y solo se muestra.
 */
function MontoYMoneda({
  amount,
  onAmount,
  currency,
  onMoneda,
  placeholder,
  ariaMoneda,
}: {
  amount: string;
  onAmount: (v: string) => void;
  currency: Currency;
  onMoneda?: (c: Currency) => void;
  placeholder: string;
  ariaMoneda: string;
}) {
  return (
    <div className="flex rounded-md border border-border bg-surface focus-within:ring-2 focus-within:ring-gold/40">
      <input
        type="number"
        step="0.01"
        min="0"
        placeholder={placeholder}
        value={amount}
        onChange={(e) => onAmount(e.target.value)}
        className="min-w-0 flex-1 rounded-l-md bg-transparent px-3 py-2 text-sm focus:outline-none"
      />
      {onMoneda ? (
        <select
          value={currency}
          onChange={(e) => onMoneda(e.target.value as Currency)}
          aria-label={ariaMoneda}
          className="rounded-r-md border-l border-border bg-paper px-2 text-sm focus:outline-none"
        >
          <option value="ARS">$ ARS</option>
          <option value="USD">US$</option>
          <option value="CNY">¥ CNY</option>
        </select>
      ) : (
        <span className="flex items-center rounded-r-md border-l border-border bg-paper px-3 text-sm text-ink-muted">
          {currency}
        </span>
      )}
    </div>
  );
}

/** «1 USD = [6.5] CNY»: cuántas unidades de la moneda vale un dólar. */
function Cotizacion({
  value,
  onChange,
  currency,
  compacta,
}: {
  value: string;
  onChange: (v: string) => void;
  currency: Currency;
  compacta?: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5 text-xs text-ink-muted">
      <span className="whitespace-nowrap">1 USD =</span>
      <input
        type="number"
        step="0.0001"
        min="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${campoCls} ${compacta ? "!py-1.5" : ""} min-w-0`}
        title={`Cuántos ${currency} equivalen a 1 USD`}
        aria-label={`Cotización: cuántos ${currency} equivalen a 1 USD`}
      />
      <span>{currency}</span>
    </div>
  );
}

// Columnas de la tabla de adicionales (cuando hay lugar; si no, se apilan).
const COLUMNAS_ADICIONAL = "@xl:grid-cols-[minmax(0,1fr)_11rem_9.5rem_5.5rem_1.5rem]";

/**
 * Los gastos adicionales de un envío como una tablita: descripción, monto con
 * su moneda, cotización (solo si no es la del envío ni dólares) y cuánto es en
 * dólares. Se usa al cargar el gasto y al editarlo.
 */
function TablaAdicionales({
  extras,
  setExtras,
  monedaEnvio,
  unitsEnvio,
}: {
  extras: ExtraDraft[];
  setExtras: React.Dispatch<React.SetStateAction<ExtraDraft[]>>;
  monedaEnvio: Currency;
  // Cotización del envío (unidades por dólar), para lo que va en su moneda.
  unitsEnvio: number;
}) {
  const patchExtra = (uid: number, p: Partial<Omit<ExtraDraft, "uid">>) =>
    setExtras((xs) => xs.map((x) => (x.uid === uid ? { ...x, ...p } : x)));
  const agregar = () => setExtras((xs) => [...xs, newExtra(monedaEnvio)]);

  return (
    <div className="@container rounded-lg border border-border bg-paper/60 p-3 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-sm font-medium">Gastos adicionales</span>
        <span className="text-xs text-ink-muted">Aduana, embalaje, courier… cada uno en su moneda. Se suman al envío.</span>
      </div>

      {extras.length > 0 && (
        <div className={`hidden @xl:grid ${COLUMNAS_ADICIONAL} gap-2 px-0.5 text-xs text-ink-muted`}>
          <span>Descripción</span>
          <span>Monto</span>
          <span>Cotización</span>
          <span className="text-right">En dólares</span>
          <span />
        </div>
      )}

      {extras.map((x) => {
        const usd = Number(x.amount) > 0 ? extraUsd(x, { currency: monedaEnvio, unitsPerUsd: unitsEnvio }) : null;
        return (
          <div
            key={x.uid}
            className={`grid grid-cols-[minmax(0,1fr)_auto_1.5rem] ${COLUMNAS_ADICIONAL} items-center gap-2 border-b border-border/60 pb-2 last:border-0 @xl:border-0 @xl:pb-0`}
          >
            <input
              placeholder="Descripción (ej: aduana)"
              value={x.description}
              onChange={(e) => patchExtra(x.uid, { description: e.target.value })}
              className={`${campoCls} col-span-2 @xl:col-span-1`}
            />
            <button
              type="button"
              onClick={() => setExtras((xs) => xs.filter((o) => o.uid !== x.uid))}
              className="order-none @xl:order-last text-ink-muted hover:text-negative text-sm"
              title="Quitar este gasto adicional"
            >
              ✕
            </button>
            <div className="col-span-3 @xl:col-span-1">
              <MontoYMoneda
                amount={x.amount}
                onAmount={(v) => patchExtra(x.uid, { amount: v })}
                currency={x.currency}
                onMoneda={(c) => cambiarMonedaExtra(x, c, patchExtra)}
                placeholder="Monto"
                ariaMoneda="Moneda del gasto adicional"
              />
            </div>
            <div>
              {x.currency !== monedaEnvio && x.currency !== "USD" ? (
                <Cotizacion
                  value={x.unitsPerUsd}
                  onChange={(v) => patchExtra(x.uid, { unitsPerUsd: v })}
                  currency={x.currency}
                  compacta
                />
              ) : (
                <span className="text-xs text-ink-muted">
                  {x.currency === "USD" ? "—" : "La del envío"}
                </span>
              )}
            </div>
            <span className="col-span-2 @xl:col-span-1 text-sm text-right whitespace-nowrap">
              {usd != null ? (
                <span className="text-ink-muted">US$ {montoCorto(usd)}</span>
              ) : Number(x.amount) > 0 ? (
                <span className="text-xs text-negative">Falta cotización</span>
              ) : null}
            </span>
          </div>
        );
      })}

      <button type="button" onClick={agregar} className="text-sm text-gold-dark hover:underline">
        + Agregar gasto adicional
      </button>
    </div>
  );
}

/** El total del gasto: por moneda y, debajo, en dólares. */
function TotalGasto({ porMoneda, usd }: { porMoneda: string; usd: number | null }) {
  return (
    <div className="text-right leading-tight">
      <div className="text-xs text-ink-muted">Total {porMoneda}</div>
      <div className="text-lg font-semibold">{usd != null ? `≈ US$ ${montoCorto(usd)}` : "—"}</div>
    </div>
  );
}

// Los tipos de gasto que se pueden elegir. Es una lista cerrada. El envío
// marítimo no está: se anota dentro de su envío, en Envíos marítimos.
const TIPOS = [
  { value: "CARDHOBBY", label: "Card Hobby (envío de compras)" },
  { value: "ENVIO_CHINA_ARGENTINA", label: "Envío de China a Argentina" },
  { value: "ENVIO_DEPOSITO_COURIER", label: "Envío de depósito a courier" },
  { value: "PAGINA_AMARILLA", label: "Página amarilla" },
] as const;

// Tipos que ya no se eligen acá pero aparecen en la lista (gastos viejos o
// cargados desde un envío marítimo).
const OTROS_TIPOS: Record<string, string> = {
  ENVIO_MARITIMO: "Envío marítimo",
  EMBALAJE: "Embalaje",
  ADUANA: "Aduana",
  OTROS: "Otros",
  USO_PERSONAL: "Uso personal",
};

// Solo los envíos admiten gastos adicionales además del costo del envío.
const CON_GASTOS_ADICIONALES = ["ENVIO_MARITIMO", "ENVIO_CHINA_ARGENTINA", "ENVIO_DEPOSITO_COURIER"];

const tipoLabel = (c: string) =>
  TIPOS.find((t) => t.value === c)?.label ?? OTROS_TIPOS[c] ?? c.replace(/_/g, " ");


const EMPTY = {
  category: "CARDHOBBY" as string,
  // Solo para gastos de Card Hobby: a qué vendedor corresponden.
  sellerId: "",
  description: "",
  trackingCode: "",
  amount: "",
  currency: "CNY" as Currency,
  unitsPerUsd: "",
  isPersonal: false,
};

export function Gastos() {
  // La tabla principal viene de a una página (con el total de gastos del
  // negocio calculado sobre todos); los envíos de China a Argentina van en
  // su tabla aparte y vienen enteros.
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalNegocio, setTotalNegocio] = useState(0);
  const [chinaArgentina, setChinaArgentina] = useState<ExpenseRow[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [extras, setExtras] = useState<ExtraDraft[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [flash, avisar] = useAviso();
  const [recalcular, setRecalcular] = useState<ExpenseRow | null>(null);
  const [llegadas, setLlegadas] = useState<ExpenseRow | null>(null);
  const [editar, setEditar] = useState<ExpenseRow | null>(null);
  // Envío a resaltar al llegar desde Inventario (botón «Ver envío»).
  const [params] = useSearchParams();
  const resaltado = params.get("envio");
  const filaResaltada = useRef<HTMLTableRowElement | null>(null);
  useEffect(() => {
    filaResaltada.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [resaltado, expenses]);

  const pag = usePaginacion("");
  // Al llegar desde «Ver envío» (todavía sin página en la URL) se pide la
  // página donde está ese envío; el servidor la devuelve y queda en la URL,
  // así que después se pagina normal.
  const ultimaCarga = useRef(0);
  function load() {
    const nro = ++ultimaCarga.current;
    const query = new URLSearchParams(pag.query);
    query.set("excludeCategory", "ENVIO_CHINA_ARGENTINA");
    if (resaltado && !params.has("page")) query.set("focus", resaltado);
    api
      .get<PaginaGastos>(`/expenses?${query}`)
      .then((r) => {
        if (nro !== ultimaCarga.current) return;
        setExpenses(r.items);
        setTotal(r.total);
        setTotalNegocio(r.resumen.totalNegocioUsd);
        pag.sincronizar(r);
      })
      .catch((err) => {
        if (nro === ultimaCarga.current) setError(err instanceof Error ? err.message : "No se pudieron cargar los gastos.");
      });
    api
      .get<ExpenseRow[]>("/expenses?category=ENVIO_CHINA_ARGENTINA")
      .then(setChinaArgentina)
      .catch(() => undefined);
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pag.page, pag.pageSize]);
  useEffect(() => {
    api.get<Seller[]>("/sellers").then(setSellers).catch(() => undefined);
    traerTasa("CNY")
      .then(({ unidadesPorDolar: u }) => setForm((f) => ({ ...f, unitsPerUsd: String(u ?? "") })))
      .catch(() => undefined);
  }, []);

  const patch = (p: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...p }));

  // Al cambiar de moneda se trae su tasa vigente (ARS: blue venta de dolarhoy).
  function cambiarMoneda(currency: Currency) {
    patch({ currency });
    if (currency === "USD") return;
    traerTasa(currency)
      .then(({ unidadesPorDolar: u }) => u && setForm((f) => (f.currency === currency ? { ...f, unitsPerUsd: String(u) } : f)))
      .catch(() => undefined);
  }

  const mostrarVendedor = !form.isPersonal && form.category === "CARDHOBBY";
  const mostrarAdicionales = !form.isPersonal && CON_GASTOS_ADICIONALES.includes(form.category);

  const adicionalesCargados = mostrarAdicionales ? extras.filter((e) => Number(e.amount) > 0) : [];

  const usdPreview = (() => {
    const monto = Number(form.amount || 0);
    if (!monto && adicionalesCargados.length === 0) return null;
    const units = form.currency === "USD" ? 1 : Number(form.unitsPerUsd);
    if (!(units > 0)) return null;
    let total = monto / units;
    for (const x of adicionalesCargados) {
      const usd = extraUsd(x, { currency: form.currency, unitsPerUsd: units });
      if (usd == null) return null;
      total += usd;
    }
    return total;
  })();

  async function eliminar(e: ExpenseRow) {
    setError(null);
    if (!confirm("¿Eliminar este gasto? Si estaba repartido entre cartas, ese costo se les quita.")) return;
    try {
      await api.del(`/expenses/${e.id}`);
      load();
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (mostrarVendedor && !form.sellerId) return setError("Elegí el vendedor de Card Hobby.");
    if (!form.amount) return setError("Cargá el monto.");
    const units = Number(form.unitsPerUsd);
    if (form.currency !== "USD" && (!units || units <= 0))
      return setError("Cargá la tasa de cambio (ej: 6.7).");
    if (adicionalesCargados.some((x) => extraUsd(x, { currency: form.currency, unitsPerUsd: units }) == null))
      return setError("Cargá la cotización de los gastos adicionales en otra moneda.");

    const exchangeRate = form.currency === "USD" ? 1 : 1 / units;
    try {
      await api.post("/expenses", {
        category: form.isPersonal ? "USO_PERSONAL" : form.category,
        sellerId: mostrarVendedor ? form.sellerId : undefined,
        description: form.description,
        trackingCode: mostrarSeguimiento ? form.trackingCode : undefined,
        amount: Number(form.amount),
        extras: mostrarAdicionales ? extrasParaGuardar(extras, form.currency) : undefined,
        currency: form.currency,
        exchangeRate,
        date: new Date().toISOString().slice(0, 10),
        isPersonal: form.isPersonal,
      });
      // Se conservan tipo y vendedor para cargar varios gastos seguidos.
      setForm((f) => ({ ...EMPTY, category: f.category, sellerId: f.sellerId, unitsPerUsd: f.unitsPerUsd }));
      setExtras([]);
      load();
    } catch (err: any) {
      setError(err.message);
    }
  }

  // Los envíos de China a Argentina van en su propia tabla: no llevan
  // seguimiento ni reparto entre cartas.
  const generales = expenses;
  const mostrarSeguimiento = form.isPersonal || form.category !== "ENVIO_CHINA_ARGENTINA";

  return (
    <div>
      <TopBar title="Gastos" subtitle={`Gastos del negocio: US$ ${montoCorto(totalNegocio)}`} />
      <p className="text-xs text-ink-muted -mt-4 mb-4">
        Los gastos del envío marítimo (flete, embalaje, aduana...) se anotan dentro de cada envío, en{" "}
        <Link to="/envios" className="text-gold-dark hover:underline">
          Envíos marítimos
        </Link>
        .
      </p>

      <form onSubmit={submit} className="bg-surface border border-border rounded-lg p-4 mb-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <Campo label="Tipo de gasto">
            <select
              value={form.category}
              onChange={(e) => patch({ category: e.target.value })}
              disabled={form.isPersonal}
              className={`${campoCls} disabled:opacity-50`}
            >
              {TIPOS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Campo>
          {mostrarVendedor && (
            <Campo label="Vendedor">
              <select value={form.sellerId} onChange={(e) => patch({ sellerId: e.target.value })} className={campoCls}>
                <option value="">Elegí el vendedor...</option>
                {porFrecuencia(sellers).map((s) => (
                  <option key={s.id} value={s.id}>
                    {etiquetaVendedor(s, sellers)}
                  </option>
                ))}
              </select>
            </Campo>
          )}
          <Campo label="Descripción" className={mostrarVendedor ? "" : "lg:col-span-2"}>
            <input
              placeholder="Descripción"
              value={form.description}
              onChange={(e) => patch({ description: e.target.value })}
              className={campoCls}
            />
          </Campo>
          {mostrarSeguimiento && (
            <Campo label="Código de seguimiento">
              <input
                placeholder="Opcional: se completa después"
                value={form.trackingCode}
                onChange={(e) => patch({ trackingCode: e.target.value })}
                className={`${campoCls} font-mono`}
              />
            </Campo>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <Campo label={mostrarAdicionales ? "Monto del envío" : "Monto"}>
            <MontoYMoneda
              amount={form.amount}
              onAmount={(v) => patch({ amount: v })}
              currency={form.currency}
              onMoneda={cambiarMoneda}
              placeholder={`Monto (${CURRENCY_SYMBOL[form.currency]})`}
              ariaMoneda="Moneda del gasto"
            />
          </Campo>
          {form.currency !== "USD" ? (
            <Campo label="Cotización">
              <Cotizacion
                value={form.unitsPerUsd}
                onChange={(v) => patch({ unitsPerUsd: v })}
                currency={form.currency}
              />
            </Campo>
          ) : (
            <span className="hidden sm:block" />
          )}
          <label className="flex items-center gap-2 text-sm text-ink-muted sm:pb-2">
            <input type="checkbox" checked={form.isPersonal} onChange={(e) => patch({ isPersonal: e.target.checked })} />
            Uso personal (no es del negocio)
          </label>
        </div>

        {mostrarAdicionales && (
          <TablaAdicionales
            extras={extras}
            setExtras={setExtras}
            monedaEnvio={form.currency}
            unitsEnvio={form.currency === "USD" ? 1 : Number(form.unitsPerUsd)}
          />
        )}

        <div className="flex flex-wrap items-end justify-between gap-3 border-t border-border pt-3">
          <div className="flex flex-wrap items-center gap-3">
            <button className="bg-ink text-white rounded-md px-5 py-2 text-sm font-medium hover:bg-ink-soft">
              Registrar gasto
            </button>
            {flash && <span className="text-positive text-sm">✓ {flash}</span>}
            {error && <span className="text-negative text-sm">{error}</span>}
          </div>
          {(Number(form.amount) > 0 || adicionalesCargados.length > 0) && (
            <TotalGasto
              porMoneda={montoConAdicionales(Number(form.amount) || 0, form.currency, adicionalesCargados)}
              usd={usdPreview}
            />
          )}
        </div>
      </form>

      <Paginacion
        page={pag.page}
        pageSize={pag.pageSize}
        total={total}
        onPage={pag.setPage}
        onPageSize={pag.setPageSize}
      />
      <div className="bg-surface border border-border rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Fecha</th>
              <th className="px-4 py-2.5 font-medium">Tipo</th>
              <th className="px-4 py-2.5 font-medium">Descripción</th>
              <th className="px-4 py-2.5 font-medium">Monto</th>
              <th className="px-4 py-2.5 font-medium">Seguimiento</th>
              <th className="px-4 py-2.5 font-medium">Reparto</th>
              <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {generales.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-ink-muted">
                  Todavía no registraste gastos.
                </td>
              </tr>
            )}
            {generales.map((e) => (
              <tr
                key={e.id}
                ref={e.id === resaltado ? filaResaltada : undefined}
                className={`border-b border-border last:border-0 ${e.arrivalsCompletedAt ? "bg-positive-soft" : ""} ${
                  e.id === resaltado ? "outline outline-2 -outline-offset-2 outline-gold" : ""
                }`}
                title={e.arrivalsCompletedAt ? "Envío completado desde Llegadas" : undefined}
              >
                <td className="px-4 py-2.5 whitespace-nowrap">{fechaCorta(e.date)}</td>
                <td className="px-4 py-2.5">
                  {tipoLabel(e.category)}
                  {e.isPersonal && <span className="ml-2 text-xs text-ink-muted">(personal)</span>}
                  {e.seller && <div className="text-xs text-ink-muted">{e.seller.name}</div>}
                  {e.shipment && (
                    <Link to={`/envios?id=${e.shipment.id}`} className="block text-xs text-gold-dark hover:underline">
                      🚢 {e.shipment.name}
                    </Link>
                  )}
                </td>
                <DescripcionYMonto expense={e} />
                <td className="px-4 py-2.5">
                  <Seguimiento expense={e} onSaved={(msg) => { load(); avisar(msg); }} onError={setError} />
                </td>
                <td className="px-4 py-2.5 text-ink-muted">
                  {e.category !== "CARDHOBBY" ? "—" : <Reparto expense={e} />}
                </td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                  <div className="flex items-center justify-end gap-1.5">
                    {e.category === "CARDHOBBY" && (
                      <>
                        <button
                          onClick={() => setLlegadas(e)}
                          className={`text-xs border rounded-md px-2 py-1 ${
                            e.arrivalsCompletedAt
                              ? "border-positive/30 text-positive font-medium"
                              : "border-border text-ink-muted hover:text-ink"
                          }`}
                          title="Marcar qué cartas de este envío llegaron y cuáles no"
                        >
                          {e.arrivalsCompletedAt ? "✓ Llegadas" : "Llegadas"}
                        </button>
                        <button
                          onClick={() => setRecalcular(e)}
                          className="text-xs border border-border rounded-md px-2 py-1 text-ink-muted hover:text-ink"
                          title="Elegir entre qué cartas se reparte este envío"
                        >
                          Recalcular
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => setEditar(e)}
                      className="text-ink-muted hover:text-ink px-1"
                      title="Editar monto, descripción o fecha"
                    >
                      ✎
                    </button>
                    <button
                      onClick={() => eliminar(e)}
                      className="text-ink-muted hover:text-negative px-1"
                      title="Eliminar gasto"
                    >
                      ✕
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Paginacion
        page={pag.page}
        pageSize={pag.pageSize}
        total={total}
        onPage={pag.setPage}
        onPageSize={pag.setPageSize}
        abajo
      />

      {chinaArgentina.length > 0 && (
        <section className="mt-6">
          <h2 className="font-medium mb-2">
            Envíos de China a Argentina
            <span className="text-sm text-ink-muted font-normal">
              {" "}
              · US$ {montoCorto(chinaArgentina.reduce((a, e) => a + Number(e.amountUsd), 0))}
            </span>
          </h2>
          <div className="bg-surface border border-border rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-paper border-b border-border text-left text-ink-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Fecha</th>
                  <th className="px-4 py-2.5 font-medium">Descripción</th>
                  <th className="px-4 py-2.5 font-medium">Monto</th>
                  <th className="px-4 py-2.5 font-medium">Envío marítimo</th>
                  <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {chinaArgentina.map((e) => (
                  <tr key={e.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {fechaCorta(e.date)}
                      {e.isPersonal && <span className="ml-2 text-xs text-ink-muted">(personal)</span>}
                    </td>
                    <DescripcionYMonto expense={e} />
                    <td className="px-4 py-2.5">
                      {e.shipment ? (
                        <Link to={`/envios?id=${e.shipment.id}`} className="text-xs text-gold-dark hover:underline">
                          🚢 {e.shipment.name}
                        </Link>
                      ) : (
                        <span className="text-ink-muted">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button
                        onClick={() => setEditar(e)}
                        className="text-ink-muted hover:text-ink px-1"
                        title="Editar monto, descripción o fecha"
                      >
                        ✎
                      </button>
                      <button
                        onClick={() => eliminar(e)}
                        className="text-ink-muted hover:text-negative px-1"
                        title="Eliminar gasto"
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {editar && (
        <EditarGastoModal
          expense={editar}
          onClose={() => setEditar(null)}
          onDone={(msg) => {
            setEditar(null);
            load();
            avisar(msg);
          }}
        />
      )}

      {llegadas && (
        <LlegadasModal
          expenseId={llegadas.id}
          onClose={() => setLlegadas(null)}
          onDone={(msg) => {
            setLlegadas(null);
            load();
            avisar(msg);
          }}
        />
      )}

      {recalcular && (
        <RecalcularModal
          expenseId={recalcular.id}
          onClose={() => setRecalcular(null)}
          onDone={(msg) => {
            setRecalcular(null);
            load();
            avisar(msg);
          }}
        />
      )}
    </div>
  );
}

/** Celdas de descripción (con los adicionales) y monto de un gasto. */
function DescripcionYMonto({ expense: e }: { expense: ExpenseRow }) {
  return (
    <>
      <td className="px-4 py-2.5 text-ink-muted">
        <div>{e.description ?? "—"}</div>
        {e.extras.length > 0 && (
          <ul className="text-xs mt-0.5">
            {e.extras.map((x) => (
              <li key={x.id}>
                + {x.description ?? "adicional"}: {CURRENCY_SYMBOL[x.currency ?? e.currency]}{" "}
                {montoCorto(Number(x.amount))}
              </li>
            ))}
          </ul>
        )}
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {montoConAdicionales(Number(e.amount), e.currency, e.extras)}
        {(e.currency !== "USD" || e.extras.some((x) => (x.currency ?? e.currency) !== "USD")) && (
          <div className="text-xs text-ink-muted">≈ US$ {montoCorto(Number(e.amountUsd))}</div>
        )}
      </td>
    </>
  );
}


/**
 * Corregir un gasto ya cargado. Se edita lo que suele salir mal al tipear
 * (monto, descripción, fecha y los adicionales del envío); la moneda y la
 * tasa quedan fijas, porque cambiarlas es rehacer el gasto.
 */
function EditarGastoModal({
  expense,
  onClose,
  onDone,
}: {
  expense: ExpenseRow;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [amount, setAmount] = useState(String(Number(expense.amount)));
  const [description, setDescription] = useState(expense.description ?? "");
  const [trackingCode, setTrackingCode] = useState(expense.trackingCode ?? "");
  const [date, setDate] = useState(expense.date.slice(0, 10));
  const [extras, setExtras] = useState<ExtraDraft[]>(() =>
    expense.extras.map((x) => {
      const currency = x.currency ?? expense.currency;
      // La cotización guardada, en el formato del formulario (unidades por dólar).
      const rate = Number(x.exchangeRate);
      const unitsPerUsd = currency !== expense.currency && currency !== "USD" && rate > 0 ? String(Math.round((1 / rate) * 10000) / 10000) : "";
      return { uid: nextExtraUid++, description: x.description ?? "", amount: String(Number(x.amount)), currency, unitsPerUsd };
    })
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const conAdicionales = CON_GASTOS_ADICIONALES.includes(expense.category);
  // Se avisa antes de guardar: cambiar el monto mueve el envío de cada carta.
  const repartido = expense.category === "CARDHOBBY" && expense.distributions.length + (expense.lots?.length ?? 0) > 0;

  const cargados = conAdicionales ? extras.filter((e) => Number(e.amount) > 0) : [];
  const unitsEnvio = expense.currency === "USD" ? 1 : 1 / Number(expense.exchangeRate);
  const usdAdicionales = cargados.map((x) => extraUsd(x, { currency: expense.currency, unitsPerUsd: unitsEnvio }));
  const faltaCotizacion = usdAdicionales.some((u) => u == null);
  const totalUsd = (Number(amount) || 0) / unitsEnvio + usdAdicionales.reduce<number>((a, u) => a + (u ?? 0), 0);

  async function guardar() {
    setErr(null);
    if (!(Number(amount) > 0)) return setErr("El monto tiene que ser mayor a 0.");
    if (faltaCotizacion) return setErr("Cargá la cotización de los gastos adicionales en otra moneda.");
    setSaving(true);
    try {
      await api.put(`/expenses/${expense.id}`, {
        amount: Number(amount),
        description,
        trackingCode,
        date,
        extras: conAdicionales ? extrasParaGuardar(extras, expense.currency) : undefined,
      });
      onDone(repartido ? "Gasto actualizado y envío repartido de nuevo" : "Gasto actualizado");
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  return (
    <Modal title="Editar gasto" onClose={onClose} medium={conAdicionales}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          {tipoLabel(expense.category)}
          {expense.seller && ` · ${expense.seller.name}`}
          {expense.currency !== "USD" && ` · cotización 1 USD = ${montoCorto(unitsEnvio)} ${expense.currency}`}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Campo label={conAdicionales ? "Monto del envío" : "Monto"}>
            <MontoYMoneda
              amount={amount}
              onAmount={setAmount}
              currency={expense.currency}
              placeholder="Monto"
              ariaMoneda="Moneda del gasto"
            />
          </Campo>
          <Campo label="Fecha">
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={campoCls} />
          </Campo>
          <Campo label="Descripción" className={expense.category === "ENVIO_CHINA_ARGENTINA" ? "sm:col-span-2" : ""}>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Opcional"
              className={campoCls}
            />
          </Campo>
          {expense.category !== "ENVIO_CHINA_ARGENTINA" && (
            <Campo label="Código de seguimiento">
              <input
                value={trackingCode}
                onChange={(e) => setTrackingCode(e.target.value)}
                placeholder="Opcional: se completa cuando llega"
                className={`${campoCls} font-mono`}
              />
            </Campo>
          )}
        </div>

        {conAdicionales && (
          <TablaAdicionales extras={extras} setExtras={setExtras} monedaEnvio={expense.currency} unitsEnvio={unitsEnvio} />
        )}

        <TotalGasto
          porMoneda={montoConAdicionales(Number(amount) || 0, expense.currency, cargados)}
          usd={faltaCotizacion ? null : totalUsd}
        />

        {repartido && (
          <p className="text-xs text-gold-dark">
            Este envío está repartido entre {expense.distributions.length} carta(s): al guardar se vuelve a repartir
            con el monto nuevo, sobre las mismas cartas.
          </p>
        )}

        {err && <p className="text-negative text-sm">{err}</p>}

        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cancelar
          </button>
          <button
            onClick={guardar}
            disabled={saving}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Código de seguimiento de un envío, editable en la misma fila: casi siempre
 * llega después de pagar el gasto, así que tiene que ser un clic y escribir.
 * Enter o salir del campo guarda; Escape deja todo como estaba; vacío lo borra.
 */
function Seguimiento({
  expense,
  onSaved,
  onError,
}: {
  expense: ExpenseRow;
  onSaved: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const guardado = expense.trackingCode ?? "";
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(guardado);
  const [saving, setSaving] = useState(false);
  // Escape cierra el campo, y eso dispara el onBlur: sin esto se guardaría
  // igual lo que se estaba por descartar.
  const cancelado = useRef(false);

  function abrir() {
    setValor(guardado);
    cancelado.current = false;
    setEditando(true);
  }

  async function guardar() {
    if (cancelado.current || saving) return;
    const limpio = valor.trim();
    if (limpio === guardado) return setEditando(false);
    setSaving(true);
    try {
      await api.put(`/expenses/${expense.id}/tracking`, { trackingCode: limpio });
      setEditando(false);
      onSaved(limpio ? `Seguimiento guardado: ${limpio}` : "Seguimiento borrado");
    } catch (err: any) {
      onError(err.message);
      setValor(guardado);
      setEditando(false);
    } finally {
      setSaving(false);
    }
  }

  if (!editando) {
    return (
      <button
        type="button"
        onClick={abrir}
        className={`text-xs rounded-md px-2 py-1 border border-transparent hover:border-border hover:bg-paper ${
          guardado ? "font-mono text-ink" : "text-ink-muted"
        }`}
        title={guardado ? "Editar el código de seguimiento" : "Agregar el código de seguimiento"}
      >
        {guardado || "+ código"}
      </button>
    );
  }

  return (
    <input
      autoFocus
      value={valor}
      disabled={saving}
      onChange={(ev) => setValor(ev.target.value)}
      onBlur={guardar}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") {
          ev.preventDefault();
          void guardar();
        } else if (ev.key === "Escape") {
          cancelado.current = true;
          setValor(guardado);
          setEditando(false);
        }
      }}
      placeholder="Código"
      className="border border-border rounded-md px-2 py-1 text-xs font-mono w-36 focus:outline-none focus:ring-2 focus:ring-gold/40"
    />
  );
}

/**
 * Cómo quedó repartido un envío de Card Hobby. Si se borró alguna de las
 * cartas que cubría, lo repartido deja de cubrir el gasto: se avisa en vez de
 * mostrar un promedio que no es real.
 */
// Montos por carta: con muchas cartas quedan en centavos, así que se muestran
// con más decimales para no redondear a 0.01.
// Lo que le toca a cada carta suele ser chico: por debajo de 10 centavos se ven 4 decimales.
const usdPorCarta = (n: number) => (n > 0 && n < 0.1 ? n.toFixed(4) : montoCorto(n));

function Reparto({ expense }: { expense: ExpenseRow }) {
  const lots = expense.lots ?? [];
  if (expense.distributions.length === 0 && lots.length === 0) return <span className="text-gold-dark">sin repartir</span>;

  // Cartas de lotes que todavía no se cargaron: su parte queda reservada.
  const pendientes = lots.reduce(
    (a, l) => a + Math.max((l.purchase.lotQuantity ?? 0) - l.purchase._count.items, 0),
    0
  );
  const cartas = expense.distributions.length + pendientes;
  const porCarta = cartas > 0 ? Number(expense.amountUsd) / cartas : 0;
  const repartido = expense.distributions.reduce((a, d) => a + Number(d.assignedCostUsd), 0);
  const falta = Number(expense.amountUsd) - repartido - pendientes * porCarta;

  return (
    <>
      {cartas} carta(s)
      <div className="text-xs">US$ {usdPorCarta(porCarta)} c/u</div>
      {lots.map((l, i) => (
        <div key={i} className="text-xs">
          Lote «{l.purchase.lotName || "sin nombre"}» · {l.purchase._count.items}/{l.purchase.lotQuantity ?? "?"} cargadas
        </div>
      ))}
      {falta > 0.01 && (
        <div className="text-xs text-gold-dark">
          US$ {montoCorto(falta)} sin repartir · recalculá
        </div>
      )}
    </>
  );
}

interface Candidato {
  productId: string;
  name: string;
  player: string | null;
  sport: string | null;
  set: string | null;
  insertName: string | null;
  parallel: string | null;
  quantity: number;
  purchaseDate: string;
  unitPriceUsd: number;
  incluida: boolean;
}

interface CandidatosResponse {
  expense: {
    id: string;
    date: string;
    amount: number;
    currency: Currency;
    amountUsd: number;
    seller: { id: string; name: string } | null;
  };
  rango: { days: number; desde: string; hasta: string; opciones: number[] };
  cards: Candidato[];
  // Lotes sin detalle del rango: se eligen enteros y cuentan por su cantidad
  // comprada, aunque todavía no tengan cartas cargadas.
  lotes: LoteCandidato[];
}

interface LoteCandidato {
  purchaseId: string;
  name: string;
  purchaseDate: string;
  cantidad: number;
  cargadas: number;
  noLlegaron: number;
  incluido: boolean;
}

const RANGO_LABEL: Record<number, string> = {
  3: "3 días",
  7: "1 semana",
  15: "15 días",
  30: "1 mes",
  60: "2 meses",
};

/**
 * Modal de "Recalcular": muestra las cartas compradas al mismo vendedor dentro
 * de un rango de días (3 por defecto) antes o después de la fecha del gasto, y
 * reparte el costo del envío entre las que se elijan. Sirve para re-armar el grupo cuando el envío llevó más cartas
 * que las que se habían agrupado al pagarlo.
 */
function RecalcularModal({
  expenseId,
  onClose,
  onDone,
}: {
  expenseId: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [days, setDays] = useState(3);
  const [data, setData] = useState<CandidatosResponse | null>(null);
  const [elegidas, setElegidas] = useState<Set<string>>(new Set());
  const [lotesElegidos, setLotesElegidos] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    api
      .get<CandidatosResponse>(`/expenses/${expenseId}/distribution-candidates?days=${days}`)
      .then((r) => {
        if (!vigente) return;
        setErr(null);
        setData(r);
        // Al cambiar el rango se mantiene lo ya tildado y se agregan las
        // nuevas que vengan marcadas desde el backend.
        setElegidas((prev) => {
          const next = new Set(prev);
          for (const c of r.cards) if (c.incluida) next.add(c.productId);
          return next;
        });
        setLotesElegidos((prev) => {
          const next = new Set(prev);
          for (const l of r.lotes) if (l.incluido) next.add(l.purchaseId);
          return next;
        });
      })
      .catch((e) => vigente && setErr(e.message));
    return () => {
      vigente = false;
    };
  }, [expenseId, days]);

  const alternar = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };
  const toggle = (productId: string) => setElegidas((prev) => alternar(prev, productId));
  const toggleLote = (purchaseId: string) => setLotesElegidos((prev) => alternar(prev, purchaseId));

  // Seleccionar todos (o quitarlos, si ya están todos). Lo que ya tiene el
  // envío de otro gasto ni siquiera viene en la lista.
  const cartasElegibles = data ? data.cards : [];
  const lotesElegibles = data ? data.lotes : [];
  const todosElegidos =
    cartasElegibles.length + lotesElegibles.length > 0 &&
    cartasElegibles.every((c) => elegidas.has(c.productId)) &&
    lotesElegibles.every((l) => lotesElegidos.has(l.purchaseId));
  function seleccionarTodos() {
    setElegidas(todosElegidos ? new Set() : new Set(cartasElegibles.map((c) => c.productId)));
    setLotesElegidos(todosElegidos ? new Set() : new Set(lotesElegibles.map((l) => l.purchaseId)));
  }

  const seleccionadas = useMemo(
    () => (data ? data.cards.filter((c) => elegidas.has(c.productId)) : []),
    [data, elegidas]
  );
  const lotesSeleccionados = useMemo(
    () => (data ? data.lotes.filter((l) => lotesElegidos.has(l.purchaseId)) : []),
    [data, lotesElegidos]
  );
  // Envío / cantidad total de cartas: las sueltas por su cantidad y cada lote
  // por su cantidad comprada.
  const cartasLotes = lotesSeleccionados.reduce((a, l) => a + l.cantidad, 0);
  const unidades = seleccionadas.reduce((a, c) => a + c.quantity, 0) + cartasLotes;
  const totalUsd = data ? Number(data.expense.amountUsd) : 0;
  const porCarta = unidades > 0 ? totalUsd / unidades : 0;

  async function guardar() {
    setSaving(true);
    setErr(null);
    try {
      const r = await api.post<{ pesoTotal: number; porCarta: number }>(`/expenses/${expenseId}/distribute`, {
        productIds: seleccionadas.map((c) => c.productId),
        lotIds: lotesSeleccionados.map((l) => l.purchaseId),
      });
      onDone(
        r.pesoTotal > 0
          ? `Envío repartido entre ${r.pesoTotal} carta(s): US$ ${usdPorCarta(r.porCarta)} cada una`
          : "El envío quedó sin repartir"
      );
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  const detalle = (c: Candidato) => [c.sport, c.set, c.insertName, c.parallel].filter(Boolean).join(" · ") || "—";

  return (
    <Modal title="Recalcular reparto del envío" onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          Cartas y lotes comprados a <b>{data?.expense.seller?.name ?? "—"}</b> dentro de los días elegidos, antes
          o después de la fecha del gasto. No se listan las que ya tienen el envío de otro gasto. Tildá lo que
          entró en este envío: el costo se divide por la cantidad total de cartas (un lote cuenta por su cantidad,
          aunque todavía no tenga cartas cargadas).
        </p>

        <div className="flex flex-wrap items-center gap-1.5">
          {(data?.rango.opciones ?? [3, 7, 15, 30, 60]).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
                days === d
                  ? "bg-ink text-white border-ink"
                  : "bg-surface text-ink-muted border-border hover:border-ink/40"
              }`}
            >
              {RANGO_LABEL[d] ?? `${d} días`}
            </button>
          ))}
          {data && (
            <span className="text-xs text-ink-muted ml-1">
              {fechaCorta(data.rango.desde)} →{" "}
              {fechaCorta(data.rango.hasta)}
            </span>
          )}
        </div>

        {err && <p className="text-negative text-sm">{err}</p>}

        {data && cartasElegibles.length + lotesElegibles.length > 0 && (
          <label className="flex items-center gap-2 text-sm cursor-pointer w-fit">
            <input type="checkbox" checked={todosElegidos} onChange={seleccionarTodos} />
            {todosElegidos ? "Quitar todos" : "Seleccionar todos"}
            <span className="text-xs text-ink-muted">
              ({cartasElegibles.length} carta(s){lotesElegibles.length > 0 ? `, ${lotesElegibles.length} lote(s)` : ""})
            </span>
          </label>
        )}

        {!data ? (
          <p className="text-sm text-ink-muted">Buscando cartas...</p>
        ) : data.cards.length === 0 && data.lotes.length === 0 ? (
          <p className="text-sm text-ink-muted">
            No hay cartas de este vendedor sin envío asignado en ese rango. Probá ampliarlo.
          </p>
        ) : (
          <div className="border border-border rounded-md max-h-72 overflow-y-auto">
            <table className="w-full text-sm">
              <tbody>
                {data.lotes.map((l) => (
                  <tr key={l.purchaseId} className="border-b border-border last:border-0 bg-gold-soft/30">
                    <td className="px-3 py-2 w-8">
                      <input
                        type="checkbox"
                        checked={lotesElegidos.has(l.purchaseId)}
                        onChange={() => toggleLote(l.purchaseId)}
                      />
                    </td>
                    <td className="px-1 py-2">
                      <div>
                        Lote «{l.name}» <span className="text-ink-muted">· {l.cantidad} cartas</span>
                      </div>
                      <div className="text-xs text-ink-muted">
                        Lote sin detalle · {l.cargadas} de {l.cantidad} cargadas
                        {l.noLlegaron > 0 && ` · ${l.noLlegaron} no llegaron`}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-xs text-ink-muted whitespace-nowrap">
                      {fechaCorta(l.purchaseDate)} · x{l.cantidad}
                    </td>
                  </tr>
                ))}
                {data.cards.map((c) => (
                  <tr key={c.productId} className="border-b border-border last:border-0">
                    <td className="px-3 py-2 w-8">
                      <input
                        type="checkbox"
                        checked={elegidas.has(c.productId)}
                        onChange={() => toggle(c.productId)}
                      />
                    </td>
                    <td className="px-1 py-2">
                      <div>{c.player || c.name}</div>
                      <div className="text-xs text-ink-muted">{detalle(c)}</div>
                    </td>
                    <td className="px-3 py-2 text-xs text-ink-muted whitespace-nowrap">
                      {fechaCorta(c.purchaseDate)}
                      {c.quantity > 1 && ` · x${c.quantity}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-sm">
            US$ {montoCorto(totalUsd)} entre <b>{unidades}</b> carta(s) ={" "}
            <b>US$ {usdPorCarta(porCarta)}</b> cada una
            {cartasLotes > 0 && (
              <span className="block text-xs text-ink-muted">
                Incluye {cartasLotes} carta(s) de {lotesSeleccionados.length} lote(s): las que todavía no se cargaron
                reciben su parte al cargarlas.
              </span>
            )}
          </span>
          <div className="flex gap-2">
            <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
              Cancelar
            </button>
            <button
              onClick={guardar}
              disabled={saving || !data}
              className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
            >
              {saving ? "Guardando..." : "Recalcular"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Llegadas del envío
// ---------------------------------------------------------------------------

/**
 * Los tres estados que se marcan a mano. Van sobre las cartas del envío, no
 * sobre el gasto: el gasto es solo la forma de agruparlas por vendedor y tanda.
 * "Vendido" no está: lo pone la venta cuando se cobra.
 */
type EstadoLlegada = "ENVIADO_DEPOSITO" | "RECIBIDO_DEPOSITO" | "NO_LLEGADO";

const LLEGADAS: { value: EstadoLlegada; label: string; activo: string }[] = [
  { value: "ENVIADO_DEPOSITO", label: "En camino", activo: "bg-gold-soft text-gold-dark border-gold-soft" },
  { value: "RECIBIDO_DEPOSITO", label: "Llegó", activo: "bg-positive-soft text-positive border-positive/30" },
  { value: "NO_LLEGADO", label: "No llegó", activo: "bg-negative-soft text-negative border-negative/30" },
];

interface ArrivalCard {
  itemId: string;
  productId: string;
  name: string;
  player: string | null;
  sport: string | null;
  set: string | null;
  insertName: string | null;
  parallel: string | null;
  quantity: number;
  purchaseDate: string;
  status: string;
}

interface ArrivalLote {
  purchaseId: string;
  name: string;
  purchaseDate: string;
  cantidad: number;
  cargadas: number;
  noLlegaron: number;
  status: string;
}

interface ArrivalsResponse {
  expense: {
    id: string;
    arrivalsCompletedAt: string | null;
    date: string;
    amount: number;
    currency: Currency;
    amountUsd: number;
    seller: { id: string; name: string } | null;
  };
  cards: ArrivalCard[];
  lotes: ArrivalLote[];
}

// Una carta que está en un envío pagado ya salió del vendedor: si venía en
// "No enviado" (o en cualquier estado intermedio), se muestra "En camino".
const estadoInicial = (status: string): EstadoLlegada =>
  LLEGADAS.some((l) => l.value === status) ? (status as EstadoLlegada) : "ENVIADO_DEPOSITO";


/** Los tres botones de estado de una fila. */
function SelectorLlegada({ value, onChange }: { value: EstadoLlegada; onChange: (v: EstadoLlegada) => void }) {
  return (
    <div className="flex shrink-0">
      {LLEGADAS.map((l, i) => (
        <button
          key={l.value}
          type="button"
          onClick={() => onChange(l.value)}
          className={`text-xs px-2.5 py-1 border whitespace-nowrap transition-colors ${i === 0 ? "rounded-l-md" : "-ml-px"} ${
            i === LLEGADAS.length - 1 ? "rounded-r-md" : ""
          } ${value === l.value ? `${l.activo} font-medium` : "bg-surface text-ink-muted border-border hover:text-ink"}`}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

/** Una carta o un lote del envío: qué es, en dos renglones, y sus botones siempre a la vista. */
function FilaLlegada({
  titulo,
  cantidad,
  detalle,
  vendida,
  value,
  onChange,
}: {
  titulo: string;
  cantidad?: string | false;
  detalle: string;
  vendida: boolean;
  value: EstadoLlegada;
  onChange: (v: EstadoLlegada) => void;
}) {
  return (
    <li className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-4 gap-y-1.5 px-3 py-2">
      <div className="min-w-0 w-full sm:w-auto sm:flex-1">
        <div className="flex gap-1.5 text-sm">
          <span className="truncate" title={titulo}>
            {titulo}
          </span>
          {cantidad && <span className="text-ink-muted shrink-0">· {cantidad}</span>}
        </div>
        <div className="text-xs text-ink-muted truncate" title={detalle}>
          {detalle}
        </div>
      </div>
      {vendida ? (
        <span className="text-xs text-ink-muted shrink-0">Vendida</span>
      ) : (
        <SelectorLlegada value={value} onChange={onChange} />
      )}
    </li>
  );
}

/**
 * Modal de "Llegadas": las cartas y lotes que cubre este envío de Card Hobby
 * (las que quedaron tildadas en "Recalcular"), para marcar de una cuáles
 * llegaron. Lo normal es que llegue todo junto, así que está el botón "Llegó
 * todo" y después se corrigen las dos o tres que no aparecieron.
 */
function LlegadasModal({
  expenseId,
  onClose,
  onDone,
}: {
  expenseId: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [data, setData] = useState<ArrivalsResponse | null>(null);
  const [estados, setEstados] = useState<Record<string, EstadoLlegada>>({});
  // Lo que ya está guardado en la base, para mandar solo lo que cambia.
  const guardados = useRef<Record<string, string>>({});
  const [guardando, setGuardando] = useState(0);
  const [completando, setCompletando] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    api
      .get<ArrivalsResponse>(`/expenses/${expenseId}/arrivals`)
      .then((r) => {
        if (!vigente) return;
        setData(r);
        guardados.current = {
          ...Object.fromEntries(r.cards.map((c) => [c.itemId, c.status])),
          ...Object.fromEntries(r.lotes.map((l) => [l.purchaseId, l.status])),
        };
        setEstados({
          ...Object.fromEntries(r.cards.map((c) => [c.itemId, estadoInicial(c.status)])),
          ...Object.fromEntries(r.lotes.map((l) => [l.purchaseId, estadoInicial(l.status)])),
        });
      })
      .catch((e) => vigente && setErr(e.message));
    return () => {
      vigente = false;
    };
  }, [expenseId]);

  // Las vendidas quedan fuera: su estado lo maneja la venta.
  const editables = useMemo(
    () => ({
      cards: data ? data.cards.filter((c) => c.status !== "VENDIDO") : [],
      lotes: data ? data.lotes.filter((l) => l.status !== "VENDIDO") : [],
    }),
    [data]
  );
  const esLote = useMemo(() => new Set(editables.lotes.map((l) => l.purchaseId)), [editables]);

  /**
   * Cada cambio se guarda en el momento: se muestra enseguida y, si el
   * servidor lo rechaza, vuelve a como estaba.
   */
  async function marcar(nuevos: Record<string, EstadoLlegada>) {
    const ids = Object.keys(nuevos).filter((id) => guardados.current[id] !== nuevos[id]);
    const anteriores = Object.fromEntries(Object.keys(nuevos).map((id) => [id, estados[id]]));
    setEstados((prev) => ({ ...prev, ...nuevos }));
    if (ids.length === 0) return;
    setErr(null);
    setGuardando((n) => n + 1);
    try {
      await api.put(`/expenses/${expenseId}/arrivals`, {
        cards: ids.filter((id) => !esLote.has(id)).map((itemId) => ({ itemId, status: nuevos[itemId] })),
        lotes: ids.filter((id) => esLote.has(id)).map((purchaseId) => ({ purchaseId, status: nuevos[purchaseId] })),
      });
      for (const id of ids) guardados.current[id] = nuevos[id];
    } catch (e: any) {
      setErr(`No se pudo guardar: ${e.message}`);
      setEstados((prev) => ({ ...prev, ...anteriores }));
    } finally {
      setGuardando((n) => n - 1);
    }
  }

  const marcarTodo = (v: EstadoLlegada) =>
    marcar(
      Object.fromEntries([...editables.cards.map((c) => c.itemId), ...editables.lotes.map((l) => l.purchaseId)].map((id) => [id, v]))
    );

  const cuenta = (v: EstadoLlegada) =>
    editables.cards.filter((c) => estados[c.itemId] === v).length +
    editables.lotes.filter((l) => estados[l.purchaseId] === v).length;

  const completado = !!data?.expense.arrivalsCompletedAt;

  // "Completado" da por terminado el envío (la fila queda en verde en Gastos);
  // si ya lo estaba, lo vuelve a abrir.
  async function completar() {
    const enCamino = cuenta("ENVIADO_DEPOSITO");
    if (
      !completado &&
      enCamino > 0 &&
      !confirm(`Quedan ${enCamino} carta(s) «En camino». ¿Dar el envío por completado igual?`)
    )
      return;
    setCompletando(true);
    setErr(null);
    try {
      await api.put(`/expenses/${expenseId}/arrivals/completed`, { completed: !completado });
      onDone(completado ? "El envío volvió a quedar abierto" : "Envío completado");
    } catch (e: any) {
      setErr(e.message);
      setCompletando(false);
    }
  }

  const detalle = (c: ArrivalCard) =>
    [[c.set, c.insertName, c.parallel].filter(Boolean).join(" · ") || c.sport, fechaCorta(c.purchaseDate)].filter(Boolean).join(" · ");
  const detalleLote = (l: ArrivalLote) =>
    [
      fechaCorta(l.purchaseDate),
      l.cargadas + l.noLlegaron < l.cantidad && `${l.cargadas} de ${l.cantidad} cargadas`,
      l.noLlegaron > 0 && `${l.noLlegaron} no llegaron`,
    ]
      .filter(Boolean)
      .join(" · ");
  const vacio = !!data && data.cards.length === 0 && data.lotes.length === 0;

  /**
   * El listado del envío para mandar por WhatsApp, agrupado por estado con lo
   * que está marcado en pantalla (aunque todavía no se haya guardado).
   */
  function mensajeWhatsapp() {
    if (!data) return "";
    const grupos: { titulo: string; lineas: string[] }[] = [
      { titulo: "Llegaron", lineas: [] },
      { titulo: "No llegaron", lineas: [] },
      { titulo: "En camino", lineas: [] },
      { titulo: "Vendidas", lineas: [] },
    ];
    const grupo = (status: string, estado: EstadoLlegada | undefined) =>
      status === "VENDIDO"
        ? grupos[3]
        : estado === "RECIBIDO_DEPOSITO"
          ? grupos[0]
          : estado === "NO_LLEGADO"
            ? grupos[1]
            : grupos[2];

    for (const l of data.lotes) {
      grupo(l.status, estados[l.purchaseId]).lineas.push(`• Lote «${l.name}» (${l.cantidad} cartas)`);
    }
    for (const c of data.cards) {
      const extra = [c.set, c.insertName, c.parallel].filter(Boolean).join(" · ");
      grupo(c.status, estados[c.itemId]).lineas.push(
        `• ${c.player || c.name}${extra ? ` — ${extra}` : ""}${c.quantity > 1 ? ` x${c.quantity}` : ""}`
      );
    }

    const encabezado = `Envío de ${data.expense.seller?.name ?? "Card Hobby"} del ${fechaCorta(data.expense.date)}`;
    const cuerpo = grupos
      .filter((g) => g.lineas.length > 0)
      .map((g) => `*${g.titulo} (${g.lineas.length})*\n${g.lineas.join("\n")}`);
    return [encabezado, ...cuerpo].join("\n\n");
  }

  return (
    <Modal title="Llegadas del envío" onClose={onClose} medium>
      <div className="space-y-3">
        <p className="text-sm text-ink-muted -mt-3">
          {data?.expense.seller?.name ?? "—"}
          {data && ` · ${fechaCorta(data.expense.date)}`}
        </p>

        {err && <p className="text-negative text-sm">{err}</p>}

        {!data ? (
          <p className="text-sm text-ink-muted">Buscando las cartas del envío...</p>
        ) : vacio ? (
          <p className="text-sm text-ink-muted">
            Este envío todavía no tiene cartas asignadas. Usá <b>Recalcular</b> para elegir cuáles entraron y
            después volvé acá a marcar las llegadas.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => marcarTodo("RECIBIDO_DEPOSITO")}
                className="text-xs px-2.5 py-1 rounded-md bg-ink text-white font-medium hover:bg-ink-soft"
              >
                Llegó todo
              </button>
              <button
                type="button"
                onClick={() => marcarTodo("ENVIADO_DEPOSITO")}
                className="text-xs px-2.5 py-1 rounded-md border border-border text-ink-muted hover:text-ink"
              >
                Volver a «en camino»
              </button>
              <button
                type="button"
                onClick={() => (window.location.href = linkWhatsappSinChat(mensajeWhatsapp()))}
                className="text-xs px-2.5 py-1 rounded-md border border-positive/30 text-positive hover:bg-positive-soft sm:ml-auto"
                title="Abre WhatsApp con el listado de cartas del envío; elegís a quién mandarlo"
              >
                Enviar por WhatsApp
              </button>
            </div>

            <ul className="border border-border rounded-md max-h-[50vh] overflow-y-auto divide-y divide-border">
              {data.lotes.map((l) => (
                <FilaLlegada
                  key={l.purchaseId}
                  titulo={`📦 ${l.name}`}
                  cantidad={`${l.cantidad} cartas`}
                  detalle={detalleLote(l)}
                  vendida={l.status === "VENDIDO"}
                  value={estados[l.purchaseId] ?? "ENVIADO_DEPOSITO"}
                  onChange={(v) => marcar({ [l.purchaseId]: v })}
                />
              ))}
              {data.cards.map((c) => (
                <FilaLlegada
                  key={c.itemId}
                  titulo={c.player || c.name}
                  cantidad={c.quantity > 1 && `x${c.quantity}`}
                  detalle={detalle(c)}
                  vendida={c.status === "VENDIDO"}
                  value={estados[c.itemId] ?? "ENVIADO_DEPOSITO"}
                  onChange={(v) => marcar({ [c.itemId]: v })}
                />
              ))}
            </ul>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-xs text-ink-muted" title="Cada cambio se guarda solo">
            {guardando > 0
              ? "Guardando..."
              : [
                  `${cuenta("RECIBIDO_DEPOSITO")} llegaron`,
                  cuenta("ENVIADO_DEPOSITO") > 0 && `${cuenta("ENVIADO_DEPOSITO")} en camino`,
                  cuenta("NO_LLEGADO") > 0 && `${cuenta("NO_LLEGADO")} no llegaron`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
          </span>
          <div className="flex gap-2">
            <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
              Cerrar
            </button>
            <button
              onClick={completar}
              disabled={completando || guardando > 0 || !data || vacio}
              className={`text-sm px-4 py-2 rounded-md font-medium disabled:opacity-50 ${
                completado
                  ? "border border-positive/30 text-positive hover:bg-positive-soft"
                  : "bg-ink text-white hover:bg-ink-soft"
              }`}
              title={
                completado
                  ? "El envío está completado; tocá para volver a abrirlo"
                  : "Da por terminado este envío: la fila queda en verde en Gastos"
              }
            >
              {completando ? "Guardando..." : completado ? "✓ Completado · reabrir" : "Completado"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
