import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../api/client";
import { traerTasa, type Tasa } from "../../api/tasas";
import { CARD_CATEGORIES, type Currency, type PurchaseItemStatus, type Seller, type WishAlert } from "../../api/types";
import { ComboBox } from "../../components/ComboBox";
import { TopBar } from "../../components/TopBar";
import { montoCorto, tasaCorta } from "../../format";
import { useAviso } from "../../useAviso";
import { useAvisoYuanes } from "../../components/AvisoYuanes";
import { usePaginacion } from "../../usePaginacion";
import { etiquetaVendedor, porFrecuencia } from "../../vendedores";
import { DRAFT_KEY, type Draft, valeLaPena, leerBorrador, borrarBorrador } from "./borrador";
import { emptyForm, esPokemon, newCard } from "./cartas";
import { CardFields } from "./components/CardFields";
import { CargarLoteModal } from "./components/CargarLoteModal";
import { EditarItemModal } from "./components/EditarCartaModal";
import { EditarLoteModal } from "./components/EditarLoteModal";
import { ImportChecklistModal } from "./components/ImportChecklistModal";
import { ListadoCompras } from "./components/ListadoCompras";
import { VenderLoteDeCompras } from "./components/VenderLoteDeCompras";
import { STATUS_LABELS, MAX_CARTAS_LOTE, inputCls } from "./constantes";
import { useOpcionesDeCarta } from "./hooks/useOpcionesDeCarta";
import { parsearJugadores, cartasPorInsert } from "./lotes";
import type { TipoForm, PurchaseRow, CardSetRef, EstadoLlegadaLote, CardDraft, ItemCompra, CompraDeFila, PaginaCompras, AccionesListado } from "./tipos";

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
  // De dónde salió la tasa que se muestra (promedio del saldo, blue, última cargada).
  const [fuenteTasa, setFuenteTasa] = useState<Tasa | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [flash, avisar] = useAviso();
  const yuanes = useAvisoYuanes();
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
    // La tasa ya no se escribe a mano: siempre la vigente de la moneda del
    // formulario (también si se restauró un borrador con otra).
    if (form.currency !== "USD") refrescarTasa(form.currency);
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  /**
   * Trae la tasa vigente de la moneda: CNY = promedio del saldo de yuanes (o la
   * última cargada si no hay saldo), ARS = blue venta de dolarhoy.
   */
  function refrescarTasa(currency: Exclude<Currency, "USD">) {
    setFuenteTasa(null);
    traerTasa(currency)
      .then((t) => {
        setFuenteTasa(t);
        setForm((f) => (f.currency === currency ? { ...f, unitsPerUsd: t.unidadesPorDolar ? String(t.unidadesPorDolar) : "" } : f));
      })
      .catch(() => undefined);
  }

  function cambiarMoneda(currency: Currency) {
    patch({ currency });
    if (currency !== "USD") refrescarTasa(currency);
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
        if (form.currency === "CNY") yuanes.revisar();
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
        if (form.currency === "CNY") yuanes.revisar();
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
        if (form.currency === "CNY") yuanes.revisar();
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
      if (form.currency === "CNY") yuanes.revisar();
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

  // Llegada de un lote entero. Los que van en un envío de Card Hobby o de
  // Página amarilla también se marcan desde Gastos -> Llegadas; los que no
  // tienen envío repartido solo se pueden marcar desde acá.
  async function marcarLlegadaLote(lote: PurchaseRow, status: EstadoLlegadaLote) {
    if (status === lote.status) return;
    setError(null);
    setMarcandoLote(lote.id);
    // El botón cambia al toque; si el servidor da error, vuelve a como estaba.
    const conEstado = (s: EstadoLlegadaLote | PurchaseRow["status"]) =>
      setLotes((ls) => ls.map((l) => (l.id === lote.id ? { ...l, status: s } : l)));
    conEstado(status);
    try {
      await api.put(`/purchases/${lote.id}/status`, { status });
      loadPurchases();
      avisar(`«${lote.lotName || "Lote"}»: ${STATUS_LABELS[status].toLowerCase()}`);
    } catch (err: any) {
      conEstado(lote.status);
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
          `Se puede volver a armar desde «Mostrar también los terminados y ocultos».`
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

  async function ocultarLote(lote: PurchaseRow, ocultar: boolean) {
    const nombre = lote.lotName || "Lote";
    setError(null);
    try {
      await api.put(`/purchases/lots/${lote.id}/hidden`, { hidden: ocultar });
      loadPurchases();
      avisar(
        ocultar
          ? `«${nombre}» oculto: está en «Mostrar también los terminados y ocultos»`
          : `«${nombre}» se vuelve a mostrar`
      );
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
    ocultarLote,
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
          <TasaDeLaCompra
            currency={form.currency}
            unitsPerUsd={form.unitsPerUsd}
            fuente={fuenteTasa}
            onManual={(v) => patch({ unitsPerUsd: v })}
          />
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

        {yuanes.aviso}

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

/**
 * La tasa de la compra, solo a la vista: la pone el sistema (promedio del
 * saldo de yuanes, blue de dolarhoy o la última cargada). Únicamente si no hay
 * ninguna se deja escribir, para no trabar la carga.
 */
function TasaDeLaCompra({
  currency,
  unitsPerUsd,
  fuente,
  onManual,
}: {
  currency: Currency;
  unitsPerUsd: string;
  fuente: Tasa | null;
  onManual: (v: string) => void;
}) {
  const caja = "col-span-2 flex flex-col justify-center min-w-0 rounded-md bg-paper/60 border border-border px-3 py-1.5";
  if (currency === "USD") return <div className={`${caja} text-xs text-ink-muted`}>En dólares: sin tasa</div>;
  const units = Number(unitsPerUsd);
  if (!(units > 0)) {
    if (!fuente) return <div className={`${caja} text-xs text-ink-muted`}>Buscando la tasa…</div>;
    return (
      <div className="col-span-2 flex items-center gap-1 min-w-0">
        <span className="text-xs text-ink-muted whitespace-nowrap">1 USD =</span>
        <input
          type="number"
          step="0.0001"
          value={unitsPerUsd}
          onChange={(e) => onManual(e.target.value)}
          placeholder="No hay tasa: cargala"
          className={`${inputCls} w-full`}
        />
        <span className="text-xs text-ink-muted">{currency}</span>
      </div>
    );
  }
  const origen = fuente?.delSaldo
    ? "promedio de tu saldo de yuanes"
    : fuente?.deDolarhoy
      ? "dólar blue de hoy"
      : currency === "CNY"
        ? "sin saldo de yuanes: última tasa cargada"
        : "última tasa cargada";
  return (
    <div className={caja} title={`Cuántos ${currency} equivalen a 1 USD`}>
      <span className="text-sm">
        1 USD = <b>{currency === "CNY" ? tasaCorta(units) : montoCorto(units)}</b> {currency === "CNY" ? "¥" : "$"}
      </span>
      <span className="text-[11px] text-ink-muted leading-tight">{origen}</span>
    </div>
  );
}
