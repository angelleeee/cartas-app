import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { CARD_CATEGORIES } from "../api/types";
import type { Currency, PurchaseItemStatus, Seller } from "../api/types";
import { TopBar } from "../components/TopBar";
import { ComboBox } from "../components/ComboBox";
import { Modal } from "../components/Modal";

// Qué se compró: una carta (con colección/insert/paralela) o un accesorio
// (toploaders, sobres, cajas...), que se carga mucho más simple.
type TipoCompra = "CARTA" | "ACCESORIO";
// En el formulario además se puede cargar un lote sin detalle: se paga el
// lote sin saber qué cartas trae y se las agrega cuando llegan.
type TipoForm = TipoCompra | "LOTE";

interface PurchaseRow {
  id: string;
  date: string;
  currency: Currency;
  exchangeRate: number;
  status: PurchaseItemStatus;
  seller: { id: string; name: string };
  // Lote sin detalle: precio total en la moneda de la compra; se divide
  // siempre por la cantidad comprada, lleguen o no todas las cartas.
  isLot: boolean;
  lotName: string | null;
  lotTotalOriginal: number | null;
  lotQuantity: number | null;
  // Cartas del lote que no llegaron: ocupan su lugar pero no van al inventario.
  lotMissingQty: number;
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
      insertName?: string | null;
      parallel?: string | null;
      player?: string | null;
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
}

interface RateInfo {
  usdPerUnit: number;
  unitsPerUsd: number;
  isDefault?: boolean;
}

// Estado del envío de cada carta: 4 estados manuales. "Vendido" se pone
// solo automáticamente cuando se cobra la venta.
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
// Los 4 estados que se eligen a mano.
const STATUS_MANUALES: PurchaseItemStatus[] = ["COMPRADO", "ENVIADO_DEPOSITO", "RECIBIDO_DEPOSITO", "NO_LLEGADO"];

const STATUS_SELECT_TONE: Partial<Record<PurchaseItemStatus, string>> = {
  COMPRADO: "border-border text-ink-muted",
  ENVIADO_DEPOSITO: "border-gold-soft text-gold-dark bg-gold-soft/40",
  ENVIADO_ARGENTINA: "border-gold-soft text-gold-dark bg-gold-soft/40",
  RECIBIDO_DEPOSITO: "border-positive/30 text-positive bg-positive-soft",
  RECIBIDO_ARGENTINA: "border-positive/30 text-positive bg-positive-soft",
  DISPONIBLE: "border-positive/30 text-positive bg-positive-soft",
  NO_LLEGADO: "border-negative/30 text-negative bg-negative-soft",
  VENDIDO: "border-ink text-ink",
};

const CURRENCY_SYMBOL: Record<Currency, string> = { CNY: "¥", USD: "US$", ARS: "$" };

const emptyForm = (rateUnitsPerUsd: string) => ({
  // Se conservan entre cargas para agilizar (mismo vendedor/tanda):
  tipo: "CARTA" as TipoForm,
  sellerId: "",
  date: new Date().toISOString().slice(0, 10),
  status: "COMPRADO" as PurchaseItemStatus,
  currency: "CNY" as Currency,
  unitsPerUsd: rateUnitsPerUsd,
  // Precio pagado por TODO el lote; se reparte entre las cartas.
  price: "",
  // Solo para accesorios: se cargan con nombre y descripción, sin colección.
  accName: "",
  accDescription: "",
  // Solo para lotes sin detalle.
  lotName: "",
});

