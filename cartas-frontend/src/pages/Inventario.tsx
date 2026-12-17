import { Fragment, memo, useEffect, useRef, useState, type RefObject } from "react";
import { api } from "../api/client";
import { useAviso } from "../useAviso";
import { CARD_CATEGORIES } from "../api/types";
import type {
  Customer,
  Product,
  ProductSaleItem,
  ProductStatus,
  ProductType,
  WishMatch,
} from "../api/types";
import { TopBar } from "../components/TopBar";
import { BotonDetalles } from "../components/BotonDetalles";
import { ComboBox } from "../components/ComboBox";
import { Filtro } from "../components/Filtro";
import { claseFiltro } from "../claseFiltro";
import { SellModal } from "../components/SellModal";
import { accionDeVenta, VenderVariasModal } from "../components/VenderVariasModal";
import { PayModal } from "../components/PayModal";
import { ExportSheetsModal } from "../components/ExportSheetsModal";
import { VenderLoteModal } from "../components/VenderLoteModal";
import { PrecioModal, type Precio } from "../components/PrecioModal";
import { traerTasa } from "../api/tasas";
import { EditarCartaModal } from "./Compras/components/EditarCartaModal";
import { Paginacion } from "../components/Paginacion";
import { usePaginacion, type Paginado } from "../usePaginacion";
import { montoExacto, CURRENCY_SYMBOL, fechaCorta, montoCorto, enPesos } from "../format";
import { Link, useSearchParams } from "react-router-dom";

const STATUS_LABEL: Record<ProductStatus, string> = {
  EN_TRANSITO_DEPOSITO: "En tránsito al depósito",
  EN_DEPOSITO: "En depósito",
  EN_TRANSITO_ARGENTINA: "En tránsito a Argentina",
  EN_ARGENTINA: "En Argentina",
  DISPONIBLE: "Disponible",
  RESERVADO: "Reservado",
  VENDIDO: "Vendido",
};

interface Facets {
  meses: string[];
  player: string[];
  set: string[];
  insertName: string[];
  parallel: string[];
}


// La venta activa de una carta: la reserva pendiente, o la venta cobrada.
const ventaDe = (p: Product) => p.saleItems?.[0];
const esPendiente = (v: ProductSaleItem) => v.sale.status === "PENDIENTE";
const sumar = (vs: ProductSaleItem[]) => vs.reduce((a, v) => a + (v.quantity ?? 1), 0);

/**
 * Unidades de un producto. `quantity` es lo que queda en inventario (ya sin lo
 * cobrado); de eso, lo reservado en ventas pendientes todavía no se puede
 * volver a vender. Una carta tiene 1 en total; un producto con stock (ej: 40
 * carpetas) tiene más y se vende de a una o de a varias.
 */
function unidadesDe(p: Product) {
  const ventas = p.saleItems ?? [];
  const reservadas = sumar(ventas.filter(esPendiente));
  const vendidas = sumar(ventas.filter((v) => !esPendiente(v)));
  return {
    total: p.quantity + vendidas,
    disponibles: Math.max(p.quantity - reservadas, 0),
    reservadas,
    vendidas,
  };
}
const esConStock = (p: Product) => unidadesDe(p).total > 1;

/**
 * Un lote (sin desarmar) en Inventario: una sola fila con el título del lote y
 * cómo están sus cartas; las cartas se piden al desplegarlo.
 */
interface FilaLote {
  tipo: "lote";
  purchaseId: string;
  lotName: string;
  seller: { name: string } | null;
  date: string;
  cartas: number; // las que coinciden con los filtros
  cartasDelLote: number; // todas las cargadas
  compradas: number | null;
  porCargar: number | null; // las que faltan cargar en Compras
  estados: Partial<Record<ProductStatus, number>>;
  disponibles: number;
  costoUsd: number;
  // Las cartas de todo el lote sin ninguna venta (las que se van con «Vender
  // lote»), sin importar los filtros, y lo que costaron.
  libres: number;
  libresSinLlegar: number; // de las libres, las que no están disponibles
  costoLibresUsd: number;
  // Precio anotado para vender el lote entero.
  precio: Precio | null;
  // Vendidas entre las que coinciden, y cuántas de ellas no se están mostrando.
  vendidas: number;
  ocultas: number;
  envio: Product["envio"];
  barco: Product["barco"];
}
type FilaInventario = Product | FilaLote;
const esLote = (f: FilaInventario): f is FilaLote => "tipo" in f && f.tipo === "lote";
const sePuedeVender = (p: Product) => unidadesDe(p).disponibles > 0;
// Solo se vende lo que está disponible; lo que todavía no llegó se reserva.
const seReserva = (p: Product) => p.status !== "DISPONIBLE";
const AVISO_RESERVA =
  "Todavía no figura como llegada: se anota como reserva. La llegada se marca en Gastos → Llegadas";

