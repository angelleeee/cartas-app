import { memo, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Paginacion } from "../components/Paginacion";
import { NombreVendedor } from "../components/NombreVendedor";
import { VenderLoteModal } from "../components/VenderLoteModal";
import { usePaginacion, type Paginado } from "../usePaginacion";
import { api } from "../api/client";
import { etiquetaVendedor, porFrecuencia } from "../vendedores";
import { useAviso } from "../useAviso";
import { traerTasa } from "../api/tasas";
import { CARD_CATEGORIES } from "../api/types";
import type { Currency, PurchaseItemStatus, Seller, WishAlert } from "../api/types";
import { TopBar } from "../components/TopBar";
import { BotonDetalles } from "../components/BotonDetalles";
import { ComboBox } from "../components/ComboBox";
import { Modal } from "../components/Modal";
import { CURRENCY_SYMBOL, fechaCorta, montoCorto } from "../format";

// Qué se compró: una carta (con colección/insert/paralela) o un accesorio
// (toploaders, sobres, cajas...), que se carga mucho más simple.
type TipoCompra = "CARTA" | "ACCESORIO";
// En el formulario además se puede cargar un lote sin detalle: se paga el
// lote sin saber qué cartas trae y se las agrega cuando llegan.
type TipoForm = TipoCompra | "LOTE" | "LOTE_COMPLETO";

interface PurchaseRow {
  id: string;
  date: string;
  currency: Currency;
  exchangeRate: number;
  status: PurchaseItemStatus;
  seller: { id: string; name: string; cardhobbyId?: string | null };
  // Envío marítimo (barco) en el que viaja la compra.
  shipment: { id: string; name: string } | null;
  // Lote sin detalle: precio total en la moneda de la compra; se divide
  // siempre por la cantidad comprada, lleguen o no todas las cartas.
  isLot: boolean;
  lotName: string | null;
  // Lote completo: de qué colección es (bases o un insert), para que las
  // cartas que se carguen después ya vengan con esos datos.
  lotSport: string | null;
  lotSet: string | null;
  lotInsert: string | null;
  lotParallel: string | null;
  lotTotalOriginal: number | null;
  lotQuantity: number | null;
  // Cartas del lote que no llegaron: ocupan su lugar pero no van al inventario.
  lotMissingQty: number;
  // Lote desarmado: sus cartas se venden sueltas y ya no se muestra en Lotes.
  lotDisassembledAt: string | null;
  // Precio anotado en Inventario para vender el lote entero.
  lotSalePrice?: number | string | null;
  lotSalePriceCurrency?: "ARS" | "USD" | null;
  // Envío de Card Hobby que cubre al lote (Gastos -> Recalcular).
  lotShipping: { expense: { date: string; amount: number; currency: Currency } } | null;
  items: {
    id: string;
    quantity: number;
    unitPriceOriginal: number;
    unitPriceUsd: number;
    // Parte del envío repartida sobre esta carta (Gastos -> Recalcular).
    envioUsd: number;
    status: PurchaseItemStatus;
    product: {
      id: string;
      type: TipoCompra | "GENERAL";
      name: string;
      description?: string | null;
      sport?: string | null;
      set?: string | null;
      cardNumber?: string | null;
      language?: string | null;
      hasDetails?: boolean;
      insertName?: string | null;
      parallel?: string | null;
      player?: string | null;
      // Venta (reserva o cobrada) de esta carta: si tiene, ya no se puede
      // vender de nuevo con el lote.
      saleItems?: { id: string }[];
    };
  }[];
}

// Colección del checklist de referencia (estilo Beckett): cada colección
// trae SUS inserts y SUS paralelas.
interface CardSetRef {
  id: string;
  name: string;
  sport?: string | null;
  year?: string | null;
  brand?: string | null;
  inserts: string[];
  parallels: string[];
  // Cartas guardadas de cada parte del set: { "Base": 120, "Downtown": 30 }.
  cardCounts?: Record<string, number>;
}

// Estado del envío de cada carta. Acá solo se muestra (para filtrar la
// tabla): la llegada se marca desde Gastos -> Llegadas, envío por envío, y
// "Vendido" lo pone sola la venta cuando se cobra.
const STATUS_LABELS: Record<PurchaseItemStatus, string> = {
  COMPRADO: "No enviado",
  ENVIADO_DEPOSITO: "Enviado",
  RECIBIDO_DEPOSITO: "Llegado",
  NO_LLEGADO: "No llegó",
  VENDIDO: "Vendido",
  // estados heredados del modelo completo (no se usan en la UI)
  PAGADO: "Pagado",
  INCLUIDO_EN_ENVIO: "En envío",
  ENVIADO_ARGENTINA: "Enviado a Argentina",
  RECIBIDO_ARGENTINA: "Recibido en Argentina",
  DISPONIBLE: "Disponible",
};
// Los 4 estados que se manejan a mano (los que ofrece el filtro).
const STATUS_MANUALES: PurchaseItemStatus[] = ["COMPRADO", "ENVIADO_DEPOSITO", "RECIBIDO_DEPOSITO", "NO_LLEGADO"];


// Estados de llegada que se pueden marcar sobre un lote entero.
type EstadoLlegadaLote = "ENVIADO_DEPOSITO" | "RECIBIDO_DEPOSITO" | "NO_LLEGADO";
const LLEGADAS_LOTE: { value: EstadoLlegadaLote; label: string; activo: string }[] = [
  { value: "ENVIADO_DEPOSITO", label: "En camino", activo: "bg-gold-soft text-gold-dark border-gold-soft" },
  { value: "RECIBIDO_DEPOSITO", label: "Llegó", activo: "bg-positive-soft text-positive border-positive/30" },
  { value: "NO_LLEGADO", label: "No llegó", activo: "bg-negative-soft text-negative border-negative/30" },
];

const emptyForm = (rateUnitsPerUsd: string) => ({
  // Se conservan entre cargas para agilizar (mismo vendedor/tanda):
  tipo: "CARTA" as TipoForm,
  sellerId: "",
  date: new Date().toISOString().slice(0, 10),
  currency: "CNY" as Currency,
  unitsPerUsd: rateUnitsPerUsd,
  // Precio pagado por TODO el lote; se reparte entre las cartas.
  price: "",
  // Solo para accesorios: se cargan con nombre y descripción, sin colección.
  accName: "",
  accDescription: "",
  // Solo para lotes sin detalle.
  lotName: "",
  // Solo para lotes completos: de qué colección es el set que se compró.
  lotSet: "",
  lotInsert: "",
  lotParallel: "",
  lotSport: "",
  // Lista de jugadores pegada (uno por línea); vacía = se cargan después.
  lotPlayers: "",
  lotSaveChecklist: true,
});

// Una carta del lote. Un lote puede traer cartas de distintas colecciones y
// jugadores, así que cada una tiene sus propios datos.
export interface CardValues {
  player: string;
  set: string;
  cardNumber: string;
  // Idioma de la edición: solo se pide para Pokémon.
  language: string;
  insertName: string;
  parallel: string;
  sport: string;
}
interface CardDraft extends CardValues {
  uid: number;
}

// Opciones de los selectores de colección/insert/paralela (estilo checklist),
// compartidas por el formulario y las ventanas de lote y de edición.
interface ChecklistOpts {
  setOptionsFor: (sport: string) => string[];
  playerOptionsFor: (sport: string) => string[];
  findSet: (name: string) => CardSetRef | undefined;
  allInserts: string[];
  allParallels: string[];
}

/**
 * Una carta de Pokémon no se describe como una deportiva: no hay jugador sino
 * el Pokémon, la colección es la expansión, y lo que en deportes es el insert
 * y la paralela acá es la rareza y la variante. Son los mismos campos con otro
 * nombre, así que cambian solo los carteles del formulario.
 */
export const esPokemon = (sport: string) => sport.trim().toLowerCase().startsWith("pok");
const esMarvel = (sport: string) => sport.trim().toLowerCase() === "marvel";

// Idiomas en los que sale una carta de Pokémon.
const IDIOMAS_POKEMON = [
  "Inglés",
  "Japonés",
  "Chino simplificado",
  "Chino tradicional",
  "Coreano",
  "Español",
  "Francés",
  "Alemán",
  "Italiano",
  "Portugués",
  "Indonesio",
  "Tailandés",
];

const etiquetasDe = (sport: string) =>
  esPokemon(sport)
    ? {
        player: "Pokémon",
        set: "Expansión",
        cardNumber: "N° 12/103",
        insertName: "Rareza",
        parallel: "Variante",
        ayudaNumero: "Número impreso en la carta, como 12/103",
        ayudaInsert: "Rareza de la carta. Vacío = carta base",
        ayudaParalela: "Variante: Reverse Holo, Holo, Poké Ball... (opcional)",
      }
    : {
        // En Marvel no hay jugador sino personaje; el resto es igual.
        player: esMarvel(sport) ? "Personaje" : "Nombre jugador",
        set: "Colección",
        cardNumber: "",
        insertName: "Insert (vacío = Base)",
        parallel: "Paralela (opcional)",
        ayudaNumero: undefined,
        ayudaInsert: undefined,
        ayudaParalela: undefined,
      };

let nextCardUid = 1;
const newCard = (base?: Partial<CardValues>): CardDraft => ({
  player: "",
  set: "",
  cardNumber: "",
  language: "",
  insertName: "",
  parallel: "",
  sport: "",
  ...base,
  uid: nextCardUid++,
});

const MAX_CARTAS_LOTE = 50;

// ---- Lote completo ----
// La lista de un set se pega tal cual viene del checklist: un jugador por
// línea, a veces con el número adelante ("12 - Messi", "#12 Messi", "12. Messi").
// Se separa el número del nombre y se descartan las líneas vacías.
//
// Un set puede traer varios inserts (ej: el team set de Argentina, 50 cartas
// entre 5 inserts). Cada uno arranca con una línea con su nombre y los
// jugadores que siguen son de ese insert; los de antes del primero son del
// insert elegido arriba (o Base). El título se reconoce:
// - si termina en ":" o va entre corchetes ("Golazo:" o "[Golazo]"), siempre;
// - si la lista viene numerada, cualquier línea sin número ("Block"), que es
//   como vienen los checklists copiados de internet.
const NUMERO_Y_JUGADOR = /^#?\s*(\d{1,5})\s*(?:[-–—.:)]|\s)\s*(.+)$/;
const TITULO_INSERT = /^\[(.*)\]$|^(\D.*?):$/;

type JugadorLote = { player: string; number: string; insertName: string };

function parsearJugadores(texto: string, insertInicial: string): JugadorLote[] {
  const lineas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const numerada = (l: string) => {
    const m = NUMERO_Y_JUGADOR.exec(l);
    return m && m[2].trim() ? m : null;
  };
  const listaNumerada = lineas.some((l) => numerada(l) && !TITULO_INSERT.test(l));

  let insertName = insertInicial;
  const jugadores: JugadorLote[] = [];
  for (const linea of lineas) {
    const titulo = TITULO_INSERT.exec(linea);
    const m = numerada(linea);
    if (titulo || (listaNumerada && !m)) {
      insertName = (titulo ? (titulo[1] ?? titulo[2]) : linea).trim() || "Base";
      continue;
    }
    // Un nombre que arranca con número y nada más (raro) queda como nombre.
    if (m) jugadores.push({ number: m[1], player: m[2].trim(), insertName });
    else jugadores.push({ number: "", player: linea, insertName });
  }
  return jugadores;
}

/** El insert de un lote completo; si sus cartas son de varios, todos ("Base + Golazo"). */
function insertsDeLote(lote: PurchaseRow): string | null {
  const deLasCartas = [...new Set(lote.items.map((i) => i.product.insertName || "Base"))];
  return deLasCartas.length > 1 ? deLasCartas.join(" + ") : lote.lotInsert;
}

/** Cuántas cartas trae la lista de cada insert, en el orden en que aparecen. */
function cartasPorInsert(jugadores: JugadorLote[]): [string, number][] {
  const conteo = new Map<string, number>();
  for (const j of jugadores) conteo.set(j.insertName, (conteo.get(j.insertName) ?? 0) + 1);
  return [...conteo];
}

