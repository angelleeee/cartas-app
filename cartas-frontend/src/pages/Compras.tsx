import { useEffect, useMemo, useState } from "react";
import { api } from "../api/client";
import { CARD_CATEGORIES } from "../api/types";
import type { Currency, Customer, PurchaseItemStatus, Seller } from "../api/types";
import { TopBar } from "../components/TopBar";
import { ComboBox } from "../components/ComboBox";
import { Modal } from "../components/Modal";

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
    status: PurchaseItemStatus;
    product: {
      id: string;
      name: string;
      sport?: string | null;
      set?: string | null;
      insertName?: string | null;
      parallel?: string | null;
      player?: string | null;
      saleItems: SaleItemRef[];
    };
  }[];
}

interface SaleItemRef {
  id: string;
  unitPriceOriginal: number;
  unitPriceUsd: number;
  sale: {
    id: string;
    status: string;
    buyerName?: string | null;
    buyerContact?: string | null;
    currency: Currency;
    paidDate?: string | null;
  };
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
  sellerId: "",
  date: new Date().toISOString().slice(0, 10),
  status: "COMPRADO" as PurchaseItemStatus,
  currency: "CNY" as Currency,
  unitsPerUsd: rateUnitsPerUsd,
  sport: "",
  set: "",
  // Se limpian en cada carta:
  insertName: "",
  parallel: "",
  player: "",
  quantity: "1",
  price: "",
});

