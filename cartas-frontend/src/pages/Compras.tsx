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

interface PurchaseRow {
  id: string;
  date: string;
  currency: Currency;
  exchangeRate: number;
  seller: { name: string };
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
  tipo: "CARTA" as TipoCompra,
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
});

// Una carta del lote. Un lote puede traer cartas de distintas colecciones y
// jugadores, así que cada una tiene sus propios datos.
interface CardDraft {
  uid: number;
  player: string;
  set: string;
  insertName: string;
  parallel: string;
  sport: string;
}

let nextCardUid = 1;
const newCard = (base?: Partial<Omit<CardDraft, "uid">>): CardDraft => ({
  player: "",
  set: "",
  insertName: "",
  parallel: "",
  sport: "",
  ...base,
  uid: nextCardUid++,
});

const MAX_CARTAS_LOTE = 50;

export function Compras() {
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [sets, setSets] = useState<CardSetRef[]>([]);
  const [form, setForm] = useState(emptyForm(""));
  const [cards, setCards] = useState<CardDraft[]>(() => [newCard()]);
  const [qtyText, setQtyText] = useState("1");
  // Carta del lote en la que se está trabajando (para el hint del checklist).
  const [activeIdx, setActiveIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const [savingRate, setSavingRate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);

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
        setForm((f) => ({ ...f, unitsPerUsd: units }));
      })
      .catch(() => undefined);
  }, []);

  const patch = (p: Partial<ReturnType<typeof emptyForm>>) => setForm((f) => ({ ...f, ...p }));
  const esAccesorio = form.tipo === "ACCESORIO";
  // Unidades sobre las que se reparte el monto pagado: cartas del lote, o la
  // cantidad del accesorio.
  const unidades = esAccesorio ? Math.max(Math.floor(Number(qtyText)) || 1, 1) : cards.length;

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

  async function eliminar(purchaseId: string) {
    setError(null);
    if (!confirm("¿Eliminar esta compra? Sus cartas también salen del inventario (salvo las que ya tengan una venta).")) return;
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

  // Aplanar a filas por carta y aplicar filtros de mes/estado
  const rows = useMemo(() => {
    return purchases
      .filter((p) => p.date.slice(0, 7) === monthFilter)
      .flatMap((p) =>
        p.items.map((item, i) => ({ p, item, isFirst: i === 0 }))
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

  // Totales del mes con el envío repartido incluido, para que coincidan con lo
  // que muestra cada fila.
  const totalMesCny = useMemo(
    () =>
      rows.reduce((acc, { p, item }) => {
        if (p.currency !== "CNY") return acc;
        const tasa = Number(p.exchangeRate) || 1;
        return acc + item.unitPriceOriginal * item.quantity + Number(item.envioUsd ?? 0) / tasa;
      }, 0),
    [rows]
  );
  const totalMesUsd = useMemo(
    () =>
      rows.reduce(
        (acc, { item }) => acc + Number(item.unitPriceUsd) * item.quantity + Number(item.envioUsd ?? 0),
        0
      ),
    [rows]
  );

  const inputCls =
    "border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40";

  return (
    <div>
      <TopBar title="Compras" subtitle="Cargá cada carta ganada; se agrupan por mes" />

      {/* ---------- Formulario de carga rápida ---------- */}
      <form onSubmit={submit} className="bg-surface border border-border rounded-lg p-4 mb-6 space-y-3">
        {/* Fila 1: contexto de la tanda */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <select
            value={form.tipo}
            onChange={(e) => patch({ tipo: e.target.value as TipoCompra })}
            className={inputCls}
            title="¿Qué estás cargando?"
          >
            <option value="CARTA">Cartas</option>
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

        {/* Fila 2 (cartas): una fila por carta del lote (selectores contextuales tipo checklist) */}
        {!esAccesorio && (
        <div className="space-y-2">
          {cards.map((card, i) => {
            const ms = findSet(card.set);
            return (
              <div key={card.uid} className="flex items-start md:items-center gap-2" onFocus={() => setActiveIdx(i)}>
                {cards.length > 1 && (
                  <span className="text-xs text-ink-muted w-5 shrink-0 text-right">{i + 1}.</span>
                )}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3 flex-1">
                  <input placeholder="Nombre jugador" value={card.player} onChange={(e) => patchCard(i, { player: e.target.value })} className={inputCls} />
                  <ComboBox value={card.set} onChange={(v) => patchCard(i, { set: v })} options={setOptionsFor(card.sport)} placeholder="Colección" className={inputCls} />
                  <ComboBox value={card.insertName} onChange={(v) => patchCard(i, { insertName: v })} options={ms ? ms.inserts : allInserts} placeholder="Insert (vacío = Base)" className={inputCls} />
                  <ComboBox value={card.parallel} onChange={(v) => patchCard(i, { parallel: v })} options={ms ? ms.parallels : allParallels} placeholder="Paralela (opcional)" className={inputCls} />
                  <select value={card.sport} onChange={(e) => patchCard(i, { sport: e.target.value })} className={inputCls}>
                    <option value="">Categoría...</option>
                    {CARD_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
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

        {!esAccesorio && (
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
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-center">
          <input
            type="number"
            min={1}
            max={esAccesorio ? undefined : MAX_CARTAS_LOTE}
            value={qtyText}
            onChange={(e) => (esAccesorio ? setQtyText(e.target.value) : onQtyChange(e.target.value))}
            onBlur={() => !esAccesorio && setQtyText(String(cards.length))}
            className={inputCls}
            title={esAccesorio ? "Cantidad de unidades" : "Cantidad de cartas del lote"}
          />
          <input
            type="number"
            step="0.01"
            placeholder={esAccesorio ? "Monto pagado (total)" : "Precio pagado (total)"}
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
          <div className="col-span-2 md:col-span-1 flex items-center gap-1">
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
            {saving ? "Guardando..." : esAccesorio ? "Agregar producto" : "Agregar carta"}
          </button>
          {flash && <span className="text-positive text-sm">✓ {flash}</span>}
          {error && <span className="text-negative text-sm">{error}</span>}
        </div>
      </form>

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
            {rows.map(({ p, item, isFirst }, idx) => {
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
                  <td className="px-3 py-2.5 text-right">
                    {isFirst && (
                      <button onClick={() => eliminar(p.id)} className="text-ink-muted hover:text-negative" title="Eliminar compra">
                        ✕
                      </button>
                    )}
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

    </div>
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

