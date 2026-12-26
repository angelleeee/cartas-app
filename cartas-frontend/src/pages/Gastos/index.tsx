import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import { traerTasa } from "../../api/tasas";
import type { Currency, Seller } from "../../api/types";
import { Paginacion } from "../../components/Paginacion";
import { useAvisoYuanes } from "../../components/AvisoYuanes";
import { TopBar } from "../../components/TopBar";
import { CURRENCY_SYMBOL, fechaCorta, montoConAdicionales, montoCorto } from "../../format";
import { useAviso } from "../../useAviso";
import { usePaginacion } from "../../usePaginacion";
import { etiquetaVendedor, porFrecuencia } from "../../vendedores";
import { extraUsd, extrasParaGuardar } from "./adicionales";
import { Campo, MontoYMoneda, Cotizacion, TotalGasto } from "./components/CamposDelGasto";
import { DescripcionYMonto } from "./components/DescripcionYMonto";
import { EditarGastoModal } from "./components/EditarGastoModal";
import { LlegadasModal } from "./components/LlegadasModal";
import { RecalcularModal } from "./components/RecalcularModal";
import { Reparto } from "./components/Reparto";
import { Seguimiento } from "./components/Seguimiento";
import { TablaAdicionales } from "./components/TablaAdicionales";
import { campoCls, TIPOS, CON_GASTOS_ADICIONALES, EMPTY, SE_REPARTEN } from "./constantes";
import { tipoLabel } from "./helpers";
import type { ExpenseRow, PaginaGastos, ExtraDraft } from "./tipos";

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
  const yuanes = useAvisoYuanes();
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
      const usaYuanes = form.currency === "CNY" || (mostrarAdicionales && adicionalesCargados.some((x) => x.currency === "CNY"));
      if (usaYuanes) yuanes.revisar();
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
      <TopBar title="Gastos" subtitle={`Todos los gastos del negocio (con envíos): US$ ${montoCorto(totalNegocio)}`} />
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
        {yuanes.aviso}
      </form>

      <Paginacion
        page={pag.page}
        pageSize={pag.pageSize}
        total={total}
        onPage={pag.setPage}
        onPageSize={pag.setPageSize}
      />
      <div className="bg-surface border border-border rounded-lg overflow-x-auto">
        <table className="tabla-tarjetas w-full text-sm">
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
                <td data-label="Fecha" className="px-4 py-2.5 whitespace-nowrap">{fechaCorta(e.date)}</td>
                <td className="tt-titulo px-4 py-2.5">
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
                <td data-label="Seguimiento" className="px-4 py-2.5">
                  <Seguimiento expense={e} onSaved={(msg) => { load(); avisar(msg); }} onError={setError} />
                </td>
                <td
                  data-label="Reparto"
                  className={`px-4 py-2.5 text-ink-muted ${SE_REPARTEN.includes(e.category) ? "" : "tt-vacia"}`}
                >
                  {SE_REPARTEN.includes(e.category) ? <Reparto expense={e} /> : "—"}
                </td>
                <td className="tt-acciones px-4 py-2.5 text-right whitespace-nowrap">
                  <div className="flex items-center justify-end gap-1.5">
                    {SE_REPARTEN.includes(e.category) && (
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
                    )}
                    {SE_REPARTEN.includes(e.category) && (
                      <button
                        onClick={() => setRecalcular(e)}
                        className="text-xs border border-border rounded-md px-2 py-1 text-ink-muted hover:text-ink"
                        title="Elegir entre qué cartas se reparte este envío"
                      >
                        Recalcular
                      </button>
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
            <table className="tabla-tarjetas w-full text-sm">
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
                    <td className="tt-titulo px-4 py-2.5 whitespace-nowrap">
                      {fechaCorta(e.date)}
                      {e.isPersonal && <span className="ml-2 text-xs text-ink-muted">(personal)</span>}
                    </td>
                    <DescripcionYMonto expense={e} />
                    <td data-label="Envío marítimo" className="px-4 py-2.5">
                      {e.shipment ? (
                        <Link to={`/envios?id=${e.shipment.id}`} className="text-xs text-gold-dark hover:underline">
                          🚢 {e.shipment.name}
                        </Link>
                      ) : (
                        <span className="text-ink-muted">—</span>
                      )}
                    </td>
                    <td className="tt-acciones px-4 py-2.5 text-right whitespace-nowrap">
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
