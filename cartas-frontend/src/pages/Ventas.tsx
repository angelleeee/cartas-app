import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Paginacion } from "../components/Paginacion";
import { usePaginacion, type Paginado } from "../usePaginacion";
import { api } from "../api/client";
import { traerTasa } from "../api/tasas";
import { useAviso } from "../useAviso";
import type { Currency, SaleChannel } from "../api/types";
import { TopBar } from "../components/TopBar";
import { CURRENCY_SYMBOL, montoExacto, pesosAUsd, fechaCorta, montoCorto } from "../format";
import { AvisoSinLlegar, PayModal } from "../components/PayModal";
import { VenderRegaloModal } from "../components/VenderRegaloModal";
import { AvisoModal } from "../components/AvisoModal";
import { Modal } from "../components/Modal";
import { conMoneda, telefonoWhatsapp, type LineaAviso } from "../aviso";
import { juntarPorCarta } from "../lineasVenta";

interface SaleRow {
  id: string;
  date: string;
  channel: SaleChannel;
  status: string;
  currency: Currency;
  buyerName: string | null;
  buyerContact: string | null;
  customerId: string | null;
  customer: { id: string; name: string; contact: string | null; blocked: boolean } | null;
  // Nombres de sus cartas que todavía no figuran como llegadas (solo en las pendientes).
  sinLlegar?: string[];
  items: {
    productId: string;
    quantity: number;
    unitPriceOriginal: number;
    unitPriceUsd: number;
    profitUsd: number;
    marginPct: number;
    // Costo real por unidad (compra + envío) congelado al cobrar la venta.
    costRealUsdSnapshot?: number;
    product: {
      name: string;
      player?: string | null;
      sport?: string | null;
      set?: string | null;
      insertName?: string | null;
      parallel?: string | null;
    };
  }[];
}

const CHANNEL_LABEL: Record<SaleChannel, string> = {
  INSTAGRAM: "Instagram",
  WHATSAPP: "WhatsApp",
  MERCADO_LIBRE: "Mercado Libre",
  PRESENCIAL: "Presencial",
  OTRO: "Otro",
};

const esPendiente = (s: SaleRow) => s.status === "PENDIENTE";

// Monedas que hay que convertir para ver cada precio en USD. La tasa se
// guarda como "cuántas unidades equivalen a 1 USD" (igual que en Compras).
const MONEDAS_CONVERTIBLES = ["ARS"] as const;

/** Una fila de la tabla: una carta suelta, o un lote vendido entero. */
interface Fila {
  key: string;
  titulo: string;
  detalle: string;
  acordado: number;
  costoUsd: number;
  cobradoUsd: number;
  gananciaUsd: number;
  acciones: boolean;
}

/** Un cliente en Concretadas: sus ventas cobradas y lo que suman. */
interface GrupoConcretado {
  key: string;
  nombre: string;
  contacto: string | null;
  cantidadVentas: number;
  cartas: number;
  cobradoUsd: number;
  gananciaUsd: number;
  ultimaVenta: string;
  ventas: SaleRow[];
}
type PaginaConcretadas = Paginado<GrupoConcretado> & { totalVentas: number };

/**
 * Todo lo que un mismo cliente tiene a concretar. En la tabla de pendientes
 * aparecía una fila por carta y el mismo comprador se repetía decenas de
 * veces; acá cada cliente es una sola fila y el detalle se abre aparte.
 */
interface GrupoCliente {
  key: string;
  nombre: string;
  contacto: string | null;
  blocked: boolean;
  ventas: SaleRow[];
  cartas: number;
  totales: [Currency, number][];
  desde: string;
}

/**
 * Los datos de la carta: colección, insert y paralela. La categoría (fútbol,
 * básquet…) va solo en la app — en el mensaje al cliente sobra, porque ya sabe
 * lo que compró, y hace más larga cada línea.
 */
const detalleCarta = (p: SaleRow["items"][number]["product"], conCategoria = true) =>
  [conCategoria ? p.sport : null, p.set, p.insertName, p.parallel].filter(Boolean).join(" · ") || "—";
const nombreCarta = (item: SaleRow["items"][number]) => item.product.player || item.product.name;

/**
 * Una venta de varias cartas (un lote vendido entero) se muestra en UNA
 * fila: 120 filas iguales con el mismo comprador no dicen nada y tapan el
 * resto. Las sueltas se siguen mostrando una por carta.
 */