export function Inventario() {
  // Solo la página que se ve; `total` es cuántos hay con los filtros puestos.
  // Cada fila es una carta suelta o un lote entero.
  const [products, setProducts] = useState<FilaInventario[]>([]);
  const [total, setTotal] = useState(0);
  const [totalProductos, setTotalProductos] = useState(0);
  // Lotes desplegados y sus cartas (con los mismos filtros puestos).
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [cartasDeLote, setCartasDeLote] = useState<Map<string, Product[]>>(new Map());
  const [search, setSearch] = useState("");
  const [type, setType] = useState<ProductType | "">("");
  const [status, setStatus] = useState<ProductStatus | "">("");
  const [player, setPlayer] = useState("");
  const [sport, setSport] = useState("");
  const [set, setSet] = useState("");
  const [insertName, setInsertName] = useState("");
  const [parallel, setParallel] = useState("");
  const [facets, setFacets] = useState<Facets>({ meses: [], player: [], set: [], insertName: [], parallel: [] });
  const [mes, setMes] = useState(""); // mes de compra, "YYYY-MM"
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sellFor, setSellFor] = useState<{ productId: string; card: string; disponibles: number; precio: Precio | null; reservar: boolean } | null>(null);
  const [anotandoPrecio, setAnotandoPrecio] = useState<Product | null>(null);
  const [precioLote, setPrecioLote] = useState<FilaLote | null>(null); // lote al que se le anota el precio
  // Pesos por dólar de hoy, para mostrar lo que valen en pesos los precios en USD.
  const [tasa, setTasa] = useState<number | null>(null); // carta a la que se le anota el precio
  const [payFor, setPayFor] = useState<{ saleId: string; buyer: string; card: string } | null>(null);
  // Cartas elegidas para vender juntas. Se guardan enteras para que la selección
  // siga en pie aunque un filtro las saque de la tabla.
  const [seleccion, setSeleccion] = useState<Map<string, Product>>(new Map());
  const [vendiendoVarias, setVendiendoVarias] = useState(false);
  const [venderLote, setVenderLote] = useState<FilaLote | null>(null);
  const [editando, setEditando] = useState<string | null>(null); // id de la carta
  const [flash, avisar] = useAviso();
  const [exportando, setExportando] = useState(false);
  // Quién busca cada carta (lista de deseos de Clientes).
  const [buscadaPor, setBuscadaPor] = useState<Map<string, string[]>>(new Map());

  // Cada carga lleva su número: si mientras tanto se cambió un filtro, la
  // respuesta vieja que llega tarde no pisa a la nueva.
  const ultimaCarga = useRef(0);

  // Las vendidas no se muestran salvo que se pida. La elección va en la URL,
  // como la página.
  const [urlParams, setUrlParams] = useSearchParams();
  const mostrarVendidas = urlParams.get("vendidas") === "1";
  const setMostrarVendidas = (ver: boolean) =>
    setUrlParams((prev) => {
      const p = new URLSearchParams(prev);
      if (ver) p.set("vendidas", "1");
      else p.delete("vendidas");
      return p;
    });
  // Cuántas de las que coinciden con los filtros están vendidas.
  const [vendidas, setVendidas] = useState(0);

  const filtros = { search, type, status, mes, player, sport, set, insertName, parallel, mostrarVendidas };
  const pag = usePaginacion(JSON.stringify(filtros));

  function paramsDeFiltros() {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (type) params.set("type", type);
    if (status) params.set("status", status);
    if (mes) params.set("mes", mes);
    if (player) params.set("player", player);
    if (sport) params.set("sport", sport);
    if (set) params.set("set", set);
    if (insertName) params.set("insertName", insertName);
    if (parallel) params.set("parallel", parallel);
    if (!mostrarVendidas) params.set("ocultarVendidas", "true");
    return params;
  }

  // Una carta que ya se vendió mientras tanto deja de estar elegida.
  function sacarDeLaSeleccion(lista: Product[]) {
    const yaNoSeVende = lista.filter((p) => !sePuedeVender(p));
    setSeleccion((sel) => {
      if (!yaNoSeVende.some((p) => sel.has(p.id))) return sel;
      const nueva = new Map(sel);
      for (const p of yaNoSeVende) nueva.delete(p.id);
      return nueva;
    });
  }

  // Las cartas de un lote, con los filtros puestos (si se busca "Messi", solo
  // los Messi del lote).
  function cargarLote(purchaseId: string) {
    const params = paramsDeFiltros();
    params.set("lote", purchaseId);
    api
      .get<Product[]>(`/products?${params}`)
      .then((lista) => {
        setCartasDeLote((m) => new Map(m).set(purchaseId, lista));
        sacarDeLaSeleccion(lista);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar las cartas del lote."));
  }

  function alternarLote(purchaseId: string) {
    const abrir = !abiertos.has(purchaseId);
    setAbiertos((a) => {
      const nuevo = new Set(a);
      if (abrir) nuevo.add(purchaseId);
      else nuevo.delete(purchaseId);
      return nuevo;
    });
    if (abrir) cargarLote(purchaseId);
  }

  function load() {
    const nro = ++ultimaCarga.current;
    const params = paramsDeFiltros();
    for (const [k, v] of new URLSearchParams(pag.query)) params.set(k, v);
    params.set("agruparLotes", "true");
    setLoading(true);
    setError(null);
    api
      .get<Paginado<FilaInventario> & { totalProductos: number; vendidas: number }>(`/products?${params.toString()}`)
      .then((r) => {
        if (nro !== ultimaCarga.current) return;
        const lista = r.items;
        setProducts(lista);
        setTotal(r.total);
        setTotalProductos(r.totalProductos);
        setVendidas(r.vendidas);
        pag.sincronizar(r);
        sacarDeLaSeleccion(lista.filter((f): f is Product => !esLote(f)));
        // Los lotes que siguen abiertos se vuelven a pedir (con los filtros nuevos).
        const lotes = new Set(lista.filter(esLote).map((l) => l.purchaseId));
        const siguen = [...abiertos].filter((id) => lotes.has(id));
        // Mientras llegan, se siguen viendo las cartas de antes (sin parpadeo).
        setAbiertos(new Set(siguen));
        for (const id of siguen) cargarLote(id);
      })
      .catch((err) => {
        if (nro === ultimaCarga.current) setError(err instanceof Error ? err.message : "No se pudo cargar el inventario.");
      })
      .finally(() => {
        if (nro === ultimaCarga.current) setLoading(false);
      });
  }

  useEffect(() => {
    loadFacets();
    loadCustomers();
    api
      .get<WishMatch[]>("/wishes/matches")
      .then((matches) => {
        const porCarta = new Map<string, string[]>();
        for (const m of matches) {
          for (const p of m.products) {
            const nombres = porCarta.get(p.id) ?? [];
            if (!nombres.includes(m.customer.name)) nombres.push(m.customer.name);
            porCarta.set(p.id, nombres);
          }
        }
        setBuscadaPor(porCarta);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    traerTasa("ARS")
      .then((t) => setTasa(t.unidadesPorDolar))
      .catch(() => undefined);
  }, []);

  function loadFacets() {
    api.get<Facets>("/products/facets").catch(() => undefined).then((f) => f && setFacets(f));
  }

  function loadCustomers() {
    api.get<Customer[]>("/customers").then(setCustomers).catch(() => undefined);
  }

  function alternarSeleccion(p: Product) {
    setSeleccion((sel) => {
      const nueva = new Map(sel);
      if (!nueva.delete(p.id)) nueva.set(p.id, p);
      return nueva;
    });
  }

  // «Elegir todas» elige solo las de la página que se ve; las elegidas en
  // otras páginas siguen elegidas.
  const cartasVisibles: Product[] = products.flatMap((f) =>
    esLote(f) ? (abiertos.has(f.purchaseId) ? (cartasDeLote.get(f.purchaseId) ?? []) : []) : [f]
  );
  const vendiblesVisibles = cartasVisibles.filter(sePuedeVender);
  const todasElegidas = vendiblesVisibles.length > 0 && vendiblesVisibles.every((p) => seleccion.has(p.id));

  const enPagina = new Set(cartasVisibles.map((p) => p.id));
  const fueraDePagina = [...seleccion.keys()].filter((id) => !enPagina.has(id)).length;

  function alternarTodas() {
    setSeleccion((sel) => {
      const nueva = new Map(sel);
      for (const p of vendiblesVisibles) {
        if (todasElegidas) nueva.delete(p.id);
        else nueva.set(p.id, p);
      }
      return nueva;
    });
  }


  async function cancelarVenta(saleId: string) {
    setError(null);
    if (!confirm("¿Cancelar esta venta? La carta vuelve a estar disponible.")) return;
    try {
      await api.del(`/sales/${saleId}`);
      load();
      avisar("Venta cancelada");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cancelar la venta.");
    }
  }

  // Mientras se tipea en un campo de texto se espera un poco (debounce);
  // cambiar de página o elegir de una lista carga enseguida.
  const escrito = JSON.stringify([search, player, set, insertName, parallel]);
  const escritoPrevio = useRef(escrito);
  useEffect(() => {
    const tipeando = escritoPrevio.current !== escrito;
    escritoPrevio.current = escrito;
    const t = setTimeout(load, tipeando ? 250 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, type, status, mes, player, sport, set, insertName, parallel, mostrarVendidas, pag.page, pag.pageSize]);

  // Las filas reciben siempre esta misma referencia, así tipear o elegir una
  // carta solo vuelve a dibujar la fila que cambió y no toda la tabla.
  const acciones = useRef<AccionesFila>(null!);
  acciones.current = {
    alternarSeleccion,
    cancelarVenta,
    marcarDetalles: (id, hasDetails) => {
      setProducts((ps) => ps.map((x) => (!esLote(x) && x.id === id ? { ...x, hasDetails } : x)));
      setCartasDeLote((m) => {
        const nueva = new Map(m);
        for (const [lote, cartas] of m) nueva.set(lote, cartas.map((x) => (x.id === id ? { ...x, hasDetails } : x)));
        return nueva;
      });
    },
    setError,
    setSellFor,
    setPayFor,
    editar: setEditando,
    anotarPrecio: setAnotandoPrecio,
  };

  const limpiarFiltros = () => {
    setSearch("");
    setType("");
    setStatus("");
    setMes("");
    setPlayer("");
    setSport("");
    setSet("");
    setInsertName("");
    setParallel("");
  };
  const hayFiltros = !!(search || type || status || mes || player || sport || set || insertName || parallel);

  // Alinea estado y cantidad de las cartas con lo cargado en Compras (para
  // datos viejos; lo nuevo ya se sincroniza solo).
  async function sincronizar() {
    setSyncing(true);
    setError(null);
    setSyncMsg(null);
    try {
      const r = await api.post<{ revisados: number; actualizados: number; eliminados: number }>("/products/sync", {});
      const partes = [
        r.actualizados > 0 && `se actualizaron ${r.actualizados} de ${r.revisados} cartas`,
        r.eliminados > 0 && `se quitaron ${r.eliminados} cartas cuya compra ya no existe`,
      ].filter(Boolean);
      setSyncMsg(partes.length ? `Listo: ${partes.join(" y ")}.` : "Todo al día: el inventario ya coincidía con Compras.");
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo sincronizar con Compras.");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div>
      <TopBar
        title="Inventario"
        subtitle={
          // Mientras carga no se dice "0 productos": parecia que el inventario
          // estaba vacio hasta que llegaba la respuesta.
          loading
            ? "Cargando..."
            : `${totalProductos} productos · tocá ✎ para editar una carta`
        }
        action={
          <div className="flex flex-wrap gap-2">
            <button
              onClick={sincronizar}
              disabled={syncing}
              className="text-sm border border-border rounded-md px-3 py-2 bg-surface hover:bg-paper disabled:opacity-50"
              title="Recalcula estado y cantidad de cada carta según Compras"
            >
              {syncing ? "Sincronizando..." : "↻ Sincronizar con Compras"}
            </button>
            <button
              onClick={() => setExportando(true)}
              className="text-sm border border-border rounded-md px-3 py-2 bg-surface hover:bg-paper"
            >
              Exportar a Google Sheets
            </button>
          </div>
        }
      />

      <div className="bg-surface border border-border rounded-lg p-3 sm:p-4 mb-4">
        <div className="relative mb-3">
          <svg
            viewBox="0 0 24 24"
            className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-muted pointer-events-none"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden
          >
            <path d="M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4" />
          </svg>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por varios datos a la vez: lautaro national treasure, messi prizm silver..."
            aria-label="Buscar"
            className={`${claseFiltro(!!search)} !pl-9`}
          />
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-2.5">
          <Filtro nombre="Jugador">
            <ComboBox value={player} onChange={setPlayer} options={facets.player} placeholder="Todos" className={claseFiltro(!!player)} />
          </Filtro>
          <Filtro nombre="Categoría">
            <select value={sport} onChange={(e) => setSport(e.target.value)} className={claseFiltro(!!sport)}>
              <option value="">Todas</option>
              {CARD_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Filtro>
          <Filtro nombre="Colección">
            <ComboBox value={set} onChange={setSet} options={facets.set} placeholder="Todas" className={claseFiltro(!!set)} />
          </Filtro>
          <Filtro nombre="Insert">
            <ComboBox value={insertName} onChange={setInsertName} options={facets.insertName} placeholder="Todos" className={claseFiltro(!!insertName)} />
          </Filtro>
          <Filtro nombre="Paralela">
            <ComboBox value={parallel} onChange={setParallel} options={facets.parallel} placeholder="Todas" className={claseFiltro(!!parallel)} />
          </Filtro>
          <Filtro nombre="Tipo">
            <select value={type} onChange={(e) => setType(e.target.value as ProductType | "")} className={claseFiltro(!!type)}>
              <option value="">Todos</option>
              <option value="CARTA">Cartas</option>
              <option value="ACCESORIO">Accesorios</option>
              <option value="GENERAL">General</option>
            </select>
          </Filtro>
          <Filtro nombre="Estado">
            <select value={status} onChange={(e) => setStatus(e.target.value as ProductStatus | "")} className={claseFiltro(!!status)}>
              <option value="">Todos</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Filtro>
          {/* Calendario de meses (como en Compras): no crece con los años. */}
          <Filtro
            nombre="Mes de compra"
            accion={
              mes && (
                <button type="button" onClick={() => setMes("")} className="text-gold-dark hover:underline whitespace-nowrap">
                  Ver todos
                </button>
              )
            }
          >
            <input
              type="month"
              value={mes}
              // Solo entre la primera compra y la última.
              min={facets.meses[facets.meses.length - 1]}
              max={facets.meses[0]}
              onChange={(e) => setMes(e.target.value)}
              aria-label="Mes de compra"
              className={`${claseFiltro(!!mes)} !px-2`}
            />
          </Filtro>
        </div>

        {(hayFiltros || (!status && (vendidas > 0 || mostrarVendidas))) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-3 pt-3 border-t border-border text-sm">
            {/* Con el filtro de estado se ven las que se pidan, así que no aplica. */}
            {!status && (vendidas > 0 || mostrarVendidas) && (
              <label className="flex items-center gap-2 text-ink-muted">
                <input type="checkbox" checked={mostrarVendidas} onChange={(e) => setMostrarVendidas(e.target.checked)} />
                Mostrar vendidas ({vendidas})
              </label>
            )}
            {!status && !mostrarVendidas && vendidas > 0 && hayFiltros && !loading && (
              <span className="text-xs text-gold-dark">
                {vendidas === 1 ? "Hay 1 vendida que coincide y está oculta." : `Hay ${vendidas} vendidas que coinciden y están ocultas.`}
              </span>
            )}
            {hayFiltros && (
              <button
                onClick={limpiarFiltros}
                className="ml-auto text-sm border border-border rounded-md px-3 py-1.5 hover:bg-paper"
                title="Saca la búsqueda y todos los filtros"
              >
                ✕ Limpiar filtros
              </button>
            )}
          </div>
        )}
      </div>

      {syncMsg && <p className="mb-4 text-sm text-positive">✓ {syncMsg}</p>}
      {flash && <p className="mb-4 text-sm text-positive">✓ {flash}</p>}

      {error && (
        <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {error}
        </div>
      )}

      {seleccion.size > 0 && (
        <div className="sticky top-2 z-10 mb-3 flex flex-wrap items-center gap-3 bg-ink text-white rounded-lg px-4 py-2.5 text-sm shadow-md">
          <span>
            {seleccion.size} carta(s) elegida(s)
            {seleccion.size > fueraDePagina && fueraDePagina > 0 && (
              <span className="text-white/60"> · {fueraDePagina} en otras páginas</span>
            )}
            {seleccion.size === fueraDePagina && <span className="text-white/60"> · en otras páginas</span>}
          </span>
          <button onClick={() => setSeleccion(new Map())} className="text-xs text-white/70 hover:text-white underline">
            Limpiar
          </button>
          <button
            onClick={() => setVendiendoVarias(true)}
            className="ml-auto text-xs font-medium bg-surface text-ink rounded-md px-3 py-1.5 hover:bg-paper"
          >
            {accionDeVenta([...seleccion.values()])} a un cliente
          </button>
        </div>
      )}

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
              <th className="pl-4 py-2.5 w-px">
                <input
                  type="checkbox"
                  checked={todasElegidas}
                  disabled={vendiblesVisibles.length === 0}
                  onChange={alternarTodas}
                  aria-label="Elegir todas las cartas disponibles de la tabla"
                  title="Elegir todas las cartas disponibles de la tabla"
                />
              </th>
              <th className="px-4 py-2.5 font-medium">Jugador</th>
              <th className="px-4 py-2.5 font-medium">Información</th>
              <th className="px-4 py-2.5 font-medium">Detalles</th>
              <th className="px-4 py-2.5 font-medium">Cantidad</th>
              <th className="px-4 py-2.5 font-medium">Estado</th>
              <th className="px-4 py-2.5 font-medium whitespace-nowrap">Costo</th>
              <th className="px-4 py-2.5 font-medium">Precio</th>
              <th className="px-4 py-2.5 font-medium">Venta</th>
              <th className="px-4 py-2.5 font-medium">Envío</th>
            </tr>
          </thead>
          <tbody>
            {products.map((f) =>
              esLote(f) ? (
                <Fragment key={f.purchaseId}>
                  <FilaDeLote
                    lote={f}
                    abierto={abiertos.has(f.purchaseId)}
                    hayFiltros={hayFiltros}
                    onAlternar={() => alternarLote(f.purchaseId)}
                    onVender={() => setVenderLote(f)}
                    onPrecio={() => setPrecioLote(f)}
                    tasa={tasa}
                  />
                  {abiertos.has(f.purchaseId) &&
                    (cartasDeLote.has(f.purchaseId) ? (
                      cartasDeLote.get(f.purchaseId)!.map((p) => (
                        <FilaProducto
                          key={p.id}
                          p={p}
                          elegida={seleccion.has(p.id)}
                          buscadores={buscadaPor.get(p.id)}
                          acciones={acciones}
                          tasa={tasa}
                          enLote
                        />
                      ))
                    ) : (
                      <tr className="border-b border-border">
                        <td colSpan={10} className="px-4 py-3 pl-12 text-xs text-ink-muted">
                          Cargando las cartas del lote...
                        </td>
                      </tr>
                    ))}
                </Fragment>
              ) : (
                <FilaProducto
                  key={f.id}
                  p={f}
                  elegida={seleccion.has(f.id)}
                  buscadores={buscadaPor.get(f.id)}
                  acciones={acciones}
                  tasa={tasa}
                />
              )
            )}
            {!loading && products.length === 0 && (
              <tr>
                <td colSpan={10} className="px-4 py-8 text-center text-ink-muted">
                  No hay productos que coincidan con la búsqueda.
                </td>
              </tr>
            )}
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

      {sellFor && (
        <SellModal
          card={sellFor.card}
          productId={sellFor.productId}
          disponibles={sellFor.disponibles}
          precio={sellFor.precio}
          reservar={sellFor.reservar}
          customers={customers}
          onClose={() => setSellFor(null)}
          onDone={() => {
            setSellFor(null);
            load();
            loadCustomers();
            avisar(sellFor.reservar ? "Reserva anotada: la cobrás cuando llegue" : "Venta anotada (pendiente de pago)");
          }}
        />
      )}

      {vendiendoVarias && (
        <VenderVariasModal
          cards={[...seleccion.values()]}
          customers={customers}
          onQuitar={(id) => {
            const nueva = new Map(seleccion);
            nueva.delete(id);
            setSeleccion(nueva);
            if (nueva.size === 0) setVendiendoVarias(false);
          }}
          onClose={() => setVendiendoVarias(false)}
          onDone={(cartas, comprador) => {
            setVendiendoVarias(false);
            setSeleccion(new Map());
            load();
            loadCustomers();
            avisar(`${cartas} carta(s) anotada(s) a ${comprador} (pendiente de pago)`);
          }}
        />
      )}

      {exportando && <ExportSheetsModal onClose={() => setExportando(false)} />}

      {anotandoPrecio && (
        <PrecioModal
          nombre={anotandoPrecio.player || anotandoPrecio.name}
          ruta={`/products/${anotandoPrecio.id}/price`}
          actual={precioDe(anotandoPrecio)}
          costoUsd={anotandoPrecio.costo ? Number(anotandoPrecio.costo.costoRealUnitarioUsd) : null}
          onClose={() => setAnotandoPrecio(null)}
          onDone={(precio) => {
            const id = anotandoPrecio.id;
            // Se actualiza la fila sin volver a pedir toda la lista.
            const poner = (x: Product): Product =>
              x.id === id ? { ...x, salePrice: precio?.amount ?? null, salePriceCurrency: precio?.currency ?? null } : x;
            setProducts((ps) => ps.map((f) => (esLote(f) ? f : poner(f))));
            setCartasDeLote((m) => new Map([...m].map(([lote, cartas]) => [lote, cartas.map(poner)])));
            setAnotandoPrecio(null);
            avisar(precio ? "Precio anotado" : "Precio quitado");
          }}
        />
      )}

      {precioLote && (
        <PrecioModal
          ruta={`/purchases/lots/${precioLote.purchaseId}/price`}
          nombre={precioLote.lotName}
          etiqueta="Precio del lote"
          actual={precioLote.precio}
          costoUsd={precioLote.costoLibresUsd}
          onClose={() => setPrecioLote(null)}
          onDone={(precio) => {
            const id = precioLote.purchaseId;
            setProducts((ps) => ps.map((f) => (esLote(f) && f.purchaseId === id ? { ...f, precio } : f)));
            setPrecioLote(null);
            avisar(precio ? "Precio del lote anotado" : "Precio del lote quitado");
          }}
        />
      )}

      {editando && (
        <EditarCartaModal
          productId={editando}
          onClose={() => setEditando(null)}
          onDone={(msg) => {
            setEditando(null);
            load();
            loadFacets();
            avisar(msg);
          }}
        />
      )}

      {venderLote && (
        <VenderLoteModal
          purchaseId={venderLote.purchaseId}
          nombre={venderLote.lotName}
          libres={venderLote.libres}
          yaVendidas={venderLote.cartasDelLote - venderLote.libres}
          sinLlegar={venderLote.libresSinLlegar}
          costoUsd={venderLote.costoLibresUsd}
          precio={venderLote.precio}
          onClose={() => setVenderLote(null)}
          onDone={(msg) => {
            setVenderLote(null);
            load();
            loadCustomers();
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
            avisar("Pago registrado: la venta quedó concretada");
          }}
        />
      )}
    </div>
  );
}

/** Costo de una unidad: compra + envío repartido (+ gastos propios de la carta). */
function CeldaCosto({ costo }: { costo: Product["costo"] }) {
  if (!costo || costo.costoRealUnitarioUsd <= 0) return <span className="text-xs text-ink-muted">—</span>;
  const partes = [`Compra US$ ${montoCorto(costo.compraUsd)}`, `envío US$ ${montoCorto(costo.envioUsd)}`];
  if (costo.gastosUsd > 0) partes.push(`otros gastos US$ ${montoCorto(costo.gastosUsd)}`);
  return (
    <span title={partes.join(" + ")}>
      US$ {montoCorto(costo.costoRealUnitarioUsd)}
      {costo.envioUsd <= 0 && <span className="block text-xs text-ink-muted">sin envío aún</span>}
    </span>
  );
}

interface AccionesFila {
  alternarSeleccion: (p: Product) => void;
  cancelarVenta: (saleId: string) => void;
  marcarDetalles: (productId: string, hasDetails: boolean) => void;
  setError: (msg: string) => void;
  setSellFor: (v: { productId: string; card: string; disponibles: number; precio: Precio | null; reservar: boolean }) => void;
  anotarPrecio: (p: Product) => void;
  setPayFor: (v: { saleId: string; buyer: string; card: string }) => void;
  editar: (productId: string) => void;
}

const FilaProducto = memo(function FilaProducto({
  p,
  elegida,
  buscadores,
  acciones,
  tasa,
  enLote = false,
}: {
  p: Product;
  elegida: boolean;
  buscadores: string[] | undefined;
  acciones: RefObject<AccionesFila>;
  tasa: number | null;
  // Es una carta de un lote desplegado: va con sangría debajo del lote.
  enLote?: boolean;
}) {
  const venta = ventaDe(p);
  const cardName = p.player || p.name;
  const stock = esConStock(p) ? unidadesDe(p) : null;
  return (
    <tr
      className={`border-b border-border last:border-0 ${
        elegida ? "bg-gold-soft/30" : enLote ? "bg-paper/40 hover:bg-paper/70" : "hover:bg-paper/60"
      }`}
    >
      <td className="pl-4 py-2.5">
        {sePuedeVender(p) && (
          <input
            type="checkbox"
            checked={elegida}
            onChange={() => acciones.current.alternarSeleccion(p)}
            aria-label={`Elegir ${cardName}`}
          />
        )}
      </td>
      <td className={`px-4 py-2.5 ${enLote ? "pl-9" : ""}`}>
        {p.name}
        <button
          onClick={() => acciones.current.editar(p.id)}
          className="ml-1.5 text-ink-muted hover:text-ink"
          title={p.type === "CARTA" ? "Editar carta" : "Editar producto"}
          aria-label={`Editar ${cardName}`}
        >
          ✎
        </button>
      </td>
      <td className="px-4 py-2.5 text-ink-muted">
        {p.type === "ACCESORIO"
          ? p.description || "Accesorio"
          : [
              // El jugador ya está en la columna «Jugador» (es el nombre de la carta): solo
              // se repite acá si es distinto.
              p.player && p.player.trim().toLowerCase() !== p.name.trim().toLowerCase() ? p.player : null,
              p.set,
              p.cardNumber && `#${p.cardNumber}`,
              p.language,
              p.insertName,
              p.parallel,
            ]
              .filter(Boolean)
              .join(" · ") || "—"}
        {buscadores && (
          <span
            className="ml-2 text-xs bg-gold-soft text-gold-dark px-1.5 py-0.5 rounded whitespace-nowrap"
            title="Está en la lista de deseos: ofrecésela desde Clientes"
          >
            🔔 la busca {buscadores.join(", ")}
          </span>
        )}
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {p.type === "CARTA" ? (
          <BotonDetalles
            productId={p.id}
            value={!!p.hasDetails}
            onChange={(hasDetails) => acciones.current.marcarDetalles(p.id, hasDetails)}
            onError={(msg) => acciones.current.setError(msg)}
          />
        ) : (
          <span className="text-xs text-ink-muted">—</span>
        )}
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {stock ? (
          <>
            <div>
              <b>{stock.disponibles}</b> <span className="text-ink-muted">de {stock.total}</span>
            </div>
            <div className="text-xs text-ink-muted">
              disponible{stock.disponibles === 1 ? "" : "s"}
              {stock.reservadas > 0 && <> · {stock.reservadas} reservada{stock.reservadas === 1 ? "" : "s"}</>}
              {stock.vendidas > 0 && <> · {stock.vendidas} vendida{stock.vendidas === 1 ? "" : "s"}</>}
            </div>
          </>
        ) : (
          <span className="text-ink-muted">1</span>
        )}
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        <span className="text-xs whitespace-nowrap inline-block bg-gold-soft text-gold-dark px-2 py-1 rounded">
          {STATUS_LABEL[p.status]}
        </span>
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {p.isGift ? <span className="text-xs text-ink-muted whitespace-nowrap">🎁 Regalo</span> : <CeldaCosto costo={p.costo} />}
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        <CeldaPrecio
          precio={p.status === "VENDIDO" ? undefined : precioDe(p)}
          tasa={tasa}
          onAnotar={() => acciones.current.anotarPrecio(p)}
        />
      </td>
      <td className="px-4 py-2.5">
        {stock ? (
          <VentasConStock p={p} cardName={cardName} disponibles={stock.disponibles} acciones={acciones} />
        ) : (
          <SaleCell
            venta={venta}
            onSell={() => acciones.current.setSellFor({ productId: p.id, card: cardName, disponibles: 1, precio: precioDe(p), reservar: seReserva(p) })}
            reservar={seReserva(p)}
            onPay={() =>
              venta &&
              acciones.current.setPayFor({ saleId: venta.sale.id, buyer: venta.sale.buyerName ?? "", card: cardName })
            }
            onCancel={() => venta && acciones.current.cancelarVenta(venta.sale.id)}
          />
        )}
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        <CeldaEnvio envio={p.envio} barco={p.barco} />
      </td>
    </tr>
  );
});

/** El botón «Vender»; «Reservar» va en dorado para distinguirlo de un vistazo. */
const claseVender = (reservar: boolean) =>
  `text-xs border rounded-md px-2.5 py-1 ${
    reservar
      ? "border-gold-soft text-gold-dark hover:bg-gold-soft/40"
      : "border-border text-ink-muted hover:bg-paper hover:text-ink"
  }`;

/**
 * Estado de venta de una carta: se puede vender (o reservar, si no llegó), está reservada esperando el
 * pago, o ya se cobró.
 */
function SaleCell({
  venta,
  reservar,
  onSell,
  onPay,
  onCancel,
}: {
  venta: ProductSaleItem | undefined;
  reservar: boolean; // todavía no está disponible
  onSell: () => void;
  onPay: () => void;
  onCancel: () => void;
}) {
  if (!venta) {
    return (
      <button
        onClick={onSell}
        className={claseVender(reservar)}
        title={reservar ? AVISO_RESERVA : undefined}
      >
        {reservar ? "Reservar" : "Vender"}
      </button>
    );
  }
  const { sale } = venta;
  if (sale.status === "PENDIENTE") {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-xs text-gold-dark">
          ⏳ {sale.buyerName} · {CURRENCY_SYMBOL[sale.currency]} {montoExacto(venta.unitPriceOriginal)}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            onClick={onPay}
            className="text-xs border border-positive/40 text-positive rounded-md px-2 py-0.5 hover:bg-positive-soft"
          >
            Marcar pagado
          </button>
          <button
            onClick={onCancel}
            className="text-xs text-ink-muted hover:text-negative"
            title="Cancelar venta (el comprador se arrepintió)"
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }
  // PAGADO / CONFIRMADA
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-xs text-positive">
        ✓ {sale.buyerName ?? "Vendida"} · US$ {montoExacto(venta.unitPriceUsd)}
      </span>
      <button onClick={onCancel} className="text-xs text-ink-muted hover:text-negative" title="Anular venta">
        ✕
      </button>
    </div>
  );
}

/**
 * Ventas de un producto con stock (ej: 40 carpetas): el botón para vender
 * mientras queden unidades libres, cada venta pendiente con su comprador y
 * cuántas lleva, y cuántas ya se cobraron.
 */
function VentasConStock({
  p,
  cardName,
  disponibles,
  acciones,
}: {
  p: Product;
  cardName: string;
  disponibles: number;
  acciones: RefObject<AccionesFila>;
}) {
  const ventas = p.saleItems ?? [];
  const pendientes = ventas.filter(esPendiente);
  const cobradas = ventas.filter((v) => !esPendiente(v));
  return (
    <div className="flex flex-col gap-1.5 items-start">
      {disponibles > 0 && (
        <button
          onClick={() => acciones.current.setSellFor({ productId: p.id, card: cardName, disponibles, precio: precioDe(p), reservar: seReserva(p) })}
          className={claseVender(seReserva(p))}
          title={seReserva(p) ? AVISO_RESERVA : undefined}
        >
          {seReserva(p) ? "Reservar" : "Vender"}
        </button>
      )}
      {pendientes.map((v) => (
        <div key={v.id} className="flex flex-col gap-0.5">
          <span className="text-xs text-gold-dark whitespace-nowrap">
            ⏳ {v.sale.buyerName} · {v.quantity > 1 ? `${v.quantity} × ` : ""}
            {CURRENCY_SYMBOL[v.sale.currency]} {montoExacto(v.unitPriceOriginal)}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() =>
                acciones.current.setPayFor({
                  saleId: v.sale.id,
                  buyer: v.sale.buyerName ?? "",
                  card: v.quantity > 1 ? `${v.quantity} × ${cardName}` : cardName,
                })
              }
              className="text-xs border border-positive/40 text-positive rounded-md px-2 py-0.5 hover:bg-positive-soft"
            >
              Marcar pagado
            </button>
            <button
              onClick={() => acciones.current.cancelarVenta(v.sale.id)}
              className="text-xs text-ink-muted hover:text-negative"
              title="Cancelar esta venta: sus unidades vuelven a estar disponibles"
            >
              Cancelar
            </button>
          </div>
        </div>
      ))}
      {cobradas.length > 0 && (
        <span
          className="text-xs text-positive"
          title={cobradas
            .map((v) => `${v.sale.buyerName ?? "Sin comprador"}: ${v.quantity} × US$ ${montoExacto(v.unitPriceUsd)}`)
            .join("\n")}
        >
          ✓ {sumar(cobradas)} cobrada{sumar(cobradas) === 1 ? "" : "s"}
        </span>
      )}
    </div>
  );
}

/** El precio anotado de una carta, si lo tiene. */
const precioDe = (p: Product): Precio | null =>
  p.salePrice != null && p.salePriceCurrency ? { amount: Number(p.salePrice), currency: p.salePriceCurrency } : null;

/**
 * El precio al que se ofrece, o un botón para anotarlo. Tocarlo lo cambia. En
 * dólares muestra debajo lo que son en pesos al dólar de hoy. Un lote lleva el
 * precio total y lo que sale cada carta.
 */
function CeldaPrecio({
  precio,
  tasa,
  onAnotar,
  etiqueta = "Precio",
  porCarta,
}: {
  // undefined: no corresponde (ej: la carta ya está vendida).
  precio: Precio | null | undefined;
  tasa: number | null;
  onAnotar: () => void;
  etiqueta?: string;
  porCarta?: number;
}) {
  if (precio === undefined) return <span className="text-xs text-ink-muted">—</span>;
  if (!precio) {
    return (
      <button
        onClick={onAnotar}
        className="text-xs border border-dashed border-border rounded-md px-2 py-1 text-ink-muted hover:text-ink hover:border-ink/40 whitespace-nowrap"
        title={`Anotar el ${etiqueta.toLowerCase()} (en pesos o dólares)`}
      >
        + {etiqueta}
      </button>
    );
  }
  const porUnidad = porCarta && porCarta > 1 ? precio.amount / porCarta : null;
  return (
    <div>
      <button
        onClick={onAnotar}
        className="text-sm font-medium hover:underline whitespace-nowrap"
        title={`Cambiar el ${etiqueta.toLowerCase()}`}
      >
        {CURRENCY_SYMBOL[precio.currency]} {montoCorto(precio.amount)}
      </button>
      {precio.currency === "USD" && tasa && (
        <div className="text-xs text-ink-muted" title={`Al dólar de hoy ($${montoCorto(tasa)})`}>
          ≈ $ {montoCorto(enPesos(precio.amount, tasa))}
        </div>
      )}
      {porUnidad != null && (
        <div className="text-xs text-ink-muted">
          {CURRENCY_SYMBOL[precio.currency]} {montoCorto(porUnidad)} c/u
        </div>
      )}
    </div>
  );
}

/** Botones al envío de Card Hobby (en Gastos) y al barco (en Envíos marítimos). */
function CeldaEnvio({ envio, barco }: { envio: Product["envio"]; barco: Product["barco"] }) {
  if (!envio && !barco) {
    return (
      <span className="text-xs text-ink-muted" title="Todavía no está en ningún envío de Card Hobby ni en un barco">
        —
      </span>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1">
      {envio && (
        <Link
          to={`/gastos?envio=${envio.id}`}
          className="text-xs border border-border rounded-md px-2 py-1 text-ink-muted hover:text-ink hover:border-ink/40"
          title={`Ver en Gastos el envío de ${envio.seller?.name ?? "Card Hobby"} del ${fechaCorta(envio.date)}`}
        >
          Ver envío →
        </Link>
      )}
      {barco && (
        <Link
          to={`/envios?id=${barco.id}`}
          className="text-xs border border-border rounded-md px-2 py-1 text-ink-muted hover:text-ink hover:border-ink/40"
          title={`Ver el envío marítimo «${barco.name}»`}
        >
          🚢 {barco.name} →
        </Link>
      )}
    </div>
  );
}

/**
 * Un lote en una sola fila: su título, cuántas cartas tiene (y cuántas
 * coinciden si hay filtros), en qué estado están y lo que costaron. La flecha
 * despliega sus cartas debajo, que se venden como cualquier otra.
 */
function FilaDeLote({
  lote,
  abierto,
  hayFiltros,
  onAlternar,
  onVender,
  onPrecio,
  tasa,
}: {
  lote: FilaLote;
  abierto: boolean;
  hayFiltros: boolean;
  onAlternar: () => void;
  onVender: () => void;
  onPrecio: () => void;
  tasa: number | null;
}) {
  const estados = Object.entries(lote.estados) as [ProductStatus, number][];
  const reservadas = lote.estados.RESERVADO ?? 0;
  const vendidas = lote.vendidas;
  const sinCartas = lote.cartasDelLote === 0;
  const filtradas = hayFiltros && lote.cartas + lote.ocultas < lote.cartasDelLote;
  return (
    <tr className={`border-b border-border ${abierto ? "bg-gold-soft/15" : "hover:bg-paper/60"}`}>
      <td className="pl-4 py-2.5">
        {!sinCartas && (
          <button
            onClick={onAlternar}
            className="text-ink-muted hover:text-ink w-5"
            aria-expanded={abierto}
            title={abierto ? "Ocultar las cartas del lote" : "Ver las cartas del lote"}
          >
            {abierto ? "▾" : "▸"}
          </button>
        )}
      </td>
      <td className="px-4 py-2.5" colSpan={2}>
        {sinCartas ? (
          <span className="font-medium">📦 Lote «{lote.lotName}»</span>
        ) : (
          <button
            onClick={onAlternar}
            className="text-left font-medium hover:underline underline-offset-2"
            title={abierto ? "Ocultar las cartas del lote" : "Ver las cartas del lote"}
          >
            📦 Lote «{lote.lotName}»
          </button>
        )}
        <div className="text-xs text-ink-muted mt-0.5">
          {[lote.seller?.name, fechaCorta(lote.date), filtradas && `${lote.cartas} de ${lote.cartasDelLote} coinciden con la búsqueda`]
            .filter(Boolean)
            .join(" · ")}
        </div>
      </td>
      <td className="px-4 py-2.5">
        <span className="text-xs text-ink-muted">—</span>
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {sinCartas ? (
          <div>{lote.compradas != null ? `${lote.compradas} cartas` : "—"}</div>
        ) : (
          <>
            <div>
              <b>{lote.disponibles}</b> <span className="text-ink-muted">de {lote.cartas}</span>
            </div>
            <div className="text-xs text-ink-muted">disponible{lote.disponibles === 1 ? "" : "s"}</div>
          </>
        )}
        {(sinCartas || (lote.porCargar ?? 0) > 0) && (
          <Link to="/compras" className="text-xs text-gold-dark hover:underline" title="Las cartas del lote se cargan en Compras">
            {sinCartas ? "sin cargar →" : `faltan cargar ${lote.porCargar} →`}
          </Link>
        )}
      </td>
      <td className="px-4 py-2.5">
        <div className="flex flex-col items-start gap-1">
          {estados.map(([estado, n]) => (
            <span
              key={estado}
              className="text-xs whitespace-nowrap inline-block bg-gold-soft text-gold-dark px-2 py-1 rounded"
            >
              {STATUS_LABEL[estado]}
              {estados.length > 1 && ` · ${n}`}
            </span>
          ))}
        </div>
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        US$ {montoCorto(lote.costoUsd)}
        {lote.cartas > 0 && (
          <span className="block text-xs text-ink-muted">US$ {montoCorto(lote.costoUsd / lote.cartas)} c/u</span>
        )}
        {sinCartas && !!lote.compradas && (
          <span className="block text-xs text-ink-muted" title="Sin el envío: se reparte al cargar las cartas">
            US$ {montoCorto(lote.costoUsd / lote.compradas)} c/u
          </span>
        )}
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {lote.libres > 0 ? (
          <CeldaPrecio
            precio={lote.precio}
            tasa={tasa}
            onAnotar={onPrecio}
            etiqueta="Precio del lote"
            porCarta={lote.libres}
          />
        ) : (
          <span className="text-xs text-ink-muted">—</span>
        )}
      </td>
      <td className="px-4 py-2.5 text-xs whitespace-nowrap">
        <div className="flex flex-col items-start gap-1">
          {lote.libres > 0 && (
            <button
              onClick={onVender}
              className={claseVender(lote.libresSinLlegar > 0)}
              title={
                lote.libresSinLlegar > 0
                  ? `Todavía no llegó: reservar juntas las ${lote.libres} cartas libres del lote para un mismo comprador`
                  : `Vender juntas las ${lote.libres} cartas libres del lote a un mismo comprador`
              }
            >
              {lote.libresSinLlegar > 0 ? "Reservar lote" : "Vender lote"}
            </button>
          )}
          {reservadas > 0 && <span className="text-gold-dark">⏳ {reservadas} reservada(s)</span>}
          {vendidas > 0 && <span className="text-positive">✓ {vendidas} vendida(s)</span>}
          {lote.libres === 0 && reservadas === 0 && vendidas === 0 && <span className="text-ink-muted">—</span>}
        </div>
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        <CeldaEnvio envio={lote.envio} barco={lote.barco} />
      </td>
    </tr>
  );
}