export function Compras() {
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [sets, setSets] = useState<CardSetRef[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [form, setForm] = useState(emptyForm(""));
  const [saving, setSaving] = useState(false);
  const [savingRate, setSavingRate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [sellFor, setSellFor] = useState<{ productId: string; card: string } | null>(null);
  const [payFor, setPayFor] = useState<{ saleId: string; buyer: string; card: string } | null>(null);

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
  function loadCustomers() {
    api.get<Customer[]>("/customers").then(setCustomers).catch(() => undefined);
  }

  useEffect(() => {
    api.get<Seller[]>("/sellers").then(setSellers).catch(() => undefined);
    loadPurchases();
    loadSets();
    loadCustomers();
    api
      .get<RateInfo>("/exchange-rate?from=CNY")
      .then((r) => {
        const units = String(r.unitsPerUsd);
        setForm((f) => ({ ...f, unitsPerUsd: units }));
      })
      .catch(() => undefined);
  }, []);

  const patch = (p: Partial<ReturnType<typeof emptyForm>>) => setForm((f) => ({ ...f, ...p }));

  // ---- Opciones contextuales para los selectores (estilo checklist) ----
  // Colección: si hay un deporte elegido, se filtran las colecciones de ese
  // deporte; si no, se muestran todas.
  const setOptions = useMemo(() => {
    const sp = form.sport.trim().toLowerCase();
    const list = sp ? sets.filter((s) => (s.sport ?? "").toLowerCase() === sp) : sets;
    return list.map((s) => s.name);
  }, [sets, form.sport]);
  // Insert/Paralela: si la colección elegida existe en el checklist, se
  // muestran SOLO sus inserts/paralelas; si es nueva, se sugiere la unión
  // global para no dejar el selector vacío.
  const matchedSet = useMemo(
    () => sets.find((s) => s.name.toLowerCase() === form.set.trim().toLowerCase()),
    [sets, form.set]
  );
  const insertOptions = useMemo(
    () => (matchedSet ? matchedSet.inserts : [...new Set(sets.flatMap((s) => s.inserts))].sort()),
    [matchedSet, sets]
  );
  const parallelOptions = useMemo(
    () => (matchedSet ? matchedSet.parallels : [...new Set(sets.flatMap((s) => s.parallels))].sort()),
    [matchedSet, sets]
  );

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
    if (!form.player.trim()) return setError("Cargá el nombre del jugador.");
    if (!form.set.trim()) return setError("Cargá la colección.");
    if (!form.insertName.trim()) return setError("Cargá el insert.");
    if (!form.sport) return setError("Elegí la categoría.");
    if (!form.price) return setError("Cargá el precio pagado.");
    const units = Number(form.unitsPerUsd);
    if (form.currency !== "USD" && (!units || units <= 0))
      return setError("Cargá la tasa de cambio (ej: 6.7).");

    setSaving(true);
    try {
      const exchangeRate = form.currency === "USD" ? 1 : 1 / units;
      const name =
        form.player.trim() ||
        [form.sport, form.set, form.insertName, form.parallel].filter(Boolean).join(" ").trim() ||
        "Carta sin nombre";

      await api.post("/purchases", {
        sellerId: form.sellerId,
        date: form.date,
        currency: form.currency,
        exchangeRate,
        status: form.status,
        items: [
          {
            quantity: Number(form.quantity) || 1,
            unitPriceOriginal: Number(form.price),
            status: form.status,
            product: {
              type: "CARTA",
              name,
              sport: form.sport || null,
              set: form.set || null,
              insertName: form.insertName || null,
              parallel: form.parallel || null,
              player: form.player || null,
            },
          },
        ],
      });

      // Carga rápida: conservar vendedor/fecha/estado/tasa/deporte/colección;
      // limpiar solo lo específico de la carta.
      setForm((f) => ({
        ...f,
        insertName: "",
        parallel: "",
        player: "",
        quantity: "1",
        price: "",
      }));
      setFlash(`Carta agregada: ${name}`);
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
    if (!confirm("¿Eliminar esta compra? La carta queda en el inventario.")) return;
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

  async function cancelarVenta(saleId: string) {
    setError(null);
    if (!confirm("¿Cancelar esta venta? La carta vuelve a estar disponible y sale de 'por cobrar'.")) return;
    try {
      await api.del(`/sales/${saleId}`);
      loadPurchases();
      setFlash("Venta cancelada");
      setTimeout(() => setFlash(null), 2000);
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

  const totalMesCny = useMemo(
    () =>
      rows.reduce(
        (acc, { p, item }) => acc + (p.currency === "CNY" ? item.unitPriceOriginal * item.quantity : 0),
        0
      ),
    [rows]
  );
  const totalMesUsd = useMemo(
    () => rows.reduce((acc, { item }) => acc + Number(item.unitPriceUsd) * item.quantity, 0),
    [rows]
  );

  // Por cobrar: ventas pendientes de pago (todas las fechas), por moneda.
  const porCobrar = useMemo(() => {
    const map: Partial<Record<Currency, number>> = {};
    purchases.forEach((p) =>
      p.items.forEach((it) => {
        const s = it.product.saleItems?.[0];
        if (s && s.sale.status === "PENDIENTE") {
          map[s.sale.currency] = (map[s.sale.currency] ?? 0) + Number(s.unitPriceOriginal);
        }
      })
    );
    return Object.entries(map) as [Currency, number][];
  }, [purchases]);

  const inputCls =
    "border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-gold/40";

  return (
    <div>
      <TopBar title="Compras" subtitle="Cargá cada carta ganada; se agrupan por mes" />

      {/* ---------- Formulario de carga rápida ---------- */}
      <form onSubmit={submit} className="bg-surface border border-border rounded-lg p-4 mb-6 space-y-3">
        {/* Fila 1: contexto de la tanda */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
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

        {/* Fila 2: identidad de la carta (selectores contextuales tipo checklist) */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <input placeholder="Nombre jugador" value={form.player} onChange={(e) => patch({ player: e.target.value })} className={inputCls} />
          <ComboBox value={form.set} onChange={(v) => patch({ set: v })} options={setOptions} placeholder="Colección" className={inputCls} />
          <ComboBox value={form.insertName} onChange={(v) => patch({ insertName: v })} options={insertOptions} placeholder="Insert" className={inputCls} />
          <ComboBox value={form.parallel} onChange={(v) => patch({ parallel: v })} options={parallelOptions} placeholder="Paralela (opcional)" className={inputCls} />
          <select value={form.sport} onChange={(e) => patch({ sport: e.target.value })} className={inputCls}>
            <option value="">Categoría...</option>
            {CARD_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-3 text-xs text-ink-muted">
          {matchedSet ? (
            <span>
              Checklist «{matchedSet.name}»: {matchedSet.inserts.length} inserts · {matchedSet.parallels.length} paralelas
            </span>
          ) : form.set.trim() ? (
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
        </div>

        {/* Fila 3: precio + tasa */}
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-center">
          <input
            type="number"
            min={1}
            value={form.quantity}
            onChange={(e) => patch({ quantity: e.target.value })}
            className={inputCls}
            title="Cantidad"
          />
          <input
            type="number"
            step="0.01"
            placeholder="Precio pagado"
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
          <div className="flex items-center gap-1">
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
            {usdPreview != null && <span>≈ US$ {usdPreview.toFixed(2)}</span>}
          </div>
        </div>

        <div className="flex items-center gap-3 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="bg-ink text-white rounded-md px-5 py-2 text-sm font-medium hover:bg-ink-soft disabled:opacity-50"
          >
            {saving ? "Guardando..." : "Agregar carta"}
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
        <div className="ml-auto flex items-center gap-4 text-sm text-ink-muted">
          {porCobrar.length > 0 && (
            <span className="text-gold-dark">
              Por cobrar:{" "}
              <b>{porCobrar.map(([cur, total]) => `${CURRENCY_SYMBOL[cur]} ${total.toFixed(2)}`).join(" · ")}</b>
            </span>
          )}
          <span>
            Mes: <b className="text-ink">¥ {totalMesCny.toFixed(2)}</b> · <b className="text-ink">US$ {totalMesUsd.toFixed(2)}</b>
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
              <th className="px-3 py-2.5 font-medium">Precio</th>
              <th className="px-3 py-2.5 font-medium">USD</th>
              <th className="px-3 py-2.5 font-medium">Estado</th>
              <th className="px-3 py-2.5 font-medium">Venta</th>
              <th className="px-3 py-2.5 font-medium text-right"></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="px-3 py-6 text-center text-ink-muted">
                  No hay cartas cargadas para este mes/estado.
                </td>
              </tr>
            )}
            {rows.map(({ p, item, isFirst }, idx) => {
              const venta = item.product.saleItems?.[0];
              const cardName = item.product.player || item.product.name;
              return (
                <tr key={`${p.id}-${idx}`} className="border-b border-border last:border-0">
                  <td className="px-3 py-2.5 whitespace-nowrap">{new Date(p.date).toLocaleDateString("es-AR")}</td>
                  <td className="px-3 py-2.5">{p.seller.name}</td>
                  <td className="px-3 py-2.5">{item.product.sport ?? "—"}</td>
                  <td className="px-3 py-2.5">
                    <div>{cardName}</div>
                    <div className="text-xs text-ink-muted">
                      {[item.product.set, item.product.insertName, item.product.parallel].filter(Boolean).join(" · ") || "—"}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {CURRENCY_SYMBOL[p.currency]} {(item.unitPriceOriginal * item.quantity).toFixed(2)}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">US$ {(Number(item.unitPriceUsd) * item.quantity).toFixed(2)}</td>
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
                  <td className="px-3 py-2.5">
                    <SaleCell
                      venta={venta}
                      onSell={() => setSellFor({ productId: item.product.id, card: cardName })}
                      onPay={() =>
                        venta && setPayFor({ saleId: venta.sale.id, buyer: venta.sale.buyerName ?? "", card: cardName })
                      }
                      onCancel={() => venta && cancelarVenta(venta.sale.id)}
                    />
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
          defaultSet={form.set}
          defaultSport={form.sport}
          onClose={() => setImportOpen(false)}
          onDone={(setName, sport) => {
            setImportOpen(false);
            loadSets();
            patch({ set: setName, sport: sport || form.sport });
            setFlash(`Checklist importado: ${setName}`);
            setTimeout(() => setFlash(null), 2500);
          }}
        />
      )}

      {sellFor && (
        <SellModal
          card={sellFor.card}
          customers={customers}
          onClose={() => setSellFor(null)}
          onDone={() => {
            setSellFor(null);
            loadPurchases();
            loadCustomers();
            setFlash("Venta anotada (pendiente de pago)");
            setTimeout(() => setFlash(null), 2500);
          }}
          productId={sellFor.productId}
        />
      )}

      {payFor && (
        <PayModal
          card={payFor.card}
          buyer={payFor.buyer}
          saleId={payFor.saleId}
          defaultUnitsPerUsd={form.unitsPerUsd}
          onClose={() => setPayFor(null)}
          onDone={() => {
            setPayFor(null);
            loadPurchases();
            setFlash("Pago registrado ✓");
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
        <div className="grid grid-cols-3 gap-2">
          <input className={cls} placeholder="Deporte" value={sport} onChange={(e) => setSport(e.target.value)} />
          <input className={cls} placeholder="Año" value={year} onChange={(e) => setYear(e.target.value)} />
          <input className={cls} placeholder="Marca" value={brand} onChange={(e) => setBrand(e.target.value)} />
        </div>
        <div className="grid grid-cols-2 gap-2">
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

function SaleCell({
  venta,
  onSell,
  onPay,
  onCancel,
}: {
  venta: SaleItemRef | undefined;
  onSell: () => void;
  onPay: () => void;
  onCancel: () => void;
}) {
  if (!venta) {
    return (
      <button
        onClick={onSell}
        className="text-xs border border-border rounded-md px-2.5 py-1 hover:bg-paper text-ink-muted hover:text-ink"
      >
        Vender
      </button>
    );
  }
  const { sale } = venta;
  if (sale.status === "PENDIENTE") {
    return (
      <div className="flex flex-col gap-1">
        <span className="text-xs text-gold-dark">
          ⏳ {sale.buyerName} · {CURRENCY_SYMBOL[sale.currency]} {Number(venta.unitPriceOriginal).toFixed(0)}
        </span>
        <div className="flex items-center gap-1.5">
          <button onClick={onPay} className="text-xs border border-positive/40 text-positive rounded-md px-2 py-0.5 hover:bg-positive-soft">
            Marcar pagado
          </button>
          <button onClick={onCancel} className="text-xs text-ink-muted hover:text-negative" title="Cancelar venta (el comprador se arrepintió)">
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
        ✓ {sale.buyerName ?? "Vendida"} · US$ {Number(venta.unitPriceUsd).toFixed(2)}
      </span>
      <button onClick={onCancel} className="text-xs text-ink-muted hover:text-negative" title="Anular venta">
        ✕
      </button>
    </div>
  );
}

function SellModal({
  card,
  productId,
  customers,
  onClose,
  onDone,
}: {
  card: string;
  productId: string;
  customers: Customer[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [buyerName, setBuyerName] = useState("");
  const [buyerContact, setBuyerContact] = useState("");
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const cls = "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";

  function pickBuyer(name: string) {
    setBuyerName(name);
    const match = customers.find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
    setCustomerId(match?.id ?? null);
    // autocompletar contacto si el cliente ya existe y no escribiste otro
    if (match && (!buyerContact || customerId)) setBuyerContact(match.contact ?? "");
    if (!match && customerId) setBuyerContact("");
  }

  const isNew = buyerName.trim() !== "" && !customers.some((c) => c.name.toLowerCase() === buyerName.trim().toLowerCase());

  async function submit() {
    if (!buyerName.trim()) return setErr("Elegí o escribí el comprador.");
    if (!amount) return setErr("Poné el monto acordado.");
    setSaving(true);
    setErr(null);
    try {
      await api.post("/sales/quick", {
        productId,
        customerId: customerId ?? undefined,
        buyerName: buyerName.trim(),
        buyerContact: buyerContact.trim() || undefined,
        amountOriginal: Number(amount),
        currency,
        date,
      });
      onDone();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Vender · ${card}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          Anotá a quién se la vendés y el monto acordado. Queda <b>pendiente de pago</b>; el ingreso en USD lo cargás cuando te pague.
        </p>
        <div>
          <ComboBox
            value={buyerName}
            onChange={pickBuyer}
            options={customers.map((c) => c.name)}
            placeholder="Comprador (elegí o escribí uno nuevo)"
            className={cls}
          />
          {buyerName.trim() !== "" && (
            <p className="text-xs text-ink-muted mt-1">{isNew ? "Cliente nuevo: se agregará a tu lista." : "Cliente existente."}</p>
          )}
        </div>
        <input className={cls} placeholder="WhatsApp / contacto (opcional)" value={buyerContact} onChange={(e) => setBuyerContact(e.target.value)} />
        <div className="grid grid-cols-3 gap-2">
          <input className={`${cls} col-span-1`} type="number" step="0.01" placeholder="Monto" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <select className={cls} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
            <option value="USD">USD</option>
            <option value="ARS">ARS</option>
            <option value="CNY">CNY</option>
          </select>
          <input className={cls} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">Cancelar</button>
          <button onClick={submit} disabled={saving} className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50">
            {saving ? "Guardando..." : "Anotar venta"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function PayModal({
  card,
  buyer,
  saleId,
  defaultUnitsPerUsd,
  onClose,
  onDone,
}: {
  card: string;
  buyer: string;
  saleId: string;
  defaultUnitsPerUsd: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [amountUsd, setAmountUsd] = useState("");
  const [paidDate, setPaidDate] = useState(new Date().toISOString().slice(0, 10));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  void defaultUnitsPerUsd;
  const cls = "border border-border rounded-md px-3 py-2 text-sm w-full focus:outline-none focus:ring-2 focus:ring-gold/40";

  async function submit() {
    if (!amountUsd) return setErr("Poné el monto recibido en USD.");
    setSaving(true);
    setErr(null);
    try {
      await api.put(`/sales/${saleId}/pay`, { amountUsd: Number(amountUsd), paidDate });
      onDone();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={`Registrar pago · ${card}`} onClose={onClose}>
      <div className="space-y-3">
        <p className="text-xs text-ink-muted">
          {buyer ? <>Pago de <b>{buyer}</b>. </> : null}Cargá el <b>monto recibido en USD</b>. Recién ahora cuenta como ingreso y se calcula la ganancia.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <input className={cls} type="number" step="0.01" placeholder="Monto recibido (US$)" value={amountUsd} onChange={(e) => setAmountUsd(e.target.value)} />
          <input className={cls} type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} />
        </div>
        {err && <p className="text-negative text-sm">{err}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="text-sm px-4 py-2 rounded-md border border-border hover:bg-paper">Cancelar</button>
          <button onClick={submit} disabled={saving} className="text-sm px-4 py-2 rounded-md bg-ink text-white font-medium hover:bg-ink-soft disabled:opacity-50">
            {saving ? "Guardando..." : "Confirmar pago"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