// Una carta del lote. Un lote puede traer cartas de distintas colecciones y
// jugadores, así que cada una tiene sus propios datos.
interface CardValues {
  player: string;
  set: string;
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

let nextCardUid = 1;
const newCard = (base?: Partial<CardValues>): CardDraft => ({
  player: "",
  set: "",
  insertName: "",
  parallel: "",
  sport: "",
  ...base,
  uid: nextCardUid++,
});

const MAX_CARTAS_LOTE = 50;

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
// Pendiente = todavía no se cargaron todas sus cartas.
const lotePendiente = (p: PurchaseRow) =>
  p.lotQuantity != null ? lugarEnLote(p) > 0 : p.items.length === 0;
const fechaCorta = (d: string) => new Date(d).toLocaleDateString("es-AR", { timeZone: "UTC" });

export function Compras() {
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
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
  const [flash, setFlash] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  // Lotes sin detalle
  const [verLotesCompletos, setVerLotesCompletos] = useState(false);
  const [cargarLote, setCargarLote] = useState<PurchaseRow | null>(null);
  const [editarLote, setEditarLote] = useState<PurchaseRow | null>(null);
  // Carta que se está editando desde la tabla
  const [editarItem, setEditarItem] = useState<{ p: PurchaseRow; item: PurchaseRow["items"][number] } | null>(null);

  // Filtros de la tabla
  const [monthFilter, setMonthFilter] = useState(new Date().toISOString().slice(0, 7));
  const [statusFilter, setStatusFilter] = useState<PurchaseItemStatus | "TODOS">("TODOS");

  function loadPurchases() {
    api
      .get<PurchaseRow[]>("/purchases")
      .then(setPurchases)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar las compras."));
  }
  function loadSets() {
    api.get<CardSetRef[]>("/checklists/sets").then(setSets).catch(() => undefined);
  }

  useEffect(() => {
    api.get<Seller[]>("/sellers").then(setSellers).catch(() => undefined);
    loadPurchases();
    loadSets();
    api
      .get<RateInfo>("/exchange-rate?from=CNY")
      .then((r) => {
        const units = String(r.unitsPerUsd);
        // Si el borrador traía una tasa escrita a mano, no se pisa.
        setForm((f) => (f.unitsPerUsd ? f : { ...f, unitsPerUsd: units }));
      })
      .catch(() => undefined);
  }, []);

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
  const esAccesorio = form.tipo === "ACCESORIO";
  const esLote = form.tipo === "LOTE";
  const esCarta = form.tipo === "CARTA";
  // Unidades sobre las que se reparte el monto pagado: cartas del lote, la
  // cantidad del accesorio, o la cantidad comprada del lote sin detalle.
  const unidades = esAccesorio
    ? Math.max(Math.floor(Number(qtyText)) || 1, 1)
    : esLote
      ? Math.max(Math.floor(Number(qtyText)) || 0, 0)
      : cards.length;

  function cambiarTipo(tipo: TipoForm) {
    patch({ tipo });
    // La cantidad significa algo distinto en cada tipo.
    setQtyText(tipo === "CARTA" ? String(cards.length) : tipo === "LOTE" ? "" : "1");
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
  // tipear (y de paso escribirlos siempre igual). Salen de las compras que ya
  // están en pantalla, así que la lista se actualiza sola al guardar una carta.
  const playersBySport = useMemo(() => {
    const todos = new Set<string>();
    const porDeporte = new Map<string, Set<string>>();
    for (const p of purchases) {
      for (const it of p.items) {
        const name = it.product.player?.trim();
        if (!name) continue; // accesorios y lotes sin detalle
        todos.add(name);
        const sp = (it.product.sport ?? "").trim().toLowerCase();
        if (!sp) continue;
        if (!porDeporte.has(sp)) porDeporte.set(sp, new Set());
        porDeporte.get(sp)!.add(name);
      }
    }
    const ordenar = (set: Set<string>) => [...set].sort((a, b) => a.localeCompare(b, "es"));
    return { todos: ordenar(todos), porDeporte: new Map([...porDeporte].map(([k, v]) => [k, ordenar(v)])) };
  }, [purchases]);

  // Con una categoría elegida se muestran solo sus jugadores; si esa categoría
  // todavía no tiene ninguno (o la carta está mal etiquetada), se cae a la
  // lista completa para no esconder un nombre que sí existe.
  const playerOptionsFor = (sport: string) => {
    const sp = sport.trim().toLowerCase();
    const delDeporte = sp ? playersBySport.porDeporte.get(sp) : undefined;
    return delDeporte?.length ? delDeporte : playersBySport.todos;
  };

  const checklist: ChecklistOpts = { setOptionsFor, playerOptionsFor, findSet, allInserts, allParallels };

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
      await api.post("/exchange-rate", { from: "CNY", unitsPerUsd: units });
      setFlash(`Tasa guardada: 1 USD = ${units} CNY`);
      setTimeout(() => setFlash(null), 2500);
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
          status: form.status,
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
          status: form.status,
          items: [
            {
              quantity: cantidad,
              // El monto es lo pagado por todo; se guarda el precio unitario.
              unitPriceOriginal: Number(form.price) / cantidad,
              status: form.status,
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
        setFlash(`Producto agregado: ${form.accName.trim()}`);
        setTimeout(() => setFlash(null), 2000);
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
        status: form.status,
        items: cards.map((c, i) => {
          // Sin insert = carta base.
          const insertName = c.insertName.trim() || "Base";
          return {
            quantity: 1,
            unitPriceOriginal: i === quantity - 1 ? lastPrice : unitPrice,
            status: form.status,
            product: {
              type: "CARTA",
              name: c.player.trim(),
              quantity: 1,
              sport: c.sport || null,
              set: c.set.trim() || null,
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
      setFlash(quantity > 1 ? `${quantity} cartas agregadas` : `Carta agregada: ${first.player.trim()}`);
      setTimeout(() => setFlash(null), 2000);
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

  async function cambiarEstado(itemId: string, status: PurchaseItemStatus) {
    setError(null);
    try {
      await api.put(`/purchases/items/${itemId}/status`, { status });
      loadPurchases();
    } catch (err: any) {
      setError(err.message);
    }
  }

  // Quita una sola carta de su compra (y del inventario). Si era la única de
  // una compra común, la compra se borra; en un lote se vuelve a repartir.
  async function quitarItem(p: PurchaseRow, item: PurchaseRow["items"][number]) {
    setError(null);
    const nombre = item.product.player || item.product.name;
    const aviso = p.isLot
      ? `¿Quitar «${nombre}» del lote? Sale del inventario y el costo se reparte de nuevo.`
      : p.items.length === 1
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

  // Estado de todo el lote (y de las cartas ya cargadas en él).
  async function cambiarEstadoLote(purchaseId: string, status: PurchaseItemStatus) {
    setError(null);
    try {
      await api.put(`/purchases/${purchaseId}/status`, { status });
      loadPurchases();
    } catch (err: any) {
      setError(err.message);
    }
  }

  function avisar(msg: string) {
    setFlash(msg);
    setTimeout(() => setFlash(null), 2500);
  }

  const lotes = useMemo(() => purchases.filter((p) => p.isLot), [purchases]);
  const lotesVisibles = verLotesCompletos ? lotes : lotes.filter(lotePendiente);

  // Aplanar a filas por carta y aplicar filtros de mes/estado
  const rows = useMemo(() => {
    return purchases
      .filter((p) => p.date.slice(0, 7) === monthFilter)
      .flatMap((p) =>
        p.items.map((item) => ({ p, item }))
      )
      .filter(({ item }) => statusFilter === "TODOS" || item.status === statusFilter);
  }, [purchases, monthFilter, statusFilter]);

  // Conteo por estado (del mes filtrado) para las chips
  const statusCounts = useMemo(() => {
    const counts: Partial<Record<PurchaseItemStatus, number>> = {};
    purchases
      .filter((p) => p.date.slice(0, 7) === monthFilter)
      .forEach((p) => p.items.forEach((i) => (counts[i.status] = (counts[i.status] ?? 0) + i.quantity)));
    return counts;
  }, [purchases, monthFilter]);

  // Lotes del mes con cartas por cargar: la parte de su precio que todavía no
  // está en ninguna carta no aparece en la tabla, pero la plata ya se gastó,
  // así que cuenta en los totales (en la moneda de la compra).
  const restoLotesMes = useMemo(
    () =>
      purchases
        .filter(
          (p) =>
            p.isLot &&
            p.date.slice(0, 7) === monthFilter &&
            (statusFilter === "TODOS" || p.status === statusFilter)
        )
        .map((p) => ({
          p,
          resto: Math.max(totalLote(p) - p.items.reduce((a, i) => a + Number(i.unitPriceOriginal) * i.quantity, 0), 0),
        }))
        .filter((x) => x.resto > 0.001),
    [purchases, monthFilter, statusFilter]
  );

  // Totales del mes con el envío repartido incluido, para que coincidan con lo
  // que muestra cada fila.
  const totalMesCny = useMemo(
    () =>
      rows.reduce((acc, { p, item }) => {
        if (p.currency !== "CNY") return acc;
        const tasa = Number(p.exchangeRate) || 1;
        return acc + item.unitPriceOriginal * item.quantity + Number(item.envioUsd ?? 0) / tasa;
      }, 0) +
      restoLotesMes.filter(({ p }) => p.currency === "CNY").reduce((acc, x) => acc + x.resto, 0),
    [rows, restoLotesMes]
  );
  const totalMesUsd = useMemo(
    () =>
      rows.reduce(
        (acc, { item }) => acc + Number(item.unitPriceUsd) * item.quantity + Number(item.envioUsd ?? 0),
        0
      ) + restoLotesMes.reduce((acc, { p, resto }) => acc + aUsd(p, resto), 0),
    [rows, restoLotesMes]
  );

  const inputCls =
    "border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40";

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
            <option value="LOTE">Lote sin detalle</option>
            <option value="ACCESORIO">Accesorios</option>
          </select>
          <select value={form.sellerId} onChange={(e) => patch({ sellerId: e.target.value })} className={inputCls}>
            <option value="">Vendedor...</option>
            {sellers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <input type="date" value={form.date} onChange={(e) => patch({ date: e.target.value })} className={inputCls} />
          <select
            value={form.status}
            onChange={(e) => patch({ status: e.target.value as PurchaseItemStatus })}
            className={inputCls}
          >
            {STATUS_MANUALES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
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

        {/* Fila 2 (cartas): una fila por carta del lote (selectores contextuales tipo checklist) */}
        {esCarta && (
        <div className="space-y-2">
          {cards.map((card, i) => {
            return (
              <div key={card.uid} className="flex items-start md:items-center gap-2" onFocus={() => setActiveIdx(i)}>
                {cards.length > 1 && (
                  <span className="text-xs text-ink-muted w-5 shrink-0 text-right">{i + 1}.</span>
                )}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3 flex-1">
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
            placeholder={esLote ? "Cantidad de cartas" : undefined}
            onChange={(e) => (esCarta ? onQtyChange(e.target.value) : setQtyText(e.target.value))}
            onBlur={() => esCarta && setQtyText(String(cards.length))}
            className={inputCls}
            title={
              esAccesorio
                ? "Cantidad de unidades"
                : esLote
                  ? "Cuántas cartas compraste en el lote: el precio se divide por esta cantidad"
                  : "Cantidad de cartas del lote"
            }
          />
          <input
            type="number"
            step="0.01"
            placeholder={esAccesorio ? "Monto pagado (total)" : esLote ? "Precio del lote" : "Precio pagado (total)"}
            value={form.price}
            onChange={(e) => patch({ price: e.target.value })}
            className={inputCls}
          />
          <select
            value={form.currency}
            onChange={(e) => patch({ currency: e.target.value as Currency })}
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
              title="Cuántos CNY equivalen a 1 USD"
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
                ≈ US$ {usdPreview.toFixed(2)}
                {unidades > 1 && (
                  <span className="block text-xs">US$ {(usdPreview / unidades).toFixed(2)} c/u</span>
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
            {saving ? "Guardando..." : esAccesorio ? "Agregar producto" : esLote ? "Agregar lote" : "Agregar carta"}
          </button>
          {flash && <span className="text-positive text-sm">✓ {flash}</span>}
          {error && <span className="text-negative text-sm">{error}</span>}
        </div>
      </form>

      {/* ---------- Lotes sin detalle ---------- */}
      {lotes.length > 0 && (
        <section className="mb-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h2 className="font-medium">
              Lotes sin detalle
              <span className="text-sm text-ink-muted font-normal"> · {lotes.filter(lotePendiente).length} por cargar</span>
            </h2>
            <label className="flex items-center gap-1.5 text-xs text-ink-muted">
              <input type="checkbox" checked={verLotesCompletos} onChange={(e) => setVerLotesCompletos(e.target.checked)} />
              Mostrar también los completos
            </label>
          </div>
          {lotesVisibles.length === 0 ? (
            <p className="text-sm text-ink-muted">No hay lotes con cartas por cargar.</p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {lotesVisibles.map((p) => (
                <LoteCard
                  key={p.id}
                  lote={p}
                  onCargar={() => setCargarLote(p)}
                  onEditar={() => setEditarLote(p)}
                  onEliminar={() => eliminar(p.id, true)}
                  onEstado={(s) => cambiarEstadoLote(p.id, s)}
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
            Mes (c/envío): <b className="text-ink">¥ {totalMesCny.toFixed(2)}</b> ·{" "}
            <b className="text-ink">US$ {totalMesUsd.toFixed(2)}</b>
          </span>
        </div>
      </div>

      {/* ---------- Tabla ---------- */}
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
              <th className="px-3 py-2.5 font-medium">Estado</th>
              <th className="px-3 py-2.5 font-medium text-right"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-ink-muted">
                  No hay cartas cargadas para este mes/estado.
                </td>
              </tr>
            )}
            {rows.map(({ p, item }, idx) => {
              const cardName = item.product.player || item.product.name;
              // Costo de la carta = lo pagado al vendedor + la parte del envío
              // que se le repartió desde Gastos.
              const compraOriginal = item.unitPriceOriginal * item.quantity;
              const compraUsd = Number(item.unitPriceUsd) * item.quantity;
              const envioUsd = Number(item.envioUsd ?? 0);
              const tasa = Number(p.exchangeRate) || 1; // USD por 1 unidad de la moneda
              const envioOriginal = envioUsd / tasa;
              return (
                <tr key={`${p.id}-${idx}`} className="border-b border-border last:border-0">
                  <td className="px-3 py-2.5 whitespace-nowrap">{new Date(p.date).toLocaleDateString("es-AR", { timeZone: "UTC" })}</td>
                  <td className="px-3 py-2.5">{p.seller.name}</td>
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
                        : [item.product.set, item.product.insertName, item.product.parallel]
                            .filter(Boolean)
                            .join(" · ") || "—"}
                    </div>
                    {p.isLot && (
                      <button
                        onClick={() => setEditarLote(p)}
                        className="mt-0.5 text-[11px] text-gold-dark hover:underline"
                        title="Ver o corregir el lote"
                      >
                        Lote{p.lotName ? ` «${p.lotName}»` : ""} · {p.items.length} carta(s)
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {CURRENCY_SYMBOL[p.currency]} {(compraOriginal + envioOriginal).toFixed(2)}
                    {envioUsd > 0 && (
                      <div className="text-xs text-ink-muted">
                        {compraOriginal.toFixed(2)} + {envioOriginal.toFixed(2)} envío
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    US$ {(compraUsd + envioUsd).toFixed(2)}
                    {envioUsd > 0 && (
                      <div className="text-xs text-ink-muted">
                        {compraUsd.toFixed(2)} + {envioUsd.toFixed(2)} envío
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    {item.status === "VENDIDO" ? (
                      <span className="inline-block text-xs px-2 py-0.5 rounded-full border bg-ink text-white border-ink" title="Se marca solo al cobrar la venta">
                        Vendido
                      </span>
                    ) : (
                      <select
                        value={STATUS_MANUALES.includes(item.status) ? item.status : "COMPRADO"}
                        onChange={(e) => cambiarEstado(item.id, e.target.value as PurchaseItemStatus)}
                        className={`text-xs border rounded-md px-2 py-1 ${STATUS_SELECT_TONE[item.status] ?? "border-border"}`}
                        title="Cambiar estado del envío"
                      >
                        {STATUS_MANUALES.map((s) => (
                          <option key={s} value={s}>{STATUS_LABELS[s]}</option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <button
                      onClick={() => setEditarItem({ p, item })}
                      className="text-ink-muted hover:text-ink mr-3"
                      title={item.product.type === "ACCESORIO" ? "Editar producto" : "Editar carta"}
                    >
                      ✎
                    </button>
                    <button
                      onClick={() => quitarItem(p, item)}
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

      {importOpen && (
        <ImportChecklistModal
          defaultSet={activeCard.set}
          defaultSport={activeCard.sport}
          onClose={() => setImportOpen(false)}
          onDone={(setName, sport) => {
            setImportOpen(false);
            loadSets();
            patchCard(activeIdx, { set: setName, sport: sport || activeCard.sport });
            setFlash(`Checklist importado: ${setName}`);
            setTimeout(() => setFlash(null), 2500);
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
function CardFields({
  card,
  onChange,
  opts,
  cls,
}: {
  card: CardValues;
  onChange: (p: Partial<CardValues>) => void;
  opts: ChecklistOpts;
  cls: string;
}) {
  const ms = opts.findSet(card.set);
  return (
    <>
      <ComboBox value={card.player} onChange={(v) => onChange({ player: v })} options={opts.playerOptionsFor(card.sport)} placeholder="Nombre jugador" className={cls} />
      <ComboBox value={card.set} onChange={(v) => onChange({ set: v })} options={opts.setOptionsFor(card.sport)} placeholder="Colección" className={cls} />
      <ComboBox value={card.insertName} onChange={(v) => onChange({ insertName: v })} options={ms ? ms.inserts : opts.allInserts} placeholder="Insert (vacío = Base)" className={cls} />
      <ComboBox value={card.parallel} onChange={(v) => onChange({ parallel: v })} options={ms ? ms.parallels : opts.allParallels} placeholder="Paralela (opcional)" className={cls} />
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
  onEstado,
}: {
  lote: PurchaseRow;
  onCargar: () => void;
  onEditar: () => void;
  onEliminar: () => void;
  onEstado: (s: PurchaseItemStatus) => void;
}) {
  const sym = CURRENCY_SYMBOL[lote.currency];
  const total = totalLote(lote);
  const cargadas = lote.items.length;
  const cantidad = lote.lotQuantity;
  const divisor = divisorLote(lote);
  const envioLote = lote.lotShipping?.expense;
  const pendiente = lotePendiente(lote);
  // Envío repartido sobre las cartas ya cargadas (desde Gastos -> Recalcular).
  const envioUsd = lote.items.reduce((a, i) => a + Number(i.envioUsd ?? 0), 0);

  return (
    <div className={`bg-surface border rounded-lg p-4 ${pendiente ? "border-gold-soft" : "border-border"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium truncate">{lote.lotName || "Lote sin nombre"}</p>
          <p className="text-xs text-ink-muted">
            {lote.seller.name} · {fechaCorta(lote.date)}
          </p>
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
          {sym} {total.toFixed(2)}
          <span className="block text-xs text-ink-muted">≈ US$ {aUsd(lote, total).toFixed(2)}</span>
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
          {divisor > 0 ? `US$ ${(aUsd(lote, total) / divisor).toFixed(2)}` : "—"}
          <span className="block text-xs text-ink-muted">
            {envioLote
              ? `+ envío del ${fechaCorta(envioLote.date)}${envioUsd > 0 ? ` (US$ ${envioUsd.toFixed(2)} asignado)` : ""}`
              : envioUsd > 0
                ? `+ envío repartido US$ ${envioUsd.toFixed(2)}`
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
        <select
          value={STATUS_MANUALES.includes(lote.status) ? lote.status : "COMPRADO"}
          onChange={(e) => onEstado(e.target.value as PurchaseItemStatus)}
          className={`text-xs border rounded-md px-2 py-1.5 ${STATUS_SELECT_TONE[lote.status] ?? "border-border"}`}
          title="Estado del envío del lote (se aplica a todas sus cartas)"
        >
          {STATUS_MANUALES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/**
 * Cargar las cartas que llegaron en un lote. Muestra un espacio por cada carta
 * que falta cargar (cantidad − cargadas − las que no llegaron). «Quitar celda»
 * saca un espacio y lo anota como carta que no llegó: su parte del precio se
 * pierde, porque el lote se sigue dividiendo por la cantidad comprada.
 * Solo se guardan las filas con jugador; las vacías quedan para después.
 */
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
  // Las filas nuevas copian categoría/colección de la última carta cargada.
  const ultima = lote.items[lote.items.length - 1]?.product;
  const base = ultima ? { sport: ultima.sport ?? "", set: ultima.set ?? "" } : undefined;
  const [cards, setCards] = useState<CardDraft[]>(() =>
    Array.from({ length: lote.lotQuantity != null ? lugares : 1 }, () => newCard(base))
  );
  // Celdas quitadas en esta carga = cartas que no llegaron.
  const [noLlegaron, setNoLlegaron] = useState(0);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const patchCard = (i: number, p: Partial<CardValues>) =>
    setCards((cs) => cs.map((c, j) => (j === i ? { ...c, ...p } : c)));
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
  function quitarFila(i: number) {
    setCards((cs) => cs.filter((_, j) => j !== i));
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
      await api.post(`/purchases/lots/${lote.id}/cards`, {
        cards: completas.map(({ uid: _uid, ...c }) => c),
        noLlegaron,
      });
      const partes = [
        completas.length > 0 && `${completas.length} carta(s) agregadas`,
        noLlegaron > 0 && `${noLlegaron} anotada(s) como que no llegaron`,
      ].filter(Boolean);
      onDone(`${partes.join(" y ")}.`);
    } catch (e: any) {
      setErr(e.message);
      setSaving(false);
    }
  }

  const sinLugar = lote.lotQuantity != null && lugares === 0;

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
          {CURRENCY_SYMBOL[lote.currency]} {total.toFixed(2)} / {divisor} ={" "}
          <b className="text-ink">US$ {(aUsd(lote, total) / Math.max(divisor, 1)).toFixed(2)} por carta</b>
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
            {cards.map((card, i) => (
              <div key={card.uid} className="flex items-start gap-2">
                <span className="text-xs text-ink-muted w-7 shrink-0 text-right pt-2.5">{cargadas + i + 1}.</span>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2 flex-1">
                  <CardFields card={card} onChange={(p) => patchCard(i, p)} opts={opts} cls={modalInputCls} />
                </div>
                {lote.lotQuantity != null ? (
                  <button
                    type="button"
                    onClick={() => quitarFila(i)}
                    className="text-ink-muted hover:text-negative px-1 pt-2"
                    title="Quitar esta celda: la carta no llegó"
                  >
                    ✕
                  </button>
                ) : (
                  cards.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setCards((cs) => cs.filter((_, j) => j !== i))}
                      className="text-ink-muted hover:text-negative px-1 pt-2"
                      title="Quitar esta fila"
                    >
                      ✕
                    </button>
                  )
                )}
              </div>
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
      await api.put(`/purchases/lots/${lote.id}`, {
        name,
        date,
        totalPrice: Number(price),
        quantity: Number(quantity),
        missingQty: Number(missing) || 0,
      });
      onDone(lote.items.length > 0 ? "Lote actualizado: se volvió a repartir el costo" : "Lote actualizado");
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
  purchase: PurchaseRow;
  item: PurchaseRow["items"][number];
  opts: ChecklistOpts;
  onClose: () => void;
  onEliminarCompra: () => void;
  onDone: (msg: string) => void;
}) {
  const esAccesorio = item.product.type !== "CARTA";
  const [card, setCard] = useState<CardValues>({
    player: item.product.player ?? item.product.name,
    set: item.product.set ?? "",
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
        ...(esAccesorio ? { name, description } : card),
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
            El precio sale del reparto del lote ({sym} {Number(item.unitPriceOriginal).toFixed(2)}). Para cambiarlo, editá el lote.
          </p>
        ) : (
          <label className="block text-sm">
            <span className="text-ink-muted">Precio pagado {item.quantity > 1 ? "por unidad " : ""}({sym})</span>
            <input type="number" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className={`${modalInputCls} mt-1`} />
          </label>
        )}
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          {purchase.isLot || purchase.items.length > 1 ? (
            <button onClick={onEliminarCompra} disabled={saving} className="text-sm text-negative hover:underline disabled:opacity-50">
              {purchase.isLot ? "Eliminar lote completo" : `Eliminar compra completa (${purchase.items.length} cartas)`}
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