// ---- Borrador del formulario ----
// El formulario vive en el estado de React: cambiar de pestaña desmonta la
// página y se pierde todo lo cargado. Un lote de 50 cartas es demasiado
// trabajo para perderlo por un clic, así que el borrador se guarda en el
// navegador y se restaura al volver (también sobrevive a recargar con F5).
const DRAFT_KEY = "cartas:compras:borrador";

interface Draft {
  form: ReturnType<typeof emptyForm>;
  cards: CardDraft[];
  qtyText: string;
  activeIdx: number;
}

// Solo se guarda si hay algo que costaría volver a escribir. El vendedor, la
// fecha o la tasa por sí solos no son un borrador: si se guardaran, al volver
// unos días después la fecha quedaría vieja sin que se note.
const valeLaPena = (d: Draft) =>
  Boolean(
    d.form.price.trim() ||
      d.form.accName.trim() ||
      d.form.accDescription.trim() ||
      d.form.lotName.trim() ||
      d.form.lotSet.trim() ||
      d.form.lotPlayers.trim() ||
      d.cards.some((c) => c.player.trim() || c.insertName.trim() || c.parallel.trim())
  );

function leerBorrador(): Draft | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<Draft>;
    if (!Array.isArray(d.cards) || d.cards.length === 0) return null;
    // newCard() reasigna el uid: los del borrador vienen de otra sesión y
    // chocarían con los de las cartas nuevas (se usan como key de React).
    const cards = d.cards.map((c) => newCard(c));
    // Se mezcla sobre el formulario vacío para que un borrador viejo (de
    // antes de agregar un campo) no deje campos en undefined.
    return {
      form: { ...emptyForm(""), ...d.form },
      cards,
      qtyText: typeof d.qtyText === "string" ? d.qtyText : String(cards.length),
      activeIdx: Math.min(Math.max(Number(d.activeIdx) || 0, 0), cards.length - 1),
    };
  } catch {
    // localStorage bloqueado (modo privado) o JSON corrupto: se arranca limpio.
    return null;
  }
}

function borrarBorrador() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Sin localStorage no hay nada que borrar.
  }
}

// ---- Lotes sin detalle ----
// Precio del lote, en la moneda de la compra. El envío del vendedor no va
// acá: se carga en Gastos y se reparte con Recalcular.
const totalLote = (p: PurchaseRow) => Number(p.lotTotalOriginal ?? 0);
// Entre cuántas cartas se divide: la cantidad comprada (un lote viejo sin
// cantidad, entre las cargadas).
const divisorLote = (p: PurchaseRow, extra = 0) => p.lotQuantity ?? p.items.length + extra;
// Cuántas cartas más se pueden cargar en el lote.
const lugarEnLote = (p: PurchaseRow) =>
  p.lotQuantity != null ? Math.max(p.lotQuantity - p.items.length - (p.lotMissingQty ?? 0), 0) : MAX_CARTAS_LOTE;
const aUsd = (p: PurchaseRow, monto: number) => (p.currency === "USD" ? monto : monto * (Number(p.exchangeRate) || 1));
// Cartas del lote que siguen libres: las que ya se vendieron (o están
// reservadas) sueltas no entran en la venta del lote.
const cartasVendibles = (p: PurchaseRow) => p.items.filter((i) => (i.product.saleItems?.length ?? 0) === 0);
// De esas, las que no están disponibles: con alguna, el lote se reserva en vez de venderse.
const vendiblesSinLlegar = (p: PurchaseRow) =>
  cartasVendibles(p).filter((i) => i.status !== "RECIBIDO_DEPOSITO" && i.status !== "DISPONIBLE").length;
// Pendiente = todavía no se cargaron todas sus cartas.
const lotePendiente = (p: PurchaseRow) =>
  p.lotQuantity != null ? lugarEnLote(p) > 0 : p.items.length === 0;
// Activo = queda algo por hacer con el lote: cartas por cargar, o cartas sin
// vender (se puede vender entero). Si no, se oculta salvo que se pidan todos.
// Un lote desarmado ya no se maneja como lote: sus cartas se venden sueltas.
const loteActivo = (p: PurchaseRow) =>
  !p.lotDisassembledAt && (lotePendiente(p) || cartasVendibles(p).length > 0);

// Un lote sin detalle, al completarse, deja de ser lote: lo avisa al guardar.
const avisoSueltas = (antes: PurchaseRow, guardado: { lotDisassembledAt: string | null }) =>
  !antes.lotDisassembledAt && guardado.lotDisassembledAt ? " Ya no falta ninguna: las cartas del lote ahora son individuales." : "";

const inputCls =
  "border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40";

type ItemCompra = PurchaseRow["items"][number];
/** La compra de una fila de la tabla: sin sus otras cartas, solo cuántas son. */
type CompraDeFila = Omit<PurchaseRow, "items"> & { itemsCount: number };
/** Una fila de la tabla de Compras: una carta, con la compra a la que pertenece. */
type FilaCompra = ItemCompra & { purchase: CompraDeFila };
interface ResumenMes {
  counts: Partial<Record<PurchaseItemStatus, number>>;
  totalMesCny: number;
  totalMesUsd: number;
}
type PaginaCompras = Paginado<FilaCompra> & { resumen: ResumenMes };

interface AccionesListado {
  eliminar: (purchaseId: string, esLoteSinDetalle?: boolean) => void;
  quitarItem: (p: CompraDeFila, item: ItemCompra) => void;
  marcarLlegadaLote: (lote: PurchaseRow, status: EstadoLlegadaLote) => void;
  desarmarLote: (lote: PurchaseRow, desarmar: boolean) => void;
  setCargarLote: (lote: PurchaseRow) => void;
  setEditarLote: (lote: PurchaseRow) => void;
  setVenderLote: (lote: PurchaseRow) => void;
  setEditarItem: (v: { p: CompraDeFila; item: ItemCompra }) => void;
  editarLoteDe: (purchaseId: string) => void;
  marcarDetalles: (productId: string, hasDetails: boolean) => void;
  setError: (msg: string) => void;
}

/**
 * Lo que está debajo del formulario: los lotes, los filtros y la tabla del mes.
 * Va aparte y memorizado para que tipear en el formulario no lo redibuje.
 */