function filasDe(s: SaleRow, conCategoria = true): Fila[] {
  // Una carta cobrada en dos líneas (ver juntarPorCarta) cuenta como una.
  const items = juntarPorCarta(s.items);
  if (items.length > 1) {
    return [
      {
        key: s.id,
        titulo: `${items.length} cartas (vendidas en lote)`,
        detalle: items.map(nombreCarta).join(", "),
        acordado: items.reduce((a, i) => a + Number(i.unitPriceOriginal) * i.quantity, 0),
        costoUsd: items.reduce((a, i) => a + Number(i.costRealUsdSnapshot ?? 0) * i.quantity, 0),
        cobradoUsd: items.reduce((a, i) => a + Number(i.unitPriceUsd) * i.quantity, 0),
        gananciaUsd: items.reduce((a, i) => a + Number(i.profitUsd) * i.quantity, 0),
        acciones: true,
      },
    ];
  }
  return items.map((item, i) => ({
    key: `${s.id}-${i}`,
    titulo: item.quantity > 1 ? `${item.quantity} × ${nombreCarta(item)}` : nombreCarta(item),
    detalle: detalleCarta(item.product, conCategoria),
    acordado: Number(item.unitPriceOriginal) * item.quantity,
    costoUsd: Number(item.costRealUsdSnapshot ?? 0) * item.quantity,
    cobradoUsd: Number(item.unitPriceUsd) * item.quantity,
    gananciaUsd: Number(item.profitUsd) * item.quantity,
    acciones: i === 0,
  }));
}

/**
 * Las ventas de un cliente son las que tienen su ficha; si la venta se anotó
 * sin cliente asociado, se agrupan por el nombre que se escribió.
 */
const claveCliente = (s: SaleRow) =>
  s.customerId ?? `nombre:${(s.buyerName ?? "").trim().toLowerCase()}`;

/** El pedido del cliente, tal como va a salir en el mensaje (sin categoría). */
function lineasDeAviso(grupo: GrupoCliente): LineaAviso[] {
  return grupo.ventas.flatMap((s) =>
    filasDe(s, false).map((f) => ({
      nombre: f.titulo,
      detalle: f.detalle === "—" ? null : f.detalle,
      monto: f.acordado,
      moneda: s.currency,
    }))
  );
}

type Vista = "PENDIENTES" | "CONCRETADAS" | "REGALOS";

