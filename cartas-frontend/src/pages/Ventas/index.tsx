import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Paginacion } from "../../components/Paginacion";
import { usePaginacion } from "../../usePaginacion";
import { api } from "../../api/client";
import { traerTasa } from "../../api/tasas";
import { useAviso } from "../../useAviso";
import type { Currency } from "../../api/types";
import { TopBar } from "../../components/TopBar";
import { enMoneda, montoCompleto, fechaCorta, montoCorto, porcentaje, tasaCorta } from "../../format";
import { PayModal } from "../../components/PayModal";
import { VenderRegaloModal } from "../../components/VenderRegaloModal";
import { AvisoModal } from "../../components/AvisoModal";
import { MONEDAS_CONVERTIBLES } from "./constantes";
import type { SaleRow, PaginaConcretadas, GrupoCliente, Vista } from "./tipos";
import { esPendiente, claveCliente, lineasDeAviso } from "./filas";
import { VentasDeRegalos } from "./components/VentasDeRegalos";
import { DetalleCliente } from "./components/DetalleCliente";
import { CobrarTodo } from "./components/CobrarTodo";
import { TasaInput } from "./components/TasaInput";
import { Tab } from "./components/Tab";
import { VentasCobradas } from "./components/VentasCobradas";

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
                1 USD = <span className="text-ink font-medium">${montoCompleto(tasas[moneda] ?? 0)}</span> {moneda} ·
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
                avisar(`Tasa guardada: 1 USD = ${tasaCorta(v)} ${moneda}`);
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
          <table className="tabla-tarjetas w-full text-sm">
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
                  <td className="tt-titulo px-4 py-2.5">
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
                  <td data-label="Cartas" className="px-4 py-2.5 whitespace-nowrap">
                    <div>{g.cartas}</div>
                    {g.ventas.length > 1 && (
                      <div className="text-xs text-ink-muted">en {g.ventas.length} ventas</div>
                    )}
                  </td>
                  <td data-label="Total a cobrar" className="px-4 py-2.5 whitespace-nowrap">
                    {g.totales.map(([moneda, monto]) => (
                      <div key={moneda}>
                        <span>{enMoneda(monto, moneda)}</span>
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
                  <td data-label="Esperando desde" className="px-4 py-2.5 whitespace-nowrap">
                    {fechaCorta(g.desde)}
                  </td>
                  <td className="tt-acciones px-4 py-2.5 text-right whitespace-nowrap">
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
                        .map(([cur, total]) => enMoneda(total, cur))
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
            <table className="tabla-tarjetas w-full text-sm">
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
                        <td className="tt-titulo px-4 py-2.5">
                          <div>{g.nombre}</div>
                          <div className="text-xs text-ink-muted">{g.contacto ?? "sin contacto"}</div>
                        </td>
                        <td data-label="Ventas" className="px-4 py-2.5 whitespace-nowrap">
                          <div>{g.cantidadVentas}</div>
                          <div className="text-xs text-ink-muted">{g.cartas} carta(s)</div>
                        </td>
                        <td data-label="Cobrado" className="px-4 py-2.5 whitespace-nowrap tabular-nums">US$ {montoCorto(g.cobradoUsd)}</td>
                        <td
                          data-label="Ganancia"
                          className={`px-4 py-2.5 whitespace-nowrap ${g.gananciaUsd >= 0 ? "text-positive" : "text-negative"}`}
                        >
                          US$ {montoCorto(g.gananciaUsd)}
                          <div className="text-xs text-ink-muted">
                            {porcentaje(g.cobradoUsd > 0 ? (g.gananciaUsd / g.cobradoUsd) * 100 : 0)} de margen
                          </div>
                        </td>
                        <td data-label="Última venta" className="px-4 py-2.5 whitespace-nowrap">{fechaCorta(g.ultimaVenta)}</td>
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
          deDolarhoy={deDolarhoy.ARS ?? false}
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