const ListadoCompras = memo(function ListadoCompras({
  lotes,
  pagina,
  page,
  pageSize,
  setPage,
  setPageSize,
  verLotesCompletos,
  setVerLotesCompletos,
  monthFilter,
  setMonthFilter,
  statusFilter,
  setStatusFilter,
  marcandoLote,
  acciones,
}: {
  lotes: PurchaseRow[];
  pagina: PaginaCompras | null;
  // Valores sueltos (no el objeto de usePaginacion, que es nuevo en cada
  // dibujo): así tipear en el formulario no redibuja el listado.
  page: number;
  pageSize: number;
  setPage: (n: number) => void;
  setPageSize: (n: number) => void;
  verLotesCompletos: boolean;
  setVerLotesCompletos: (v: boolean) => void;
  monthFilter: string;
  setMonthFilter: (v: string) => void;
  statusFilter: PurchaseItemStatus | "TODOS";
  setStatusFilter: (v: PurchaseItemStatus | "TODOS") => void;
  marcandoLote: string | null;
  acciones: RefObject<AccionesListado>;
}) {
  const lotesVisibles = verLotesCompletos ? lotes : lotes.filter(loteActivo);

  // La página del mes viene armada del servidor (filtrada por estado). Los
  // conteos de cada estado y el total del mes se calculan allá sobre TODO el
  // mes, no solo sobre la página que se ve.
  const rows = pagina?.items ?? [];
  const statusCounts = pagina?.resumen.counts ?? {};
  const totalMesCny = pagina?.resumen.totalMesCny ?? 0;
  const totalMesUsd = pagina?.resumen.totalMesUsd ?? 0;

  return (
    <>
    {/* ---------- Lotes sin detalle ---------- */}
    {lotes.length > 0 && (
      <section className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h2 className="font-medium">
            Lotes
            <span className="text-sm text-ink-muted font-normal"> · {lotes.filter(lotePendiente).length} por cargar</span>
          </h2>
          <label
            className="flex items-center gap-1.5 text-xs text-ink-muted"
            title="Los lotes que ya no tienen cartas por cargar ni por vender"
          >
            <input type="checkbox" checked={verLotesCompletos} onChange={(e) => setVerLotesCompletos(e.target.checked)} />
            Mostrar también los terminados
          </label>
        </div>
        {lotesVisibles.length === 0 ? (
          <p className="text-sm text-ink-muted">No hay lotes con cartas por cargar ni por vender.</p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-3">
            {lotesVisibles.map((p) => (
              <LoteCard
                key={p.id}
                lote={p}
                onCargar={() => acciones.current.setCargarLote(p)}
                onEditar={() => acciones.current.setEditarLote(p)}
                onEliminar={() => acciones.current.eliminar(p.id, true)}
                onVender={() => acciones.current.setVenderLote(p)}
                onEstado={(status) => acciones.current.marcarLlegadaLote(p, status)}
                marcando={marcandoLote === p.id}
                onDesarmar={(desarmar) => acciones.current.desarmarLote(p, desarmar)}
              />
            ))}
          </div>
        )}
      </section>
    )}

    {/* ---------- Filtros ---------- */}
    <div className="flex flex-wrap items-center gap-3 mb-3">
      <input
        type="month"
        value={monthFilter}
        onChange={(e) => setMonthFilter(e.target.value)}
        className={inputCls}
      />
      <div className="flex flex-wrap gap-1.5">
        <Chip active={statusFilter === "TODOS"} onClick={() => setStatusFilter("TODOS")}>
          Todas
        </Chip>
        {[...STATUS_MANUALES, "VENDIDO" as PurchaseItemStatus].map((s) => (
          <Chip key={s} active={statusFilter === s} onClick={() => setStatusFilter(s)}>
            {STATUS_LABELS[s]} · {statusCounts[s] ?? 0}
          </Chip>
        ))}
      </div>
      <div className="w-full sm:w-auto sm:ml-auto flex items-center gap-4 text-sm text-ink-muted">
        <span>
          Mes (c/envío): <b className="text-ink">¥ {montoCorto(totalMesCny)}</b> ·{" "}
          <b className="text-ink">US$ {montoCorto(totalMesUsd)}</b>
        </span>
      </div>
    </div>

    {/* ---------- Tabla ---------- */}
    <Paginacion
      page={page}
      pageSize={pageSize}
      total={pagina?.total ?? 0}
      onPage={setPage}
      onPageSize={setPageSize}
    />
    <div className="bg-surface border border-border rounded-lg overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-paper border-b border-border text-left text-ink-muted">
          <tr>
            <th className="px-3 py-2.5 font-medium">Fecha</th>
            <th className="px-3 py-2.5 font-medium">Vendedor</th>
            <th className="px-3 py-2.5 font-medium">Deporte</th>
            <th className="px-3 py-2.5 font-medium">Carta</th>
            <th className="px-3 py-2.5 font-medium">Costo c/envío</th>
            <th className="px-3 py-2.5 font-medium">USD c/envío</th>
            <th className="px-3 py-2.5 font-medium text-right"></th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={7} className="px-3 py-6 text-center text-ink-muted">
                No hay cartas cargadas para este mes/estado.
              </td>
            </tr>
          )}
          {rows.map((item) => {
            const p = item.purchase;
            const cardName = item.product.player || item.product.name;
            // Costo de la carta = lo pagado al vendedor + la parte del envío
            // que se le repartió desde Gastos.
            const compraOriginal = item.unitPriceOriginal * item.quantity;
            const compraUsd = Number(item.unitPriceUsd) * item.quantity;
            const envioUsd = Number(item.envioUsd ?? 0);
            const tasa = Number(p.exchangeRate) || 1; // USD por 1 unidad de la moneda
            const envioOriginal = envioUsd / tasa;
            return (
              <tr key={item.id} className="border-b border-border last:border-0">
                <td className="px-3 py-2.5 whitespace-nowrap">{fechaCorta(p.date)}</td>
                <td className="px-3 py-2.5">
                  <NombreVendedor seller={p.seller} />
                  {p.shipment && <div className="text-xs text-ink-muted">🚢 {p.shipment.name}</div>}
                </td>
                <td className="px-3 py-2.5">
                  {item.product.type === "ACCESORIO" ? (
                    <span className="text-xs text-ink-muted">Accesorio</span>
                  ) : (
                    item.product.sport ?? "—"
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <div>
                    {cardName}
                    {item.quantity > 1 && <span className="text-ink-muted"> · x{item.quantity}</span>}
                  </div>
                  <div className="text-xs text-ink-muted">
                    {item.product.type === "ACCESORIO"
                      ? item.product.description || "—"
                      : [
                          item.product.set,
                          item.product.cardNumber && `#${item.product.cardNumber}`,
                          item.product.language,
                          item.product.insertName,
                          item.product.parallel,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                  </div>
                  {item.product.type === "CARTA" && (
                    <div className="mt-1">
                      <BotonDetalles
                        productId={item.product.id}
                        value={!!item.product.hasDetails}
                        onChange={(hasDetails) => acciones.current.marcarDetalles(item.product.id, hasDetails)}
                        onError={(msg) => acciones.current.setError(msg)}
                      />
                    </div>
                  )}
                  {p.isLot && !p.lotDisassembledAt && (
                    <button
                      onClick={() => acciones.current.editarLoteDe(p.id)}
                      className="mt-0.5 text-[11px] text-gold-dark hover:underline"
                      title="Ver o corregir el lote"
                    >
                      Lote{p.lotName ? ` «${p.lotName}»` : ""} · {p.itemsCount} carta(s)
                    </button>
                  )}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  {CURRENCY_SYMBOL[p.currency]} {montoCorto(compraOriginal + envioOriginal)}
                  {envioUsd > 0 && (
                    <div className="text-xs text-ink-muted">
                      {montoCorto(compraOriginal)} + {montoCorto(envioOriginal)} envío
                    </div>
                  )}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  US$ {montoCorto(compraUsd + envioUsd)}
                  {envioUsd > 0 && (
                    <div className="text-xs text-ink-muted">
                      {montoCorto(compraUsd)} + {montoCorto(envioUsd)} envío
                    </div>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right whitespace-nowrap">
                  <button
                    onClick={() => acciones.current.setEditarItem({ p, item })}
                    className="text-ink-muted hover:text-ink mr-3"
                    title={item.product.type === "ACCESORIO" ? "Editar producto" : "Editar carta"}
                  >
                    ✎
                  </button>
                  <button
                    onClick={() => acciones.current.quitarItem(p, item)}
                    className="text-ink-muted hover:text-negative"
                    title={p.isLot ? "Quitar esta carta del lote" : "Quitar esta carta"}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    <Paginacion
      page={page}
      pageSize={pageSize}
      total={pagina?.total ?? 0}
      onPage={setPage}
      onPageSize={setPageSize}
      abajo
    />
    </>
  );
});

/**
 * Las sugerencias de los campos de una carta, armadas con las colecciones del
 * checklist y los jugadores ya cargados.
 */
export function useOpcionesDeCarta(sets: CardSetRef[], playersRef: { player: string | null; sport: string | null }[]): ChecklistOpts {
  const findSet = (name: string) => sets.find((s) => s.name.toLowerCase() === name.trim().toLowerCase());
  // Colección: si hay un deporte elegido, se filtran las colecciones de ese
  // deporte; si no, se muestran todas.
  const setOptionsFor = (sport: string) => {
    const sp = sport.trim().toLowerCase();
    const list = sp ? sets.filter((s) => (s.sport ?? "").toLowerCase() === sp) : sets;
    return list.map((s) => s.name);
  };
  // Insert/Paralela: si la colección elegida existe en el checklist, se
  // muestran SOLO sus inserts/paralelas; si es nueva, se sugiere la unión
  // global para no dejar el selector vacío.
  const allInserts = useMemo(() => [...new Set(sets.flatMap((s) => s.inserts))].sort(), [sets]);
  const allParallels = useMemo(() => [...new Set(sets.flatMap((s) => s.parallels))].sort(), [sets]);

  // Jugador: se sugieren los que ya se cargaron alguna vez, para no volver a
  // tipear (y de paso escribirlos siempre igual). Vienen de /purchases/players,
  // que los trae de TODAS las compras: antes salían de tener todas las compras
  // en pantalla, y al pedir solo el mes la lista se habría achicado al mes.
  const playersBySport = useMemo(() => {
    const todos = new Set<string>();
    const porDeporte = new Map<string, Set<string>>();
    for (const { player, sport } of playersRef) {
      const name = player?.trim();
      if (!name) continue; // accesorios y lotes sin detalle
      todos.add(name);
      const sp = (sport ?? "").trim().toLowerCase();
      if (!sp) continue;
      if (!porDeporte.has(sp)) porDeporte.set(sp, new Set());
      porDeporte.get(sp)!.add(name);
    }
    const ordenar = (set: Set<string>) => [...set].sort((a, b) => a.localeCompare(b, "es"));
    return { todos: ordenar(todos), porDeporte: new Map([...porDeporte].map(([k, v]) => [k, ordenar(v)])) };
  }, [playersRef]);

  // Con una categoría elegida se muestran solo sus jugadores; si esa categoría
  // todavía no tiene ninguno (o la carta está mal etiquetada), se cae a la
  // lista completa para no esconder un nombre que sí existe.
  const playerOptionsFor = (sport: string) => {
    const sp = sport.trim().toLowerCase();
    const delDeporte = sp ? playersBySport.porDeporte.get(sp) : undefined;
    return delDeporte?.length ? delDeporte : playersBySport.todos;
  };

  return { setOptionsFor, playerOptionsFor, findSet, allInserts, allParallels };
}

/** Las sugerencias de una carta para usar fuera de Compras: trae lo que necesitan. */
export function useSugerenciasDeCarta(): ChecklistOpts {
  const [sets, setSets] = useState<CardSetRef[]>([]);
  const [players, setPlayers] = useState<{ player: string | null; sport: string | null }[]>([]);
  useEffect(() => {
    api.get<CardSetRef[]>("/checklists/sets").then(setSets).catch(() => undefined);
    api
      .get<{ player: string | null; sport: string | null }[]>("/purchases/players")
      .then(setPlayers)
      .catch(() => undefined);
  }, []);
  return useOpcionesDeCarta(sets, players);
}

export function Compras() {
  // Solo las compras del mes que se está mirando (el servidor las filtra).
  const [pagina, setPagina] = useState<PaginaCompras | null>(null);
  // Los lotes sin detalle se siguen gestionando aunque sean de meses viejos,
  // y los jugadores ya cargados alimentan las sugerencias: ninguno de los dos
  // depende del mes, así que se piden por separado.
  const [lotes, setLotes] = useState<PurchaseRow[]>([]);
  const [marcandoLote, setMarcandoLote] = useState<string | null>(null);
  const [playersRef, setPlayersRef] = useState<{ player: string | null; sport: string | null }[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [sets, setSets] = useState<CardSetRef[]>([]);
  // Lo que haya quedado a medio cargar en la visita anterior.
  const [borradorInicial] = useState(leerBorrador);
  const [form, setForm] = useState(() => borradorInicial?.form ?? emptyForm(""));
  const [cards, setCards] = useState<CardDraft[]>(() => borradorInicial?.cards ?? [newCard()]);
  const [qtyText, setQtyText] = useState(() => borradorInicial?.qtyText ?? "1");
  // Carta del lote en la que se está trabajando (para el hint del checklist).
  const [activeIdx, setActiveIdx] = useState(() => borradorInicial?.activeIdx ?? 0);
  const [avisoBorrador, setAvisoBorrador] = useState(borradorInicial != null);
  const [saving, setSaving] = useState(false);
  const [savingRate, setSavingRate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, avisar] = useAviso();
  const [pedidos, setPedidos] = useState<WishAlert[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  // Lotes sin detalle
  const [verLotesCompletos, setVerLotesCompletos] = useState(false);
  const [cargarLote, setCargarLote] = useState<PurchaseRow | null>(null);
  const [editarLote, setEditarLote] = useState<PurchaseRow | null>(null);
  const [venderLote, setVenderLote] = useState<PurchaseRow | null>(null);
  // Carta que se está editando desde la tabla
  const [editarItem, setEditarItem] = useState<{ p: CompraDeFila; item: ItemCompra } | null>(null);

  // Filtros de la tabla
  const [monthFilter, setMonthFilter] = useState(new Date().toISOString().slice(0, 7));
  const [statusFilter, setStatusFilter] = useState<PurchaseItemStatus | "TODOS">("TODOS");

  // La tabla pagina dentro del mes: cambiar de mes o de estado vuelve a la
  // página 1. Cada carga lleva su número para que una respuesta vieja que
  // llega tarde no pise a la nueva.
  const pag = usePaginacion(`${monthFilter}|${statusFilter}`);
  const ultimaCarga = useRef(0);
  function loadMes() {
    const nro = ++ultimaCarga.current;
    const params = new URLSearchParams(pag.query);
    params.set("month", monthFilter);
    if (statusFilter !== "TODOS") params.set("status", statusFilter);
    api
      .get<PaginaCompras>(`/purchases/items?${params}`)
      .then((r) => {
        if (nro !== ultimaCarga.current) return;
        setPagina(r);
        pag.sincronizar(r);
      })
      .catch((err) => {
        if (nro === ultimaCarga.current) setError(err instanceof Error ? err.message : "No se pudieron cargar las compras.");
      });
  }
  function loadLotes() {
    api.get<PurchaseRow[]>("/purchases?lots=true").then(setLotes).catch(() => undefined);
  }
  function loadPlayers() {
    api
      .get<{ player: string | null; sport: string | null }[]>("/purchases/players")
      .then(setPlayersRef)
      .catch(() => undefined);
  }
  // Después de guardar o borrar algo puede haber cambiado cualquiera de las
  // tres cosas, así que se recargan juntas.
  function loadPurchases() {
    loadMes();
    loadLotes();
    loadPlayers();
  }
  function loadSets() {
    api.get<CardSetRef[]>("/checklists/sets").then(setSets).catch(() => undefined);
  }

  useEffect(() => {
    api.get<Seller[]>("/sellers").then(setSellers).catch(() => undefined);
    loadLotes();
    loadPlayers();
    loadSets();
    traerTasa("CNY")
      .then(({ unidadesPorDolar }) => {
        const units = String(unidadesPorDolar);
        // Si el borrador traía una tasa escrita a mano, no se pisa.
        setForm((f) => (f.unitsPerUsd ? f : { ...f, unitsPerUsd: units }));
      })
      .catch(() => undefined);
  }, []);

  // Cambiar de mes es pedirle ese mes al servidor, no filtrar en pantalla.
  useEffect(() => {
    loadMes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthFilter, statusFilter, pag.page, pag.pageSize]);

  // Guardar el borrador en cada cambio, para que cambiar de pestaña o
  // recargar no borre lo que se estaba cargando.
  useEffect(() => {
    const draft: Draft = { form, cards, qtyText, activeIdx };
    try {
      if (valeLaPena(draft)) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      else localStorage.removeItem(DRAFT_KEY);
    } catch {
      // Sin espacio o en modo privado no se puede guardar, pero la carga sigue.
    }
  }, [form, cards, qtyText, activeIdx]);

  // Volver al formulario vacío, descartando el borrador restaurado.
  function descartarBorrador() {
    borrarBorrador();
    setForm((f) => ({ ...emptyForm(f.unitsPerUsd) }));
    setCards([newCard()]);
    setQtyText("1");
    setActiveIdx(0);
    setAvisoBorrador(false);
  }

  const patch = (p: Partial<ReturnType<typeof emptyForm>>) => setForm((f) => ({ ...f, ...p }));

  // Al cambiar de moneda se trae su tasa vigente (ARS: blue venta de dolarhoy).
  function cambiarMoneda(currency: Currency) {
    patch({ currency });
    if (currency === "USD") return;
    traerTasa(currency)
      .then(({ unidadesPorDolar: u }) => u && setForm((f) => (f.currency === currency ? { ...f, unitsPerUsd: String(u) } : f)))
      .catch(() => undefined);
  }
  const esAccesorio = form.tipo === "ACCESORIO";
  const esLote = form.tipo === "LOTE";
  const esLoteCompleto = form.tipo === "LOTE_COMPLETO";
  const esCarta = form.tipo === "CARTA";
  // Jugadores del lote completo: se parsean de la lista pegada.
  const jugadoresDelLote = useMemo(
    () => parsearJugadores(form.lotPlayers, form.lotInsert.trim() || "Base"),
    [form.lotPlayers, form.lotInsert]
  );
  const insertsDelLote = useMemo(() => cartasPorInsert(jugadoresDelLote), [jugadoresDelLote]);
  // Unidades sobre las que se reparte el monto pagado: cartas del lote, la
  // cantidad del accesorio, o la cantidad comprada del lote sin detalle.
  const unidades = esAccesorio
    ? Math.max(Math.floor(Number(qtyText)) || 1, 1)
    : esLote
      ? Math.max(Math.floor(Number(qtyText)) || 0, 0)
      : esLoteCompleto
        ? Math.max(Math.floor(Number(qtyText)) || jugadoresDelLote.length, 0)
        : cards.length;

  function cambiarTipo(tipo: TipoForm) {
    patch({ tipo });
    // La cantidad significa algo distinto en cada tipo.
    setQtyText(tipo === "CARTA" ? String(cards.length) : tipo === "LOTE" || tipo === "LOTE_COMPLETO" ? "" : "1");
  }

  // ---- Cartas del lote ----
  function patchCard(i: number, p: Partial<Omit<CardDraft, "uid">>) {
    setCards((cs) => cs.map((c, j) => (j === i ? { ...c, ...p } : c)));
    setActiveIdx(i);
  }
  // Cambiar la cantidad agrega o quita filas. Las nuevas copian la última
  // carta, así un lote de cartas iguales se carga rápido y en uno mixto solo
  // se corrige lo que cambia.
  function resizeLote(n: number) {
    setCards((cs) =>
      n > cs.length
        ? [...cs, ...Array.from({ length: n - cs.length }, () => newCard(cs[cs.length - 1]))]
        : cs.slice(0, n)
    );
    setQtyText(String(n));
    setActiveIdx((a) => Math.min(a, n - 1));
  }
  function onQtyChange(text: string) {
    setQtyText(text);
    const n = Math.floor(Number(text));
    if (n >= 1 && n <= MAX_CARTAS_LOTE) resizeLote(n);
  }
  function quitarCarta(i: number) {
    setCards((cs) => cs.filter((_, j) => j !== i));
    setQtyText(String(cards.length - 1));
    setActiveIdx(0);
  }

  // ---- Opciones contextuales para los selectores (estilo checklist) ----
  const checklist = useOpcionesDeCarta(sets, playersRef);
  const { findSet, setOptionsFor, allInserts, allParallels } = checklist;

  // ---- Lote completo ----
  // De qué colección es el set que se está comprando entero (bases o insert).
  const setDelLote = findSet(form.lotSet);
  const insertDelLote = form.lotInsert.trim() || "Base";
  // Cartas que ya están guardadas en el checklist de ese set + insert.
  const checklistGuardado = setDelLote?.cardCounts?.[insertDelLote] ?? 0;

  // Trae la lista guardada y la deja en el cuadro de texto, para comprar el
  // mismo set otra vez sin volver a pegar nada.
  async function usarChecklistGuardado() {
    if (!setDelLote) return;
    setError(null);
    try {
      const cards = await api.get<{ number: string; player: string }[]>(
        `/checklists/sets/${setDelLote.id}/cards?insert=${encodeURIComponent(insertDelLote)}`
      );
      if (cards.length === 0) return setError("Esa colección todavía no tiene cartas guardadas.");
      patch({ lotPlayers: cards.map((c) => (c.number ? `${c.number} - ${c.player}` : c.player)).join("\n") });
      setQtyText(String(cards.length));
      avisar(`Checklist cargado: ${cards.length} carta(s)`);
    } catch (err: any) {
      setError(err.message);
    }
  }


  const activeCard = cards[activeIdx] ?? cards[0];
  const matchedSet = findSet(activeCard.set);

  const usdPreview = useMemo(() => {
    const price = Number(form.price);
    const units = Number(form.unitsPerUsd);
    if (!price || !units) return null;
    if (form.currency === "USD") return price;
    return price / units;
  }, [form.price, form.unitsPerUsd, form.currency]);

  async function guardarTasa() {
    const units = Number(form.unitsPerUsd);
    if (!units || units <= 0) {
      setError("La tasa debe ser un número mayor a 0 (ej: 6.7).");
      return;
    }
    setSavingRate(true);
    setError(null);
    try {
      await api.post("/exchange-rate", { from: form.currency, unitsPerUsd: units });
      avisar(`Tasa guardada: 1 USD = ${units} ${form.currency}`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSavingRate(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.sellerId) return setError("Elegí un vendedor.");

    const units = Number(form.unitsPerUsd);
    const tasaOk = form.currency === "USD" || (units > 0 && !Number.isNaN(units));
    if (!tasaOk) return setError("Cargá la tasa de cambio (ej: 6.7).");
    const exchangeRate = form.currency === "USD" ? 1 : 1 / units;

    // ---- Lote completo: un set entero (bases o un insert) de una colección ----
    if (esLoteCompleto) {
      if (!form.lotSet.trim()) return setError("Elegí la colección del lote.");
      if (!form.lotSport) return setError("Elegí la categoría del lote.");
      if (!(unidades >= 1)) return setError("Cargá la cantidad de cartas del lote.");
      if (jugadoresDelLote.length > unidades)
        return setError(
          `La lista trae ${jugadoresDelLote.length} jugador(es) y el lote es de ${unidades} carta(s).`
        );
      if (!(Number(form.price) > 0)) return setError("Cargá el precio del lote.");
      setSaving(true);
      try {
        await api.post("/purchases/lots", {
          sellerId: form.sellerId,
          date: form.date,
          currency: form.currency,
          exchangeRate,
          name:
            form.lotName.trim() ||
            `${form.lotSet.trim()} · ${insertsDelLote.length > 1 ? insertsDelLote.map(([i]) => i).join(" + ") : insertDelLote}`,
          totalPrice: Number(form.price),
          quantity: unidades,
          sport: form.lotSport,
          set: form.lotSet.trim(),
          insertName: insertDelLote,
          parallel: form.lotParallel.trim() || null,
          players: jugadoresDelLote,
          saveChecklist: form.lotSaveChecklist,
        });
        // Se conserva la colección: lo normal es seguir con otro insert del
        // mismo set o con el mismo set en otra paralela.
        setForm((f) => ({ ...f, price: "", lotName: "", lotPlayers: "" }));
        setQtyText("");
        avisar(
          jugadoresDelLote.length > 0
            ? `Lote completo agregado: ${jugadoresDelLote.length} carta(s) cargadas`
            : "Lote completo agregado: cargá sus cartas cuando lleguen"
        );
        loadPurchases();
        loadSets();
      } catch (err: any) {
        setError(err.message);
      } finally {
        setSaving(false);
      }
      return;
    }

    // ---- Lote sin detalle: solo precio y cantidad ----
    if (esLote) {
      if (!(unidades >= 1)) return setError("Cargá la cantidad de cartas del lote.");
      if (!(Number(form.price) > 0)) return setError("Cargá el precio del lote.");
      setSaving(true);
      try {
        await api.post("/purchases/lots", {
          sellerId: form.sellerId,
          date: form.date,
          currency: form.currency,
          exchangeRate,
          name: form.lotName.trim() || null,
          totalPrice: Number(form.price),
          quantity: unidades,
        });
        setForm((f) => ({ ...f, price: "", lotName: "" }));
        setQtyText("");
        avisar("Lote agregado: cargá las cartas cuando lleguen");
        loadPurchases();
      } catch (err: any) {
        setError(err.message);
      } finally {
        setSaving(false);
      }
      return;
    }

    // ---- Accesorios: nombre, cantidad, descripción (opcional) y monto ----
    if (esAccesorio) {
      if (!form.accName.trim()) return setError("Cargá el nombre del producto.");
      if (!form.price) return setError("Cargá el monto pagado.");
      const cantidad = Math.max(Math.floor(Number(qtyText)) || 1, 1);
      setSaving(true);
      try {
        await api.post("/purchases", {
          sellerId: form.sellerId,
          date: form.date,
          currency: form.currency,
          exchangeRate,
          items: [
            {
              quantity: cantidad,
              // El monto es lo pagado por todo; se guarda el precio unitario.
              unitPriceOriginal: Number(form.price) / cantidad,
                  product: {
                type: "ACCESORIO",
                name: form.accName.trim(),
                quantity: cantidad,
                description: form.accDescription.trim() || null,
              },
            },
          ],
        });
        setForm((f) => ({ ...f, price: "", accName: "", accDescription: "" }));
        setQtyText("1");
        avisar(`Producto agregado: ${form.accName.trim()}`);
        loadPurchases();
      } catch (err: any) {
        setError(err.message);
      } finally {
        setSaving(false);
      }
      return;
    }

    // ---- Cartas: una fila por carta del lote ----
    for (const [i, c] of cards.entries()) {
      const pre = cards.length > 1 ? `Carta ${i + 1}: ` : "";
      if (!c.player.trim()) return setError(`${pre}cargá el nombre del jugador.`);
      if (!c.set.trim()) return setError(`${pre}cargá la colección.`);
      if (!c.sport) return setError(`${pre}elegí la categoría.`);
    }
    if (!form.price) return setError("Cargá el precio pagado.");
    const quantity = cards.length;

    setSaving(true);
    try {
      // Lote de varias cartas: el precio pagado se reparte entre ellas. Se
      // redondea a centavos y la última absorbe la diferencia para que el
      // total coincida con lo pagado.
      const total = Number(form.price);
      const unitPrice = Math.floor((total / quantity) * 100) / 100;
      const lastPrice = Math.round((total - unitPrice * (quantity - 1)) * 100) / 100;

      await api.post("/purchases", {
        sellerId: form.sellerId,
        date: form.date,
        currency: form.currency,
        exchangeRate,
        items: cards.map((c, i) => {
          // Sin insert = carta base.
          const insertName = c.insertName.trim() || "Base";
          return {
            quantity: 1,
            unitPriceOriginal: i === quantity - 1 ? lastPrice : unitPrice,
              product: {
              type: "CARTA",
              name: c.player.trim(),
              quantity: 1,
              sport: c.sport || null,
              set: c.set.trim() || null,
              cardNumber: c.cardNumber.trim() || null,
              language: esPokemon(c.sport) ? c.language || null : null,
              insertName,
              parallel: c.parallel.trim() || null,
              player: c.player.trim() || null,
            },
          };
        }),
      });

      // Carga rápida: conservar vendedor/fecha/estado/tasa y la categoría/
      // colección de la primera carta; limpiar el resto.
      const first = cards[0];
      setCards([newCard({ sport: first.sport, set: first.set })]);
      setQtyText("1");
      setActiveIdx(0);
      setForm((f) => ({ ...f, price: "" }));
      avisar(quantity > 1 ? `${quantity} cartas agregadas` : `Carta agregada: ${first.player.trim()}`);
      // ¿Alguien de la lista de deseos busca alguna de estas cartas?
      api
        .post<WishAlert[]>("/wishes/check", { cards: cards.map((c) => ({ player: c.player, set: c.set })) })
        .then(setPedidos)
        .catch(() => undefined);
      loadPurchases();
      loadSets();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function eliminar(purchaseId: string, esLoteSinDetalle = false) {
    setError(null);
    const msg = esLoteSinDetalle
      ? "¿Eliminar este lote? Se borran su envío y todas sus cartas (salvo las que ya tengan una venta)."
      : "¿Eliminar esta compra? Sus cartas también salen del inventario (salvo las que ya tengan una venta).";
    if (!confirm(msg)) return;
    try {
      await api.del(`/purchases/${purchaseId}`);
      loadPurchases();
    } catch (err: any) {
      setError(err.message);
    }
  }

  // Quita una sola carta de su compra (y del inventario). Si era la única de
  // una compra común, la compra se borra; en un lote se vuelve a repartir.
  async function quitarItem(p: CompraDeFila, item: ItemCompra) {
    setError(null);
    const nombre = item.product.player || item.product.name;
    const aviso = p.isLot
      ? `¿Quitar «${nombre}» del lote? Sale del inventario y el costo se reparte de nuevo.`
      : p.itemsCount === 1
        ? `¿Eliminar «${nombre}»? Es la única carta de la compra, así que se borra la compra.`
        : `¿Quitar «${nombre}» de la compra? También sale del inventario.`;
    if (!confirm(aviso)) return;
    try {
      await api.del(`/purchases/items/${item.id}`);
      loadPurchases();
      avisar(`Quitada: ${nombre}`);
    } catch (err: any) {
      setError(err.message);
    }
  }

  // Llegada de un lote entero. Los que viajan en un envío de Card Hobby
  // también se marcan desde Gastos -> Llegadas; los que no (por ejemplo,
  // compras de Página amarilla) solo se pueden marcar desde acá.
  async function marcarLlegadaLote(lote: PurchaseRow, status: EstadoLlegadaLote) {
    if (status === lote.status) return;
    setError(null);
    setMarcandoLote(lote.id);
    try {
      await api.put(`/purchases/${lote.id}/status`, { status });
      loadPurchases();
      avisar(`«${lote.lotName || "Lote"}»: ${STATUS_LABELS[status].toLowerCase()}`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setMarcandoLote(null);
    }
  }

  async function desarmarLote(lote: PurchaseRow, desarmar: boolean) {
    const nombre = lote.lotName || "Lote";
    if (
      desarmar &&
      !confirm(
        `¿Desarmar «${nombre}»? Sus cartas quedan para vender sueltas y el lote deja de aparecer acá. ` +
          `Se puede volver a armar desde «Mostrar también los terminados».`
      )
    )
      return;
    setError(null);
    try {
      await api.put(`/purchases/lots/${lote.id}/disassemble`, { disassembled: desarmar });
      loadPurchases();
      avisar(desarmar ? `«${nombre}» desarmado: sus cartas se venden sueltas` : `«${nombre}» volvió a ser lote`);
    } catch (err: any) {
      setError(err.message);
    }
  }

  // El listado recibe siempre esta misma referencia: tipear en el formulario
  // no lo vuelve a dibujar (con un mes cargado se notaba en cada tecla).
  const acciones = useRef<AccionesListado>(null!);
  acciones.current = {
    eliminar,
    quitarItem,
    marcarLlegadaLote,
    desarmarLote,
    setCargarLote,
    setEditarLote,
    setVenderLote,
    setEditarItem,
    // El lote entero (con todas sus cartas) está en la lista de lotes.
    editarLoteDe: (purchaseId) => {
      const lote = lotes.find((l) => l.id === purchaseId);
      if (lote) setEditarLote(lote);
    },
    marcarDetalles: (productId, hasDetails) =>
      setPagina((pg) =>
        pg && {
          ...pg,
          items: pg.items.map((i) => (i.product.id === productId ? { ...i, product: { ...i.product, hasDetails } } : i)),
        }
      ),
    setError,
  };

  return (
    <div>
      <TopBar title="Compras" subtitle="Cargá cada carta ganada; se agrupan por mes" />

      {/* Se avisa que el formulario no está vacío porque viene de antes, para
          que no parezca que quedó algo cargado por error. */}
      {avisoBorrador && valeLaPena({ form, cards, qtyText, activeIdx }) && (
        <div className="flex flex-wrap items-center gap-3 bg-gold-soft/40 border border-gold-soft rounded-lg px-3 py-2 mb-3 text-sm">
          <span className="flex-1">Se restauró lo que estabas cargando.</span>
          <button
            type="button"
            onClick={descartarBorrador}
            className="text-xs border border-gold-soft rounded-md px-2 py-1 hover:bg-gold-soft"
          >
            Descartar y empezar de cero
          </button>
          <button
            type="button"
            onClick={() => setAvisoBorrador(false)}
            className="text-ink-muted hover:text-ink"
            title="Ocultar este aviso"
          >
            ✕
          </button>
        </div>
      )}

      {/* ---------- Formulario de carga rápida ---------- */}
      <form onSubmit={submit} className="bg-surface border border-border rounded-lg p-4 mb-6 space-y-3">
        {/* Fila 1: contexto de la tanda */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <select
            value={form.tipo}
            onChange={(e) => cambiarTipo(e.target.value as TipoForm)}
            className={inputCls}
            title="¿Qué estás cargando?"
          >
            <option value="CARTA">Cartas</option>
            <option value="LOTE_COMPLETO">Lote completo (set o insert)</option>
            <option value="LOTE">Lote sin detalle</option>
            <option value="ACCESORIO">Accesorios</option>
          </select>
          <select value={form.sellerId} onChange={(e) => patch({ sellerId: e.target.value })} className={inputCls}>
            <option value="">Vendedor...</option>
            {porFrecuencia(sellers).map((s) => (
              <option key={s.id} value={s.id}>
                {etiquetaVendedor(s, sellers)}
              </option>
            ))}
          </select>
          <input type="date" value={form.date} onChange={(e) => patch({ date: e.target.value })} className={inputCls} />
        </div>

        {/* Fila 2 (accesorios): nombre + descripción. La cantidad y el monto
            van en la fila de precio, igual que en las cartas. */}
        {esAccesorio && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              placeholder="Nombre del producto (ej: toploaders)"
              value={form.accName}
              onChange={(e) => patch({ accName: e.target.value })}
              className={inputCls}
            />
            <input
              placeholder="Descripción (opcional)"
              value={form.accDescription}
              onChange={(e) => patch({ accDescription: e.target.value })}
              className={`${inputCls} md:col-span-2`}
            />
          </div>
        )}

        {/* Fila 2 (lote sin detalle): nombre. Las cartas se cargan después,
            desde la sección de lotes. */}
        {esLote && (
          <div className="space-y-2">
            <input
              placeholder="Nombre del lote (ej: lote 20 cartas NBA)"
              value={form.lotName}
              onChange={(e) => patch({ lotName: e.target.value })}
              className={`${inputCls} w-full`}
            />
            <p className="text-xs text-ink-muted">
              Cargá lo que pagaste por el lote y la cantidad de cartas que compraste: el precio se divide por esa
              cantidad, aunque no lleguen todas. Cuando lleguen, agregalas desde «Lotes sin detalle». El envío del
              vendedor se carga en Gastos (Card Hobby) y con «Recalcular» se divide entre todas sus cartas: el lote
              aparece ahí y cuenta por su cantidad aunque todavía no tenga cartas cargadas.
            </p>
          </div>
        )}

        {/* Fila 2 (lote completo): la colección del set que se compró y, si se
            tiene, la lista de jugadores que lo componen. */}
        {esLoteCompleto && (
          <div className="space-y-2">
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <ComboBox
                value={form.lotSet}
                onChange={(v) => patch({ lotSet: v })}
                options={setOptionsFor(form.lotSport)}
                placeholder="Colección"
                className={inputCls}
              />
              <ComboBox
                value={form.lotInsert}
                onChange={(v) => patch({ lotInsert: v })}
                options={setDelLote ? setDelLote.inserts : allInserts}
                placeholder="Insert (vacío = Base)"
                className={inputCls}
              />
              <ComboBox
                value={form.lotParallel}
                onChange={(v) => patch({ lotParallel: v })}
                options={setDelLote ? setDelLote.parallels : allParallels}
                placeholder="Paralela (opcional)"
                className={inputCls}
              />
              <select
                value={form.lotSport}
                onChange={(e) => patch({ lotSport: e.target.value })}
                className={inputCls}
              >
                <option value="">Categoría...</option>
                {CARD_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                placeholder="Nombre del lote (opcional)"
                value={form.lotName}
                onChange={(e) => patch({ lotName: e.target.value })}
                className={inputCls}
                title="Si lo dejás vacío se usa «Colección · Insert»"
              />
            </div>

            <textarea
              placeholder={
                "Jugadores del set, uno por línea (opcional). Ej: 12 - Lionel Messi\n\n" +
                "Si el set trae varios inserts, escribí el nombre de cada uno en su propia línea terminada en «:» y abajo sus jugadores:\n" +
                "Golazo:\n21 - Lionel Messi"
              }
              value={form.lotPlayers}
              onChange={(e) => patch({ lotPlayers: e.target.value })}
              rows={jugadoresDelLote.length > 0 ? 8 : 5}
              className={`${inputCls} w-full font-mono text-xs`}
            />

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
              {jugadoresDelLote.length > 0 ? (
                <span className="text-ink">
                  {jugadoresDelLote.length} jugador(es) en la lista: se cargan como cartas al guardar
                  {insertsDelLote.length > 1 && (
                    <b> · {insertsDelLote.map(([insert, n]) => `${insert} ${n}`).join(" · ")}</b>
                  )}
                </span>
              ) : (
                <span>Sin lista, el lote queda con sus lugares y cargás las cartas cuando lleguen.</span>
              )}
              {checklistGuardado > 0 && (
                <button type="button" onClick={usarChecklistGuardado} className="text-gold-dark hover:underline">
                  Usar el checklist guardado ({checklistGuardado} cartas de «{insertDelLote}»)
                </button>
              )}
              {jugadoresDelLote.length > 0 && (
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={form.lotSaveChecklist}
                    onChange={(e) => patch({ lotSaveChecklist: e.target.checked })}
                  />
                  Guardar la lista en el checklist de la colección
                </label>
              )}
            </div>
          </div>
        )}

        {/* Fila 2 (cartas): una fila por carta del lote (selectores contextuales tipo checklist) */}
        {esCarta && (
        <div className="space-y-2">
          {cards.map((card, i) => {
            return (
              <div key={card.uid} className="flex items-start md:items-center gap-2" onFocus={() => setActiveIdx(i)}>
                {cards.length > 1 && (
                  <span className="text-xs text-ink-muted w-5 shrink-0 text-right">{i + 1}.</span>
                )}
                <div className={`grid grid-cols-2 ${esPokemon(card.sport) ? "md:grid-cols-7" : "md:grid-cols-5"} gap-3 flex-1`}>
                  <CardFields card={card} onChange={(p) => patchCard(i, p)} opts={checklist} cls={inputCls} />
                </div>
                {cards.length > 1 && (
                  <button
                    type="button"
                    onClick={() => quitarCarta(i)}
                    className="text-ink-muted hover:text-negative px-1"
                    title="Quitar esta carta del lote"
                  >
                    ✕
                  </button>
                )}
              </div>
            );
          })}
        </div>
        )}

        {esCarta && (
        <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
          {cards.length > 1 && <span className="text-ink">Carta {activeIdx + 1}:</span>}
          {matchedSet ? (
            <span>
              Checklist «{matchedSet.name}»: {matchedSet.inserts.length} inserts · {matchedSet.parallels.length} paralelas
            </span>
          ) : activeCard.set.trim() ? (
            <span>Colección nueva: se creará su checklist al guardar.</span>
          ) : (
            <span>Elegí una colección para ver sus inserts y paralelas.</span>
          )}
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="text-gold-dark hover:underline"
          >
            + Importar checklist
          </button>
          {cards.length < MAX_CARTAS_LOTE && (
            <button
              type="button"
              onClick={() => resizeLote(cards.length + 1)}
              className="text-gold-dark hover:underline"
            >
              + Agregar otra carta al lote
            </button>
          )}
        </div>
        )}

        {/* Fila 3: precio + tasa */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 items-center">
          <input
            type="number"
            min={1}
            max={esCarta ? MAX_CARTAS_LOTE : undefined}
            value={qtyText}
            placeholder={esLote || esLoteCompleto ? "Cantidad de cartas" : undefined}
            onChange={(e) => (esCarta ? onQtyChange(e.target.value) : setQtyText(e.target.value))}
            onBlur={() => esCarta && setQtyText(String(cards.length))}
            className={inputCls}
            title={
              esAccesorio
                ? "Cantidad de unidades"
                : esLote || esLoteCompleto
                  ? "Cuántas cartas compraste en el lote: el precio se divide por esta cantidad"
                  : "Cantidad de cartas del lote"
            }
          />
          <input
            type="number"
            step="0.01"
            placeholder={
              esAccesorio ? "Monto pagado (total)" : esLote || esLoteCompleto ? "Precio del lote" : "Precio pagado (total)"
            }
            value={form.price}
            onChange={(e) => patch({ price: e.target.value })}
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
          <div className="col-span-2 md:col-span-1 flex items-center gap-1 min-w-0">
            <span className="text-xs text-ink-muted whitespace-nowrap">1 USD =</span>
            <input
              type="number"
              step="0.0001"
              value={form.unitsPerUsd}
              onChange={(e) => patch({ unitsPerUsd: e.target.value })}
              className={`${inputCls} w-full`}
              title={`Cuántos ${form.currency} equivalen a 1 USD`}
              disabled={form.currency === "USD"}
            />
            <span className="text-xs text-ink-muted">{form.currency}</span>
          </div>
          <button
            type="button"
            onClick={guardarTasa}
            disabled={savingRate || form.currency === "USD"}
            className="text-xs text-gold-dark border border-gold-soft rounded-md px-2 py-2 hover:bg-gold-soft/40 disabled:opacity-40"
            title="Guardar esta tasa como la actual (queda historizada)"
          >
            {savingRate ? "..." : "Guardar tasa"}
          </button>
          <div className="text-sm text-ink-muted text-right">
            {usdPreview != null && (
              <span>
                ≈ US$ {montoCorto(usdPreview)}
                {unidades > 1 && (
                  <span className="block text-xs">US$ {montoCorto(usdPreview / unidades)} c/u</span>
                )}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="bg-ink text-white rounded-md px-5 py-2 text-sm font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving
              ? "Guardando..."
              : esAccesorio
                ? "Agregar producto"
                : esLote
                  ? "Agregar lote"
                  : esLoteCompleto
                    ? "Agregar lote completo"
                    : "Agregar carta"}
          </button>
          {flash && <span className="text-positive text-sm">✓ {flash}</span>}
          {error && <span className="text-negative text-sm">{error}</span>}
        </div>

        {/* Queda hasta que se cierra: el flash de "Carta agregada" se va solo. */}
        {pedidos.length > 0 && (
          <div className="flex items-start justify-between gap-3 text-sm bg-gold-soft/40 border border-gold-soft rounded-md px-3 py-2">
            <ul>
              {pedidos.map((a) => (
                <li key={a.wish.id}>
                  🔔 <b>{a.customer.name}</b> busca {a.wish.player}
                  {a.wish.set && ` (${a.wish.set})`}: ofrecésela desde Clientes → Para ofrecer.
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setPedidos([])} className="text-ink-muted hover:text-ink px-1">
              ✕
            </button>
          </div>
        )}
      </form>

      <ListadoCompras
        lotes={lotes}
        pagina={pagina}
        page={pag.page}
        pageSize={pag.pageSize}
        setPage={pag.setPage}
        setPageSize={pag.setPageSize}
        verLotesCompletos={verLotesCompletos}
        setVerLotesCompletos={setVerLotesCompletos}
        monthFilter={monthFilter}
        setMonthFilter={setMonthFilter}
        statusFilter={statusFilter}
        setStatusFilter={setStatusFilter}
        marcandoLote={marcandoLote}
        acciones={acciones}
      />

      {importOpen && (
        <ImportChecklistModal
          defaultSet={activeCard.set}
          defaultSport={activeCard.sport}
          onClose={() => setImportOpen(false)}
          onDone={(setName, sport) => {
            setImportOpen(false);
            loadSets();
            patchCard(activeIdx, { set: setName, sport: sport || activeCard.sport });
            avisar(`Checklist importado: ${setName}`);
          }}
        />
      )}

      {cargarLote && (
        <CargarLoteModal
          lote={cargarLote}
          opts={checklist}
          onClose={() => setCargarLote(null)}
          onDone={(msg) => {
            setCargarLote(null);
            loadPurchases();
            loadSets();
            avisar(msg);
          }}
        />
      )}

      {venderLote && (
        <VenderLoteDeCompras
          lote={venderLote}
          onClose={() => setVenderLote(null)}
          onDone={(msg) => {
            setVenderLote(null);
            loadPurchases();
            avisar(msg);
          }}
        />
      )}

      {editarLote && (
        <EditarLoteModal
          lote={editarLote}
          onClose={() => setEditarLote(null)}
          onCargar={() => {
            setCargarLote(editarLote);
            setEditarLote(null);
          }}
          onDone={(msg) => {
            setEditarLote(null);
            loadPurchases();
            avisar(msg);
          }}
        />
      )}

      {editarItem && (
        <EditarItemModal
          purchase={editarItem.p}
          item={editarItem.item}
          opts={checklist}
          onClose={() => setEditarItem(null)}
          onEliminarCompra={() => {
            const { p } = editarItem;
            setEditarItem(null);
            eliminar(p.id, p.isLot);
          }}
          onDone={(msg) => {
            setEditarItem(null);
            loadPurchases();
            loadSets();
            avisar(msg);
          }}
        />
      )}
    </div>
  );
}

const modalInputCls =
  "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";

/** Los campos de una carta (jugador, colección, insert, paralela, categoría). */
/**
 * Las listas de sugerencias de una carta (jugadores, colecciones, inserts y
 * paralelas), cada una con un id que depende solo de qué lista es. Dos cartas
 * de la misma categoría y colección usan las mismas listas.
 */
function listasDeCarta(card: Pick<CardValues, "sport" | "set">, opts: ChecklistOpts) {
  const ms = opts.findSet(card.set);
  const id = (tipo: string, clave: string) => `dl-${tipo}-${encodeURIComponent(clave.trim().toLowerCase())}`;
  return {
    jugadores: { id: id("jug", card.sport), options: () => opts.playerOptionsFor(card.sport) },
    colecciones: { id: id("set", card.sport), options: () => opts.setOptionsFor(card.sport) },
    inserts: { id: id("ins", ms ? ms.name : "*"), options: () => (ms ? ms.inserts : opts.allInserts) },
    paralelas: { id: id("par", ms ? ms.name : "*"), options: () => (ms ? ms.parallels : opts.allParallels) },
  };
}

/**
 * Las listas de sugerencias que usan las filas de un formulario de muchas
 * cartas, una sola vez cada una (ver CardFields con `listasCompartidas`).
 * Solo se vuelve a dibujar si cambia alguna categoría o colección, no al
 * escribir un jugador.
 */
const ListasCompartidas = memo(function ListasCompartidas({ firma, opts }: { firma: string; opts: ChecklistOpts }) {
  const listas = new Map<string, () => string[]>();
  // La firma es la lista (en JSON) de pares [categoría, colección] distintos.
  for (const [sport, set] of JSON.parse(firma) as [string, string][]) {
    for (const l of Object.values(listasDeCarta({ sport, set }, opts))) if (!listas.has(l.id)) listas.set(l.id, l.options);
  }
  return (
    <>
      {[...listas].map(([id, options]) => (
        <datalist key={id} id={id}>
          {options().map((o) => (
            <option key={o} value={o} />
          ))}
        </datalist>
      ))}
    </>
  );
});
const firmaDeListas = (cards: Pick<CardValues, "sport" | "set">[]) => {
  const pares = new Map(cards.map((c) => [`${c.sport.trim().toLowerCase()}|${c.set.trim().toLowerCase()}`, [c.sport, c.set]]));
  return JSON.stringify([...pares.values()]);
};

export function CardFields({
  card,
  onChange,
  opts,
  cls,
  listasCompartidas = false,
}: {
  card: CardValues;
  onChange: (p: Partial<CardValues>) => void;
  opts: ChecklistOpts;
  cls: string;
  // Las sugerencias vienen de <ListasCompartidas> en vez de una lista propia por campo.
  listasCompartidas?: boolean;
}) {
  const ms = opts.findSet(card.set);
  const et = etiquetasDe(card.sport);
  const listas = listasDeCarta(card, opts);
  const sinLista: string[] = [];
  return (
    <>
      <ComboBox value={card.player} onChange={(v) => onChange({ player: v })} options={listasCompartidas ? sinLista : opts.playerOptionsFor(card.sport)} listId={listasCompartidas ? listas.jugadores.id : undefined} placeholder={et.player} className={cls} />
      <ComboBox value={card.set} onChange={(v) => onChange({ set: v })} options={listasCompartidas ? sinLista : opts.setOptionsFor(card.sport)} listId={listasCompartidas ? listas.colecciones.id : undefined} placeholder={et.set} className={cls} />
      {esPokemon(card.sport) && (
        <input value={card.cardNumber} onChange={(e) => onChange({ cardNumber: e.target.value })} placeholder={et.cardNumber} title={et.ayudaNumero} className={cls} />
      )}
      {esPokemon(card.sport) && (
        <select value={card.language} onChange={(e) => onChange({ language: e.target.value })} title="Idioma de la carta" className={cls}>
          <option value="">Idioma...</option>
          {IDIOMAS_POKEMON.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      )}
      <ComboBox value={card.insertName} onChange={(v) => onChange({ insertName: v })} options={listasCompartidas ? sinLista : ms ? ms.inserts : opts.allInserts} listId={listasCompartidas ? listas.inserts.id : undefined} placeholder={et.insertName} title={et.ayudaInsert} className={cls} />
      <ComboBox value={card.parallel} onChange={(v) => onChange({ parallel: v })} options={listasCompartidas ? sinLista : ms ? ms.parallels : opts.allParallels} listId={listasCompartidas ? listas.paralelas.id : undefined} placeholder={et.parallel} title={et.ayudaParalela} className={cls} />
      <select value={card.sport} onChange={(e) => onChange({ sport: e.target.value })} className={cls}>
        <option value="">Categoría...</option>
        {CARD_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </>
  );
}

/** Tarjeta de un lote sin detalle: cuánto costó, cuántas cartas tiene y a cuánto sale cada una. */
function LoteCard({
  lote,
  onCargar,
  onEditar,
  onEliminar,
  onVender,
  onEstado,
  marcando,
  onDesarmar,
}: {
  lote: PurchaseRow;
  onCargar: () => void;
  onEditar: () => void;
  onEliminar: () => void;
  onVender: () => void;
  onEstado: (status: EstadoLlegadaLote) => void;
  marcando: boolean;
  onDesarmar: (desarmar: boolean) => void;
}) {
  const desarmado = !!lote.lotDisassembledAt;
  // Se desarma con todas sus cartas cargadas: si no, quedarían lugares que ya
  // no se pueden completar.
  const sePuedeDesarmar = lote.lotQuantity != null && lugarEnLote(lote) === 0;
  const sym = CURRENCY_SYMBOL[lote.currency];
  const total = totalLote(lote);
  const cargadas = lote.items.length;
  const cantidad = lote.lotQuantity;
  const divisor = divisorLote(lote);
  const envioLote = lote.lotShipping?.expense;
  const pendiente = lotePendiente(lote);
  // Envío repartido sobre las cartas ya cargadas (desde Gastos -> Recalcular).
  const envioUsd = lote.items.reduce((a, i) => a + Number(i.envioUsd ?? 0), 0);
  // Cartas que todavía se pueden vender con el lote.
  const vendibles = cartasVendibles(lote);

  return (
    <div className={`bg-surface border rounded-lg p-4 ${pendiente ? "border-gold-soft" : "border-border"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium truncate">
            {lote.lotName || "Lote sin nombre"}
            {desarmado && <span className="ml-2 text-xs font-normal text-ink-muted">(desarmado)</span>}
          </p>
          <p className="text-xs text-ink-muted">
            {lote.seller.name} · {fechaCorta(lote.date)}
          </p>
          {lote.lotSet && (
            <p className="text-xs text-gold-dark truncate" title="Lote completo de esta colección">
              {[lote.lotSet, insertsDeLote(lote), lote.lotParallel].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button onClick={onEditar} className="text-ink-muted hover:text-ink text-sm" title="Editar lote">
            ✎
          </button>
          <button onClick={onEliminar} className="text-ink-muted hover:text-negative text-sm" title="Eliminar lote">
            ✕
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
        <div>
          <span className="block text-xs text-ink-muted">Precio del lote</span>
          {sym} {montoCorto(total)}
          <span className="block text-xs text-ink-muted">≈ US$ {montoCorto(aUsd(lote, total))}</span>
        </div>
        <div>
          <span className="block text-xs text-ink-muted">Cartas</span>
          {cargadas}
          {cantidad ? ` de ${cantidad}` : ""}
          {lote.lotMissingQty > 0 && (
            <span className="block text-xs text-negative">{lote.lotMissingQty} no llegaron</span>
          )}
        </div>
        <div>
          <span className="block text-xs text-ink-muted">Por carta (sin envío)</span>
          {divisor > 0 ? `US$ ${montoCorto(aUsd(lote, total) / divisor)}` : "—"}
          <span className="block text-xs text-ink-muted">
            {envioLote
              ? `+ envío del ${fechaCorta(envioLote.date)}${envioUsd > 0 ? ` (US$ ${montoCorto(envioUsd)} asignado)` : ""}`
              : envioUsd > 0
                ? `+ envío repartido US$ ${montoCorto(envioUsd)}`
                : "envío: sin asignar (Gastos → Recalcular)"}
          </span>
        </div>
      </div>

      {cargadas > 0 && (
        <p className="mt-2 text-xs text-ink-muted truncate" title={lote.items.map((i) => i.product.player || i.product.name).join(", ")}>
          {lote.items.map((i) => i.product.player || i.product.name).join(", ")}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          onClick={onCargar}
          disabled={lugarEnLote(lote) === 0}
          className="bg-ink text-white rounded-md px-3 py-1.5 text-xs font-medium hover:bg-ink-soft disabled:opacity-40"
          title={lugarEnLote(lote) === 0 ? "El lote no tiene espacios: todas sus cartas están cargadas o no llegaron" : undefined}
        >
          + Cargar cartas
        </button>
        <button
          onClick={() => onDesarmar(!desarmado)}
          disabled={!desarmado && !sePuedeDesarmar}
          className="border border-border rounded-md px-3 py-1.5 text-xs hover:border-ink/40 disabled:opacity-40"
          title={
            desarmado
              ? "Volver a manejarlo como lote"
              : sePuedeDesarmar
                ? "Las cartas pasan a venderse sueltas y el lote deja de aparecer acá"
                : "Primero cargá todas sus cartas (o marcá las que no llegaron)"
          }
        >
          {desarmado ? "Volver a armar" : "Desarmar lote"}
        </button>
        <button
          onClick={onVender}
          disabled={desarmado || vendibles.length === 0}
          className="border border-border rounded-md px-3 py-1.5 text-xs hover:border-ink/40 disabled:opacity-40"
          title={
            vendibles.length === 0
              ? "El lote no tiene cartas libres: cargá sus cartas o ya se vendieron todas"
              : vendiblesSinLlegar(lote) > 0
                ? "Todavía no llegó: reservar todo el lote para un comprador"
                : "Vender todo el lote junto, a un solo comprador"
          }
        >
          {vendiblesSinLlegar(lote) > 0 ? "Reservar" : "Vender"} lote{vendibles.length > 0 ? ` (${vendibles.length})` : ""}
        </button>
        <div className="flex sm:ml-auto" title="Llegada del lote entero (las cartas ya vendidas no se tocan)">
          {LLEGADAS_LOTE.map((l, i) => (
            <button
              key={l.value}
              type="button"
              disabled={marcando}
              onClick={() => onEstado(l.value)}
              className={`text-xs px-2.5 py-1 border whitespace-nowrap transition-colors disabled:opacity-50 ${
                i === 0 ? "rounded-l-md" : "-ml-px"
              } ${i === LLEGADAS_LOTE.length - 1 ? "rounded-r-md" : ""} ${
                lote.status === l.value ? `${l.activo} font-medium` : "bg-surface text-ink-muted border-border hover:text-ink"
              }`}
            >
              {marcando && lote.status !== l.value ? "…" : l.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * «Vender lote» desde la tarjeta del lote en Compras: arma lo que necesita el
 * modal compartido (cuántas cartas libres hay y lo que costaron).
 */
function VenderLoteDeCompras({
  lote,
  onClose,
  onDone,
}: {
  lote: PurchaseRow;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const vendibles = cartasVendibles(lote);
  return (
    <VenderLoteModal
      purchaseId={lote.id}
      nombre={lote.lotName || "lote"}
      libres={vendibles.length}
      yaVendidas={lote.items.length - vendibles.length}
      sinLlegar={vendiblesSinLlegar(lote)}
      // Lo que costaron: lo pagado al vendedor más su parte del envío.
      costoUsd={vendibles.reduce((a, i) => a + Number(i.unitPriceUsd) * i.quantity + Number(i.envioUsd ?? 0), 0)}
      precio={
        lote.lotSalePrice != null && lote.lotSalePriceCurrency
          ? { amount: Number(lote.lotSalePrice), currency: lote.lotSalePriceCurrency }
          : null
      }
      onClose={onClose}
      onDone={onDone}
    />
  );
}

/**
 * Cargar las cartas que llegaron en un lote. Muestra un espacio por cada carta
 * que falta cargar (cantidad − cargadas − las que no llegaron). «Quitar celda»
 * saca un espacio y lo anota como carta que no llegó: su parte del precio se
 * pierde, porque el lote se sigue dividiendo por la cantidad comprada.
 * Solo se guardan las filas con jugador; las vacías quedan para después.
 */
interface AccionesFilaLote {
  patch: (i: number, p: Partial<CardValues>) => void;
  quitarNoLlego: (i: number) => void;
  quitarFila: (i: number) => void;
}

/** Una fila del modal «Cargar cartas»: solo se redibuja si cambia su carta. */
const FilaCargaLote = memo(function FilaCargaLote({
  card,
  indice,
  numero,
  opts,
  quitar,
  acciones,
}: {
  card: CardDraft;
  indice: number;
  numero: number;
  opts: ChecklistOpts;
  quitar: "no-llego" | "fila" | null;
  acciones: AccionesFilaLote;
}) {
  return (
    <div className="flex items-start gap-2">
      <span className="text-xs text-ink-muted w-7 shrink-0 text-right pt-2.5">{numero}.</span>
      <div className={`grid grid-cols-2 ${esPokemon(card.sport) ? "md:grid-cols-7" : "md:grid-cols-5"} gap-2 flex-1`}>
        <CardFields
          card={card}
          onChange={(p) => acciones.patch(indice, p)}
          opts={opts}
          cls={modalInputCls}
          listasCompartidas
        />
      </div>
      {quitar === "no-llego" && (
        <button
          type="button"
          onClick={() => acciones.quitarNoLlego(indice)}
          className="text-ink-muted hover:text-negative px-1 pt-2"
          title="Quitar esta celda: la carta no llegó"
        >
          ✕
        </button>
      )}
      {quitar === "fila" && (
        <button
          type="button"
          onClick={() => acciones.quitarFila(indice)}
          className="text-ink-muted hover:text-negative px-1 pt-2"
          title="Quitar esta fila"
        >
          ✕
        </button>
      )}
    </div>
  );
});

function CargarLoteModal({
  lote,
  opts,
  onClose,
  onDone,
}: {
  lote: PurchaseRow;
  opts: ChecklistOpts;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const cargadas = lote.items.length;
  const lugares = lugarEnLote(lote);
  // Las filas nuevas ya vienen con la colección: la del lote si es un lote
  // completo, o la de la última carta cargada. Así solo se escribe el jugador.
  const ultima = lote.items[lote.items.length - 1]?.product;
  const base: Partial<CardValues> | undefined = lote.lotSet
    ? {
        sport: lote.lotSport ?? "",
        set: lote.lotSet,
        insertName: lote.lotInsert ?? "",
        parallel: lote.lotParallel ?? "",
      }
    : ultima
      ? { sport: ultima.sport ?? "", set: ultima.set ?? "" }
      : undefined;
  const [cards, setCards] = useState<CardDraft[]>(() =>
    Array.from({ length: lote.lotQuantity != null ? lugares : 1 }, () => newCard(base))
  );
  // Celdas quitadas en esta carga = cartas que no llegaron.
  const [noLlegaron, setNoLlegaron] = useState(0);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Las filas reciben siempre este mismo objeto (solo usa los setters, que no
  // cambian): al escribir en una, solo esa se vuelve a dibujar. Con 40 filas,
  // redibujarlas todas trababa el tipeo.
  const accionesFila = useMemo<AccionesFilaLote>(
    () => ({
      patch: (i, p) => setCards((cs) => cs.map((c, j) => (j === i ? { ...c, ...p } : c))),
      quitarNoLlego: (i) => {
        setCards((cs) => cs.filter((_, j) => j !== i));
        setNoLlegaron((n) => n + 1);
      },
      quitarFila: (i) => setCards((cs) => cs.filter((_, j) => j !== i)),
    }),
    []
  );
  const tieneJugador = (c: CardDraft) => c.player.trim() !== "";
  const completas = cards.filter(tieneJugador);
  const total = totalLote(lote);
  const divisor = divisorLote(lote, completas.length);

  // Quita una celda: la vacía de más abajo (o la última, si están todas completas).
  function quitarCelda() {
    setCards((cs) => {
      if (cs.length === 0) return cs;
      let idx = -1;
      for (let i = cs.length - 1; i >= 0; i--) {
        if (!tieneJugador(cs[i])) {
          idx = i;
          break;
        }
      }
      const quitar = idx === -1 ? cs.length - 1 : idx;
      return cs.filter((_, j) => j !== quitar);
    });
    setNoLlegaron((n) => n + 1);
  }
  function deshacerCelda() {
    setCards((cs) => [...cs, newCard(base)]);
    setNoLlegaron((n) => Math.max(n - 1, 0));
  }

  async function guardar() {
    setErr(null);
    setSaving(true);
    try {
      const guardado = await api.post<{ lotDisassembledAt: string | null }>(`/purchases/lots/${lote.id}/cards`, {
        cards: completas.map(({ uid: _uid, ...c }) => c),
        noLlegaron,
      });
      const partes = [
        completas.length > 0 && `${completas.length} carta(s) agregadas`,
        noLlegaron > 0 && `${noLlegaron} anotada(s) como que no llegaron`,
      ].filter(Boolean);
      onDone(`${partes.join(" y ")}.${avisoSueltas(lote, guardado)}`);
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  const sinLugar = lote.lotQuantity != null && lugares === 0;
  // Con esta carga no queda ninguna por cargar: el lote sin detalle se termina.
  const seCompleta =
    !lote.lotSet &&
    !lote.lotDisassembledAt &&
    lote.lotQuantity != null &&
    !sinLugar &&
    cargadas + completas.length > 0 &&
    completas.length + noLlegaron === lugares;

  return (
    <Modal title={`Cargar cartas · ${lote.lotName || "lote"}`} onClose={onClose} wide>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          {lote.lotQuantity != null && (
            <>
              Lote de <b className="text-ink">{lote.lotQuantity}</b> cartas: {cargadas} cargadas
              {lote.lotMissingQty > 0 && `, ${lote.lotMissingQty} no llegaron`} ·{" "}
              <b className="text-ink">{lugares} espacios para cargar</b>.{" "}
            </>
          )}
          {CURRENCY_SYMBOL[lote.currency]} {montoCorto(total)} / {divisor} ={" "}
          <b className="text-ink">US$ {montoCorto(aUsd(lote, total) / Math.max(divisor, 1))} por carta</b>
          {lote.lotShipping ? ", más su parte del envío" : ""}. Solo se guardan las filas con jugador; las vacías quedan
          para la próxima.
        </p>

        {lote.lotQuantity != null && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={quitarCelda}
              disabled={cards.length === 0}
              className="text-xs border border-negative/40 text-negative rounded-md px-2.5 py-1.5 hover:bg-negative-soft disabled:opacity-40"
              title="Saca un espacio: esa carta no llegó"
            >
              − Quitar celda (no llegó)
            </button>
            {noLlegaron > 0 && (
              <>
                <span className="text-xs text-negative">No llegaron: {noLlegaron}</span>
                <button type="button" onClick={deshacerCelda} className="text-xs text-ink-muted hover:text-ink underline">
                  deshacer
                </button>
              </>
            )}
            <span className="text-xs text-ink-muted ml-auto">
              {completas.length} de {cards.length} completas
            </span>
          </div>
        )}

        {sinLugar ? (
          <p className="text-sm text-ink-muted">Este lote ya no tiene espacios: todas sus cartas están cargadas o no llegaron.</p>
        ) : (
          <div className="space-y-2 max-h-[55vh] overflow-y-auto pr-1">
            <ListasCompartidas firma={firmaDeListas(cards)} opts={opts} />
            {cards.map((card, i) => (
              <FilaCargaLote
                key={card.uid}
                card={card}
                indice={i}
                numero={cargadas + i + 1}
                opts={opts}
                quitar={lote.lotQuantity != null ? "no-llego" : cards.length > 1 ? "fila" : null}
                acciones={accionesFila}
              />
            ))}
          </div>
        )}

        {/* Lote viejo sin cantidad: se agregan filas a mano. */}
        {lote.lotQuantity == null && cards.length < MAX_CARTAS_LOTE && (
          <button
            type="button"
            onClick={() => setCards((cs) => [...cs, newCard(base)])}
            className="text-xs text-gold-dark hover:underline"
          >
            + Otra carta
          </button>
        )}

        {seCompleta && (
          <p className="text-xs text-gold-dark">
            Con estas no queda ninguna por cargar: al guardar, el lote sale de acá y sus cartas pasan a ser individuales.
          </p>
        )}
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">
            Cancelar
          </button>
          <button
            onClick={guardar}
            disabled={saving || (completas.length === 0 && noLlegaron === 0)}
            className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving
              ? "Guardando..."
              : [
                  completas.length > 0 && `Agregar ${completas.length} carta(s)`,
                  noLlegaron > 0 && `anotar ${noLlegaron} que no llegaron`,
                ]
                  .filter(Boolean)
                  .join(" y ") || "Guardar"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Corregir los datos de un lote (precio, cantidad, nombre, fecha). */
function EditarLoteModal({
  lote,
  onClose,
  onCargar,
  onDone,
}: {
  lote: PurchaseRow;
  onClose: () => void;
  onCargar: () => void;
  onDone: (msg: string) => void;
}) {
  const [name, setName] = useState(lote.lotName ?? "");
  const [price, setPrice] = useState(String(Number(lote.lotTotalOriginal ?? 0)));
  const [quantity, setQuantity] = useState(lote.lotQuantity ? String(lote.lotQuantity) : String(lote.items.length || ""));
  const [missing, setMissing] = useState(String(lote.lotMissingQty ?? 0));
  const [date, setDate] = useState(lote.date.slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sym = CURRENCY_SYMBOL[lote.currency];

  async function guardar() {
    setErr(null);
    setSaving(true);
    try {
      const guardado = await api.put<{ lotDisassembledAt: string | null }>(`/purchases/lots/${lote.id}`, {
        name,
        date,
        totalPrice: Number(price),
        quantity: Number(quantity),
        missingQty: Number(missing) || 0,
      });
      onDone(
        (lote.items.length > 0 ? "Lote actualizado: se volvió a repartir el costo." : "Lote actualizado.") +
          avisoSueltas(lote, guardado)
      );
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  return (
    <Modal title="Editar lote" onClose={onClose}>
      <div className="space-y-3">
        <label className="block text-sm">
          <span className="text-ink-muted">Nombre</span>
          <input value={name} onChange={(e) => setName(e.target.value)} className={`${modalInputCls} mt-1`} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm">
            <span className="text-ink-muted">Precio del lote ({sym})</span>
            <input type="number" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className={`${modalInputCls} mt-1`} />
          </label>
          <label className="block text-sm">
            <span className="text-ink-muted">Cantidad de cartas</span>
            <input type="number" min={Math.max(lote.items.length, 1)} value={quantity} onChange={(e) => setQuantity(e.target.value)} className={`${modalInputCls} mt-1`} />
          </label>
          <label className="block text-sm">
            <span className="text-ink-muted">No llegaron</span>
            <input type="number" min={0} value={missing} onChange={(e) => setMissing(e.target.value)} className={`${modalInputCls} mt-1`} />
          </label>
          <label className="block text-sm">
            <span className="text-ink-muted">Fecha</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${modalInputCls} mt-1`} />
          </label>
        </div>
        <p className="text-xs text-ink-muted">
          {lote.seller.name} · {lote.items.length} carta(s) cargadas. Para corregir o quitar una carta, usá ✎ en su fila de la
          tabla.
        </p>
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          <button onClick={onCargar} className="text-sm text-gold-dark hover:underline">
            + Cargar cartas
          </button>
          <div className="flex gap-2">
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
      </div>
    </Modal>
  );
}

/**
 * Editar una carta (o accesorio) desde la tabla de Compras. En un lote el
 * precio no se toca: sale del reparto. Desde acá también se puede quitar.
 */
function EditarItemModal({
  purchase,
  item,
  opts,
  onClose,
  onEliminarCompra,
  onDone,
}: {
  purchase: CompraDeFila;
  item: PurchaseRow["items"][number];
  opts: ChecklistOpts;
  onClose: () => void;
  // Sin esto no se ofrece borrar la compra (ej: al editar desde Inventario).
  onEliminarCompra?: () => void;
  onDone: (msg: string) => void;
}) {
  const esAccesorio = item.product.type !== "CARTA";
  const [card, setCard] = useState<CardValues>({
    player: item.product.player ?? item.product.name,
    set: item.product.set ?? "",
    cardNumber: item.product.cardNumber ?? "",
    language: item.product.language ?? "",
    insertName: item.product.insertName ?? "",
    parallel: item.product.parallel ?? "",
    sport: item.product.sport ?? "",
  });
  const [name, setName] = useState(item.product.name);
  const [description, setDescription] = useState(item.product.description ?? "");
  const [price, setPrice] = useState(String(Number(item.unitPriceOriginal)));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sym = CURRENCY_SYMBOL[purchase.currency];

  async function guardar() {
    setErr(null);
    setSaving(true);
    try {
      await api.put(`/purchases/items/${item.id}`, {
        ...(esAccesorio ? { name, description } : { ...card, language: esPokemon(card.sport) ? card.language : "" }),
        ...(purchase.isLot ? {} : { unitPriceOriginal: Number(price) }),
      });
      onDone(esAccesorio ? "Producto actualizado" : "Carta actualizada");
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  return (
    <Modal title={esAccesorio ? "Editar producto" : "Editar carta"} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          {purchase.seller.name} · {fechaCorta(purchase.date)}
          {purchase.isLot && ` · Lote${purchase.lotName ? ` «${purchase.lotName}»` : ""}`}
        </p>
        {esAccesorio ? (
          <>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre del producto" className={modalInputCls} />
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Descripción (opcional)" className={modalInputCls} />
          </>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <CardFields card={card} onChange={(p) => setCard((c) => ({ ...c, ...p }))} opts={opts} cls={modalInputCls} />
          </div>
        )}
        {purchase.isLot ? (
          <p className="text-xs text-ink-muted">
            El precio sale del reparto del lote ({sym} {montoCorto(Number(item.unitPriceOriginal))}). Para cambiarlo, editá el lote.
          </p>
        ) : (
          <label className="block text-sm">
            <span className="text-ink-muted">Precio pagado {item.quantity > 1 ? "por unidad " : ""}({sym})</span>
            <input type="number" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className={`${modalInputCls} mt-1`} />
          </label>
        )}
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          {onEliminarCompra && (purchase.isLot || purchase.itemsCount > 1) ? (
            <button onClick={onEliminarCompra} disabled={saving} className="text-sm text-negative hover:underline disabled:opacity-50">
              {purchase.isLot ? "Eliminar lote completo" : `Eliminar compra completa (${purchase.itemsCount} cartas)`}
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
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
      </div>
    </Modal>
  );
}

/** Lo que devuelve GET /products/:id que hace falta para editar la carta. */
interface ProductoParaEditar extends Omit<ItemCompra["product"], "saleItems"> {
  isGift?: boolean;
  saleItems?: { id: string }[];
  purchaseItems: (Omit<ItemCompra, "product"> & {
    purchase: Omit<CompraDeFila, "itemsCount"> & { _count: { items: number } };
  })[];
}

/** Editar una carta de regalo: solo sus datos, porque no tiene compra ni precio pagado. */
function EditarRegaloModal({
  producto,
  opts,
  onClose,
  onDone,
}: {
  producto: ProductoParaEditar;
  opts: ChecklistOpts;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [card, setCard] = useState<CardValues>({
    player: producto.player ?? producto.name,
    set: producto.set ?? "",
    cardNumber: producto.cardNumber ?? "",
    language: producto.language ?? "",
    insertName: producto.insertName ?? "",
    parallel: producto.parallel ?? "",
    sport: producto.sport ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const conVenta = (producto.saleItems?.length ?? 0) > 0;

  async function hacer(accion: () => Promise<unknown>, msg: string) {
    setErr(null);
    setSaving(true);
    try {
      await accion();
      onDone(msg);
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }
  function guardar() {
    const player = card.player.trim();
    if (!player) return setErr("Cargá el nombre del jugador.");
    if (!card.sport) return setErr("Elegí la categoría.");
    const pokemon = esPokemon(card.sport);
    hacer(
      () =>
        api.put(`/products/${producto.id}`, {
          name: player,
          player,
          sport: card.sport,
          set: card.set.trim() || null,
          cardNumber: (pokemon && card.cardNumber.trim()) || null,
          language: (pokemon && card.language) || null,
          insertName: card.insertName.trim() || "Base",
          parallel: card.parallel.trim() || null,
        }),
      "Carta actualizada"
    );
  }

  return (
    <Modal title="Editar carta de regalo" onClose={onClose}>
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <CardFields card={card} onChange={(p) => setCard((c) => ({ ...c, ...p }))} opts={opts} cls={modalInputCls} />
        </div>
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          {conVenta ? (
            <span className="text-xs text-ink-muted self-center">Para borrarla, anulá antes su venta.</span>
          ) : (
            <button
              onClick={() =>
                confirm("¿Borrar esta carta de regalo? No se puede deshacer.") &&
                hacer(() => api.del(`/products/${producto.id}`), "Carta borrada")
              }
              disabled={saving}
              className="text-sm text-negative hover:underline disabled:opacity-50"
            >
              Borrar carta
            </button>
          )}
          <div className="flex gap-2">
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
      </div>
    </Modal>
  );
}

/**
 * Editar una carta desde Inventario: la misma ventana que en Compras (mismos
 * campos y sugerencias), cargando lo que necesita a partir de la carta.
 */
export function EditarCartaModal({
  productId,
  onClose,
  onDone,
}: {
  productId: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [producto, setProducto] = useState<ProductoParaEditar | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const opts = useSugerenciasDeCarta();

  useEffect(() => {
    api.get<ProductoParaEditar>(`/products/${productId}`).then(setProducto).catch((e) => setErr(e.message));
  }, [productId]);

  if (producto?.isGift) return <EditarRegaloModal producto={producto} opts={opts} onClose={onClose} onDone={onDone} />;
  const item = producto?.purchaseItems[producto.purchaseItems.length - 1];
  if (!producto || !item) {
    return (
      <Modal title="Editar carta" onClose={onClose}>
        <p className={`text-sm ${err || producto ? "text-negative" : "text-ink-muted"}`}>
          {err ?? (producto ? "Este producto no está en ninguna compra, así que no se puede editar." : "Cargando...")}
        </p>
      </Modal>
    );
  }
  const { _count, ...purchase } = item.purchase;
  return (
    <EditarItemModal
      purchase={{ ...purchase, itemsCount: _count.items }}
      item={{ ...item, product: producto }}
      opts={opts}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

function ImportChecklistModal({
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

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
        active ? "bg-ink text-white border-ink" : "bg-surface text-ink-muted border-border hover:border-ink/40"
      }`}
    >
      {children}
    </button>
  );
}