export function Ventas() {
  // Solo las pendientes: las concretadas vienen aparte, de a una página.
  const [sales, setSales] = useState<SaleRow[]>([]);
  // Las ventas de cartas que me regalaron (también están en las otras dos pestañas).
  const [regalos, setRegalos] = useState<SaleRow[]>([]);
  const [vendiendoRegalo, setVendiendoRegalo] = useState(false);
  const [concretadas, setConcretadas] = useState<PaginaConcretadas | null>(null);
  // La pestaña va en la URL (como la página), así recargar no la pierde.
  const [params, setParams] = useSearchParams();
  const enUrl = params.get("vista");
  const vista: Vista = enUrl === "concretadas" ? "CONCRETADAS" : enUrl === "regalos" ? "REGALOS" : "PENDIENTES";
  const setVista = (v: Vista) =>
    setParams((prev) => {
      const p = new URLSearchParams(prev);
      if (v === "PENDIENTES") p.delete("vista");
      else p.set("vista", v.toLowerCase());
      return p;
    });
  const pag = usePaginacion("");
  const ultimaCarga = useRef(0);
  // Clientes de Concretadas con el detalle abierto.
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [tasas, setTasas] = useState<Partial<Record<Currency, number | null>>>({});
  // Monedas cuya tasa viene sola de dolarhoy (ARS: blue venta), sin cargarla a mano.
  const [deDolarhoy, setDeDolarhoy] = useState<Partial<Record<Currency, boolean>>>({});
  const [error, setError] = useState<string | null>(null);
  const [flash, avisar] = useAviso();
  const [payFor, setPayFor] = useState<{ saleId: string; card: string; buyer: string } | null>(null);
  // Cliente cuyo pedido se está mirando / al que se le está por avisar.
  const [verDetalle, setVerDetalle] = useState<string | null>(null);
  const [avisarA, setAvisarA] = useState<string | null>(null);
  const [cobrarTodoA, setCobrarTodoA] = useState<string | null>(null);

  function loadRegalos() {
    api
      .get<SaleRow[]>("/sales/regalos")
      .then(setRegalos)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar los regalos."));
  }
  function load() {
    loadRegalos();
    api
      .get<SaleRow[]>("/sales?status=PENDIENTE")
      .then(setSales)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar las ventas."));
    loadConcretadas();
  }
  function loadConcretadas() {
    const nro = ++ultimaCarga.current;
    api
      .get<PaginaConcretadas>(`/sales/concretadas?${pag.query}`)
      .then((r) => {
        if (nro !== ultimaCarga.current) return;
        setConcretadas(r);
        pag.sincronizar(r);
      })
      .catch((err) => {
        if (nro === ultimaCarga.current)
          setError(err instanceof Error ? err.message : "No se pudieron cargar las ventas concretadas.");
      });
  }
  useEffect(() => {
    loadConcretadas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pag.page, pag.pageSize]);

  useEffect(() => {
    api
      .get<SaleRow[]>("/sales?status=PENDIENTE")
      .then(setSales)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar las ventas."));
    loadRegalos();
    for (const moneda of MONEDAS_CONVERTIBLES) {
      traerTasa(moneda)
        .then((r) => {
          setTasas((t) => ({ ...t, [moneda]: r.unidadesPorDolar }));
          setDeDolarhoy((d) => ({ ...d, [moneda]: r.deDolarhoy }));
        })
        .catch(() => undefined);
    }
  }, []);


  const pendientes = useMemo(() => sales.filter(esPendiente), [sales]);

  function alternarAbierto(key: string) {
    setAbiertos((a) => {
      const nuevo = new Set(a);
      if (!nuevo.delete(key)) nuevo.add(key);
      return nuevo;
    });
  }

  // Un renglón por cliente con todo lo que le falta pagar. El más viejo
  // primero: es el que hace más que está esperando.
  const grupos = useMemo(() => {
    const mapa = new Map<string, GrupoCliente>();
    for (const s of pendientes) {
      const key = claveCliente(s);
      const grupo = mapa.get(key) ?? {
        key,
        nombre: s.customer?.name ?? s.buyerName ?? "Sin comprador anotado",
        contacto: null,
        blocked: false,
        ventas: [],
        cartas: 0,
        totales: [],
        desde: s.date,
      };
      grupo.ventas.push(s);
      grupo.cartas += s.items.length;
      grupo.blocked = grupo.blocked || (s.customer?.blocked ?? false);
      grupo.contacto = grupo.contacto ?? s.customer?.contact ?? s.buyerContact ?? null;
      if (s.date < grupo.desde) grupo.desde = s.date;
      mapa.set(key, grupo);
    }
    for (const grupo of mapa.values()) {
      const porMoneda = new Map<Currency, number>();
      for (const s of grupo.ventas) {
        const total = s.items.reduce((a, i) => a + Number(i.unitPriceOriginal) * i.quantity, 0);
        porMoneda.set(s.currency, (porMoneda.get(s.currency) ?? 0) + total);
      }
      grupo.totales = [...porMoneda];
    }
    return [...mapa.values()].sort((a, b) => a.desde.localeCompare(b.desde));
  }, [pendientes]);

  // Si al cliente no le queda nada pendiente (se cobró o se anuló todo) el
  // grupo desaparece y con él la ventana que lo estaba mostrando.
  const grupoDetalle = grupos.find((g) => g.key === verDetalle) ?? null;
  const grupoAviso = grupos.find((g) => g.key === avisarA) ?? null;
  const grupoCobrarTodo = grupos.find((g) => g.key === cobrarTodoA) ?? null;

  // Tasa de cada moneda respecto al USD (USD es 1 por definición).
  const tasaDe = (moneda: Currency) => (moneda === "USD" ? 1 : tasas[moneda] ?? null);

  // Monedas distintas de USD que aparecen en las reservas: son las que
  // necesitan tasa para mostrar el equivalente en USD de cada precio.
  const monedasAConvertir = useMemo(
    () => MONEDAS_CONVERTIBLES.filter((m) => pendientes.some((s) => s.currency === m)),
    [pendientes]
  );

  // Total a cobrar: subtotal por moneda (dólares y pesos por separado), sin
  // convertir a USD.
  const totalPorMoneda = useMemo(() => {
    const porMoneda: Partial<Record<Currency, number>> = {};
    for (const s of pendientes) {
      for (const item of s.items) {
        porMoneda[s.currency] =
          (porMoneda[s.currency] ?? 0) + Number(item.unitPriceOriginal) * item.quantity;
      }
    }
    return Object.entries(porMoneda) as [Currency, number][];
  }, [pendientes]);

  async function anular(saleId: string) {
    setError(null);
    if (!confirm("¿Anular esta venta? La carta vuelve a estar disponible.")) return;
    try {
      await api.del(`/sales/${saleId}`);
      load();
      avisar("Venta anulada");
    } catch (err: any) {
      setError(err.message);
    }
  }

  async function bloquear(grupo: GrupoCliente) {
    setError(null);
    const ok = confirm(
      `¿Bloquear a ${grupo.nombre}?\n\n` +
        `• Se dan de baja sus ${grupo.cartas} carta(s) reservada(s), que vuelven a estar disponibles.\n` +
        `• Sus ventas ya cobradas quedan intactas en el historial.\n` +
        `• No se le va a poder reservar nada nuevo hasta desbloquearlo desde Clientes.`
    );
    if (!ok) return;
    try {
      const r = await api.post<{ name: string; ventasCanceladas: number }>(
        `/sales/${grupo.ventas[0].id}/block-buyer`,
        {}
      );
      load();
      avisar(`${r.name} quedó bloqueado · ${r.ventasCanceladas} reserva(s) dada(s) de baja`);
    } catch (err: any) {
      setError(err.message);
    }
  }

  return (
    <div>
      <TopBar title="Ventas" subtitle="Cartas a cobrar y ventas ya concretadas" />

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Tab active={vista === "PENDIENTES"} onClick={() => setVista("PENDIENTES")}>
          A concretar · {grupos.length} cliente(s)
        </Tab>
        <Tab active={vista === "CONCRETADAS"} onClick={() => setVista("CONCRETADAS")}>
          Concretadas{concretadas ? ` · ${concretadas.totalVentas}` : ""}
        </Tab>
        <Tab active={vista === "REGALOS"} onClick={() => setVista("REGALOS")}>
          🎁 Regalos{regalos.length > 0 ? ` · ${regalos.length}` : ""}
        </Tab>
        {flash && <span className="text-positive text-sm ml-2">✓ {flash}</span>}
      </div>

      {error && (
        <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {error}
        </div>
      )}

      {vista === "PENDIENTES" && monedasAConvertir.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mb-3 text-xs text-ink-muted">
          <span>Tasa para ver los precios en USD:</span>
          {monedasAConvertir.map((moneda) =>
            deDolarhoy[moneda] ? (
              <span key={moneda}>
                1 USD = <span className="text-ink font-medium">${tasas[moneda]?.toLocaleString("es-AR")}</span> {moneda} ·
                dólar blue venta de{" "}
                <a href="https://dolarhoy.com/" target="_blank" rel="noreferrer" className="text-gold-dark hover:underline">
                  dolarhoy
                </a>
              </span>
            ) : (
            <TasaInput
              key={`${moneda}-${tasas[moneda] ?? ""}`}
              currency={moneda}
              value={tasas[moneda] ?? null}
              onSaved={(v) => {
                setTasas((t) => ({ ...t, [moneda]: v }));
                avisar(`Tasa guardada: 1 USD = ${v} ${moneda}`);
              }}
            />
            )
          )}
        </div>
      )}

      {vista === "REGALOS" ? (
        <VentasDeRegalos
          ventas={regalos}
          onVender={() => setVendiendoRegalo(true)}
          onCobrar={setPayFor}
          onAnular={anular}
        />
      ) : vista === "PENDIENTES" ? (
        <div className="bg-surface border border-border rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-paper border-b border-border text-left text-ink-muted">
              <tr>
                <th className="px-4 py-2.5 font-medium">Cliente</th>
                <th className="px-4 py-2.5 font-medium">Cartas</th>
                <th className="px-4 py-2.5 font-medium">Total a cobrar</th>
                <th className="px-4 py-2.5 font-medium">Esperando desde</th>
                <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {grupos.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-ink-muted">
                    No hay clientes con cartas esperando pago.
                  </td>
                </tr>
              )}
              {grupos.map((g) => (
                <tr key={g.key} className="border-b border-border last:border-0">
                  <td className="px-4 py-2.5">
                    <div>
                      {g.nombre}
                      {g.blocked && (
                        <span className="ml-2 text-xs bg-negative-soft text-negative px-1.5 py-0.5 rounded">
                          bloqueado
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-ink-muted">{g.contacto ?? "sin contacto"}</div>
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <div>{g.cartas}</div>
                    {g.ventas.length > 1 && (
                      <div className="text-xs text-ink-muted">en {g.ventas.length} ventas</div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {g.totales.map(([moneda, monto]) => (
                      <div key={moneda}>
                        <span>{conMoneda(monto, moneda)}</span>
                        {moneda !== "USD" && (
                          <span className="text-xs text-ink-muted ml-1.5">
                            {tasaDe(moneda)
                              ? `≈ US$ ${montoCorto(monto / tasaDe(moneda)!)}`
                              : `falta tasa ${moneda}`}
                          </span>
                        )}
                      </div>
                    ))}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {fechaCorta(g.desde)}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        onClick={() => setVerDetalle(g.key)}
                        className="text-xs border border-gold-soft text-gold-dark rounded-md px-2 py-1 hover:bg-gold-soft/40"
                      >
                        Ver detalle
                      </button>
                      <button
                        onClick={() => setCobrarTodoA(g.key)}
                        className="text-xs border border-positive/40 text-positive rounded-md px-2 py-1 hover:bg-positive-soft"
                        title="Te pagó todo lo que tenía pendiente"
                      >
                        Todo pagado
                      </button>
                      <button
                        onClick={() => bloquear(g)}
                        className="text-xs border border-border text-ink-muted rounded-md px-2 py-1 hover:border-negative/40 hover:text-negative"
                        title="El comprador no cumplió: bloquearlo y liberar sus cartas reservadas"
                      >
                        Bloquear
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            {grupos.length > 0 && (
              <tfoot className="bg-paper border-t border-border">
                <tr>
                  <td colSpan={2} className="px-4 py-3 font-medium">
                    Total a cobrar
                  </td>
                  <td colSpan={3} className="px-4 py-3">
                    <span className="font-medium">
                      {totalPorMoneda
                        .map(([cur, total]) => `${CURRENCY_SYMBOL[cur]} ${montoExacto(total)}`)
                        .join(" · ")}
                    </span>
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ) : (
        <>
          <Paginacion
            page={pag.page}
            pageSize={pag.pageSize}
            total={concretadas?.total ?? 0}
            onPage={pag.setPage}
            onPageSize={pag.setPageSize}
            unidad="clientes"
          />
          <div className="bg-surface border border-border rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-paper border-b border-border text-left text-ink-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Cliente</th>
                  <th className="px-4 py-2.5 font-medium">Ventas</th>
                  <th className="px-4 py-2.5 font-medium">Cobrado</th>
                  <th className="px-4 py-2.5 font-medium">Ganancia</th>
                  <th className="px-4 py-2.5 font-medium">Última venta</th>
                  <th className="px-4 py-2.5 w-px"></th>
                </tr>
              </thead>
              <tbody>
                {concretadas && concretadas.items.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-ink-muted">
                      Todavía no hay ventas cobradas.
                    </td>
                  </tr>
                )}
                {concretadas?.items.map((g) => {
                  const abierto = abiertos.has(g.key);
                  return (
                    <Fragment key={g.key}>
                      <tr
                        onClick={() => alternarAbierto(g.key)}
                        className={`border-b border-border last:border-0 cursor-pointer ${
                          abierto ? "bg-paper/70" : "hover:bg-paper/60"
                        }`}
                        aria-expanded={abierto}
                      >
                        <td className="px-4 py-2.5">
                          <div>{g.nombre}</div>
                          <div className="text-xs text-ink-muted">{g.contacto ?? "sin contacto"}</div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <div>{g.cantidadVentas}</div>
                          <div className="text-xs text-ink-muted">{g.cartas} carta(s)</div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">US$ {montoCorto(g.cobradoUsd)}</td>
                        <td
                          className={`px-4 py-2.5 whitespace-nowrap ${g.gananciaUsd >= 0 ? "text-positive" : "text-negative"}`}
                        >
                          US$ {montoCorto(g.gananciaUsd)}
                          <div className="text-xs text-ink-muted">
                            {g.cobradoUsd > 0 ? ((g.gananciaUsd / g.cobradoUsd) * 100).toFixed(1) : "0.0"}% de margen
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">{fechaCorta(g.ultimaVenta)}</td>
                        <td className="px-4 py-2.5 text-right text-ink-muted whitespace-nowrap">
                          <span className="text-xs">{abierto ? "Ocultar ▴" : "Ver ventas ▾"}</span>
                        </td>
                      </tr>
                      {abierto && (
                        <tr className="border-b border-border last:border-0 bg-paper/40">
                          <td colSpan={6} className="px-4 py-3">
                            <VentasCobradas ventas={g.ventas} onAnular={anular} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Paginacion
            page={pag.page}
            pageSize={pag.pageSize}
            total={concretadas?.total ?? 0}
            onPage={pag.setPage}
            onPageSize={pag.setPageSize}
            unidad="clientes"
            abajo
          />
        </>
      )}

      {grupoDetalle && (
        <DetalleCliente
          grupo={grupoDetalle}
          tasaDe={tasaDe}
          onClose={() => setVerDetalle(null)}
          onCobrar={(sale, fila) =>
            setPayFor({ saleId: sale.id, card: fila.titulo, buyer: grupoDetalle.nombre })
          }
          onAnular={anular}
          onAvisar={() => setAvisarA(grupoDetalle.key)}
          onCobrarTodo={() => setCobrarTodoA(grupoDetalle.key)}
        />
      )}

      {grupoCobrarTodo && (
        <CobrarTodo
          grupo={grupoCobrarTodo}
          tasaDe={tasaDe}
          onClose={() => setCobrarTodoA(null)}
          onDone={(n) => {
            setCobrarTodoA(null);
            setVerDetalle(null);
            load();
            avisar(`${grupoCobrarTodo.nombre} pagó todo: ${n} venta(s) pasaron a concretadas`);
          }}
        />
      )}

      {grupoAviso && (
        <AvisoModal
          cliente={grupoAviso.nombre}
          contacto={grupoAviso.contacto}
          lineas={lineasDeAviso(grupoAviso)}
          onClose={() => setAvisarA(null)}
        />
      )}

      {vendiendoRegalo && (
        <VenderRegaloModal
          onClose={() => setVendiendoRegalo(false)}
          onDone={(msg) => {
            setVendiendoRegalo(false);
            load();
            avisar(msg);
          }}
        />
      )}

      {payFor && (
        <PayModal
          card={payFor.card}
          buyer={payFor.buyer}
          saleId={payFor.saleId}
          onClose={() => setPayFor(null)}
          onDone={() => {
            setPayFor(null);
            load();
            avisar("Pago registrado: la venta pasó a concretadas");
          }}
        />
      )}
    </div>
  );
}

/**
 * Las ventas de cartas que me regalaron: se anotan desde acá, cargando los datos
 * de la carta, porque no vienen de ninguna compra. No tienen costo, así que lo
 * cobrado es todo ganancia. Se cobran y se anulan como cualquier otra.
 */
function VentasDeRegalos({
  ventas,
  onVender,
  onCobrar,
  onAnular,
}: {
  ventas: SaleRow[];
  onVender: () => void;
  onCobrar: (v: { saleId: string; card: string; buyer: string }) => void;
  onAnular: (saleId: string) => void;
}) {
  const cobradas = ventas.filter((s) => !esPendiente(s));
  const ganadoUsd = cobradas.reduce((a, s) => a + s.items.reduce((b, i) => b + Number(i.unitPriceUsd) * i.quantity, 0), 0);
  const aCobrar = ventas.length - cobradas.length;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <p className="text-sm text-ink-muted">
          Cartas que te regalaron: no tienen costo, todo lo cobrado es ganancia.
          {ventas.length > 0 && (
            <>
              {" "}
              Ganaste <b className="text-positive">US$ {montoExacto(Math.round(ganadoUsd * 100) / 100)}</b>
              {aCobrar > 0 && ` · ${aCobrar} a cobrar`}.
            </>
          )}
        </p>
        <button
          onClick={onVender}
          className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft"
        >
          + Vender un regalo
        </button>
      </div>
      <div className="bg-surface border border-border rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Fecha</th>
              <th className="px-4 py-2.5 font-medium">Carta</th>
              <th className="px-4 py-2.5 font-medium">Comprador</th>
              <th className="px-4 py-2.5 font-medium">Precio</th>
              <th className="px-4 py-2.5 font-medium">Cobrado</th>
              <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {ventas.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-ink-muted">
                  Todavía no anotaste ventas de cartas de regalo.
                </td>
              </tr>
            )}
            {ventas.flatMap((s) =>
              filasDe(s).map((f) => {
                const comprador = s.customer?.name ?? s.buyerName ?? "Sin comprador anotado";
                return (
                  <tr key={f.key} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5 whitespace-nowrap">{fechaCorta(s.date)}</td>
                    <td className="px-4 py-2.5">
                      <div>{f.titulo}</div>
                      <div className="text-xs text-ink-muted">{f.detalle}</div>
                    </td>
                    <td className="px-4 py-2.5">{comprador}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{conMoneda(f.acordado, s.currency)}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {esPendiente(s) ? (
                        <span className="text-xs text-gold-dark">⏳ a cobrar</span>
                      ) : (
                        <span className="text-positive">US$ {montoExacto(f.cobradoUsd)}</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-2">
                        {esPendiente(s) && (
                          <button
                            onClick={() => onCobrar({ saleId: s.id, card: f.titulo, buyer: comprador })}
                            className="text-xs border border-positive/40 text-positive rounded-md px-2 py-1 hover:bg-positive-soft"
                          >
                            Me pagó
                          </button>
                        )}
                        <button
                          onClick={() => onAnular(s.id)}
                          className="text-xs text-ink-muted hover:text-negative"
                          title="Anular la venta: la carta queda disponible en Inventario (desde ahí la podés editar o borrar)"
                        >
                          Anular
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

/**
 * El pedido completo de un cliente: qué cartas tiene reservadas, a cuánto cada
 * una y cuánto suma. Desde acá se le avisa por WhatsApp, se registra el pago de
 * cada venta o se anula.
 */
function DetalleCliente({
  grupo,
  tasaDe,
  onClose,
  onCobrar,
  onAnular,
  onAvisar,
  onCobrarTodo,
}: {
  grupo: GrupoCliente;
  tasaDe: (moneda: Currency) => number | null;
  onClose: () => void;
  onCobrar: (sale: SaleRow, fila: Fila) => void;
  onAnular: (saleId: string) => void;
  onAvisar: () => void;
  onCobrarTodo: () => void;
}) {
  const telefono = telefonoWhatsapp(grupo.contacto);

  return (
    <Modal title={`Pedido de ${grupo.nombre}`} onClose={onClose} wide>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted mb-3">
        <span>{grupo.contacto ?? "sin contacto"}</span>
        <span>
          {grupo.cartas} carta(s) en {grupo.ventas.length} venta(s)
        </span>
        <span>
          Esperando desde {fechaCorta(grupo.desde)}
        </span>
        {grupo.blocked && (
          <span className="bg-negative-soft text-negative px-1.5 py-0.5 rounded">bloqueado</span>
        )}
      </div>

      <div className="space-y-3">
        {grupo.ventas.map((s) => {
          const filas = filasDe(s);
          const total = filas.reduce((a, f) => a + f.acordado, 0);
          return (
            <div key={s.id} className="border border-border rounded-lg overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-paper px-3 py-2 border-b border-border">
                <span className="text-xs text-ink-muted">
                  Venta del {fechaCorta(s.date)} ·{" "}
                  {conMoneda(total, s.currency)}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onCobrar(s, filas[0])}
                    className="text-xs border border-positive/40 text-positive rounded-md px-2 py-1 hover:bg-positive-soft"
                  >
                    Marcar pagado
                  </button>
                  <button
                    onClick={() => onAnular(s.id)}
                    className="text-xs border border-border text-ink-muted rounded-md px-2 py-1 hover:border-negative/40 hover:text-negative"
                    title="Anular esta venta"
                  >
                    Anular
                  </button>
                </div>
              </div>
              <table className="w-full text-sm">
                <tbody>
                  {filas.map((f) => (
                    <tr key={f.key} className="border-b border-border last:border-0">
                      <td className="px-3 py-2">
                        <div>{f.titulo}</div>
                        <div className="text-xs text-ink-muted">{f.detalle}</div>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap align-top">
                        <div>{conMoneda(f.acordado, s.currency)}</div>
                        {s.currency !== "USD" && (
                          <div className="text-xs text-ink-muted">
                            {tasaDe(s.currency)
                              ? `≈ US$ ${montoCorto(f.acordado / tasaDe(s.currency)!)}`
                              : `falta tasa ${s.currency}`}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border mt-4 pt-3">
        <span className="font-medium">
          Total: {grupo.totales.map(([moneda, monto]) => conMoneda(monto, moneda)).join(" + ")}
        </span>
        <div className="flex items-center gap-2">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cerrar
          </button>
          <button
            onClick={onCobrarTodo}
            className="text-sm px-4 py-2 rounded-md border border-positive/40 text-positive font-medium hover:bg-positive-soft"
          >
            Todo pagado
          </button>
          <button
            onClick={onAvisar}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft"
            title={
              telefono
                ? "Arma el listado y lo abre en WhatsApp"
                : "Arma el listado; vas a tener que escribir el teléfono"
            }
          >
            Avisar por WhatsApp
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * "Me pagó todo": cobra juntas todas las ventas pendientes de un cliente, cada
 * una por lo acordado. Las que se acordaron en pesos pasan a USD con la
 * cotización de la página (dólar blue venta de dolarhoy).
 */
function CobrarTodo({
  grupo,
  tasaDe,
  onClose,
  onDone,
}: {
  grupo: GrupoCliente;
  tasaDe: (moneda: Currency) => number | null;
  onClose: () => void;
  onDone: (cobradas: number) => void;
}) {
  const [paidDate, setPaidDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pagos = grupo.ventas.map((s) => {
    const acordado = s.items.reduce((a, i) => a + Number(i.unitPriceOriginal) * i.quantity, 0);
    const tasa = tasaDe(s.currency);
    const usd = s.currency === "USD" ? acordado : tasa ? pesosAUsd(acordado, tasa) : null;
    return { sale: s, titulo: filasDe(s).map((f) => f.titulo).join(", "), acordado, usd };
  });
  const sinLlegar = grupo.ventas.flatMap((s) => s.sinLlegar ?? []);
  const faltaTasa = pagos.some((p) => p.usd == null);
  const totalUsd = Math.round(pagos.reduce((a, p) => a + (p.usd ?? 0), 0) * 1000) / 1000;
  const tasaArs = tasaDe("ARS");

  async function confirmar() {
    setSaving(true);
    setErr(null);
    try {
      const r = await api.post<{ cobradas: number }>("/sales/pay-batch", {
        pagos: pagos.map((p) => ({ saleId: p.sale.id, amountUsd: p.usd })),
        paidDate,
        marcarLlegada: sinLlegar.length > 0,
      });
      onDone(r.cobradas);
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  return (
    <Modal title={`Todo pagado · ${grupo.nombre}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          Se cobran juntas sus <b>{pagos.length} venta(s)</b> pendientes, cada una por lo acordado. Lo que fue en pesos
          se pasa a USD.
        </p>
        <ul className="border border-border rounded-md divide-y divide-border max-h-64 overflow-y-auto text-sm">
          {pagos.map((p) => (
            <li key={p.sale.id} className="px-3 py-2 flex items-start justify-between gap-3">
              <span className="min-w-0 truncate" title={p.titulo}>
                {p.titulo}
              </span>
              <span className="text-right whitespace-nowrap">
                <span>{conMoneda(p.acordado, p.sale.currency)}</span>
                {p.sale.currency !== "USD" && (
                  <span className="block text-xs text-ink-muted">
                    {p.usd != null ? `≈ US$ ${montoExacto(p.usd)}` : `falta tasa ${p.sale.currency}`}
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div>
              Total: <b>US$ {montoExacto(totalUsd)}</b>
            </div>
            {tasaArs && pagos.some((p) => p.sale.currency === "ARS") && (
              <div className="text-xs text-ink-muted">1 USD = $ {tasaArs.toLocaleString("es-AR")} · dólar blue venta</div>
            )}
          </div>
          <input
            type="date"
            value={paidDate}
            onChange={(e) => setPaidDate(e.target.value)}
            aria-label="Fecha del pago"
            className="border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40"
          />
        </div>
        <AvisoSinLlegar nombres={sinLlegar} />
        {faltaTasa && <p className="text-negative text-sm">Falta la cotización del dólar para pasar los pesos a USD.</p>}
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cancelar
          </button>
          <button
            onClick={confirmar}
            disabled={saving || faltaTasa}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving ? "Guardando..." : sinLlegar.length > 0 ? "Ya llegó todo: marcar y cobrar" : "Confirmar pago"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * Carga/actualiza la tasa de una moneda ("1 USD = X"). Queda historizada en el
 * backend, así que la misma tasa se usa después en el resto de la página.
 */
function TasaInput({
  currency,
  value,
  onSaved,
}: {
  currency: Currency;
  value: number | null;
  onSaved: (unitsPerUsd: number) => void;
}) {
  // El padre remonta este componente cuando cambia la tasa guardada (key),
  // así el input arranca con el valor vigente sin sincronizarlo a mano.
  const [input, setInput] = useState(value != null ? String(value) : "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function guardar() {
    const units = Number(input);
    if (!units || units <= 0) return setErr("Poné un número mayor a 0");
    setSaving(true);
    setErr(null);
    try {
      await api.post("/exchange-rate", { from: currency, unitsPerUsd: units });
      onSaved(units);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  const sinCambios = input.trim() === "" || Number(input) === value;

  return (
    <span className="flex items-center gap-1.5">
      <span>1 USD =</span>
      <input
        type="number"
        step="0.0001"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        placeholder={value == null ? "cargar" : undefined}
        className={`w-24 border rounded-md px-2 py-1 text-xs bg-surface focus:outline-none focus:ring-2 focus:ring-gold/40 ${
          value == null ? "border-negative/40" : "border-border"
        }`}
      />
      <span>{currency}</span>
      <button
        type="button"
        onClick={guardar}
        disabled={saving || sinCambios}
        className="text-gold-dark border border-gold-soft rounded-md px-2 py-1 hover:bg-gold-soft/40 disabled:opacity-40"
      >
        {saving ? "..." : "Guardar"}
      </button>
      {err && <span className="text-negative">{err}</span>}
    </span>
  );
}

function Tab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`text-sm px-3 py-1.5 rounded-md border transition-colors ${
        active
          ? "bg-ink text-white border-ink font-medium"
          : "bg-surface text-ink-muted border-border hover:border-ink/40"
      }`}
    >
      {children}
    </button>
  );
}

// En la tabla de detalle los montos van siempre con 2 decimales, para que los
// puntos queden en columna (montoCorto saca el ".00" y desalinea).
const dosDecimales = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

const margen = (gananciaUsd: number, cobradoUsd: number) =>
  cobradoUsd > 0 ? `${((gananciaUsd / cobradoUsd) * 100).toFixed(1)}%` : "—";

/**
 * El detalle de las ventas cobradas de un cliente (al desplegar su renglón en
 * Concretadas): una sola tabla, con una fila por venta (una carta suelta o un
 * lote entero), para que los montos queden en columna y se puedan comparar.
 */
function VentasCobradas({ ventas, onAnular }: { ventas: SaleRow[]; onAnular: (saleId: string) => void }) {
  const filas = ventas.flatMap((s) => filasDe(s).map((f) => ({ s, f })));
  const total = filas.reduce(
    (a, { f }) => ({
      costoUsd: a.costoUsd + f.costoUsd,
      cobradoUsd: a.cobradoUsd + f.cobradoUsd,
      gananciaUsd: a.gananciaUsd + f.gananciaUsd,
    }),
    { costoUsd: 0, cobradoUsd: 0, gananciaUsd: 0 }
  );
  const num = "px-3 py-2 text-right whitespace-nowrap tabular-nums";
  const colorGanancia = (n: number) => (n >= 0 ? "text-positive" : "text-negative");

  return (
    <div className="border border-border rounded-lg overflow-x-auto bg-surface">
      <table className="w-full text-sm">
        <thead className="bg-paper border-b border-border text-xs text-ink-muted">
          <tr>
            <th className="px-3 py-2 text-left font-medium">Fecha</th>
            <th className="px-3 py-2 text-left font-medium">Carta</th>
            <th className="px-3 py-2 text-right font-medium" title="Lo que costó: compra + envío repartido">
              Costo
            </th>
            <th className="px-3 py-2 text-right font-medium">Cobrado</th>
            <th className="px-3 py-2 text-right font-medium">Ganancia</th>
            <th className="px-3 py-2 text-right font-medium">Margen</th>
            <th className="px-3 py-2 w-px"></th>
          </tr>
        </thead>
        <tbody>
          {filas.map(({ s, f }) => (
            <tr key={f.key} className="border-b border-border last:border-0 align-top">
              <td className="px-3 py-2 whitespace-nowrap">
                <div>{fechaCorta(s.date)}</div>
                <div className="text-xs text-ink-muted">{CHANNEL_LABEL[s.channel] ?? s.channel}</div>
              </td>
              <td className="px-3 py-2">
                <div>{f.titulo}</div>
                <div className="text-xs text-ink-muted truncate max-w-xs" title={f.detalle}>
                  {f.detalle}
                </div>
              </td>
              <td className={`${num} text-ink-muted`}>US$ {dosDecimales(f.costoUsd)}</td>
              <td className={num}>US$ {dosDecimales(f.cobradoUsd)}</td>
              <td className={`${num} ${colorGanancia(f.gananciaUsd)}`}>US$ {dosDecimales(f.gananciaUsd)}</td>
              <td className={`${num} ${colorGanancia(f.gananciaUsd)}`}>{margen(f.gananciaUsd, f.cobradoUsd)}</td>
              <td className="px-3 py-2 text-right">
                {f.acciones && (
                  <button
                    onClick={() => onAnular(s.id)}
                    className="text-xs text-ink-muted hover:text-negative"
                    title="Anular esta venta: la carta vuelve a estar disponible"
                  >
                    Anular
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
        {filas.length > 1 && (
          <tfoot className="bg-paper border-t border-border font-medium">
            <tr>
              <td className="px-3 py-2" colSpan={2}>
                Total
              </td>
              <td className={`${num} text-ink-muted`}>US$ {dosDecimales(total.costoUsd)}</td>
              <td className={num}>US$ {dosDecimales(total.cobradoUsd)}</td>
              <td className={`${num} ${colorGanancia(total.gananciaUsd)}`}>US$ {dosDecimales(total.gananciaUsd)}</td>
              <td className={`${num} ${colorGanancia(total.gananciaUsd)}`}>
                {margen(total.gananciaUsd, total.cobradoUsd)}
              </td>
              <td></td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
