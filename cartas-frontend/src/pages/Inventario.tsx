import { useEffect, useState } from "react";
import { api } from "../api/client";
import { CARD_CATEGORIES } from "../api/types";
import type { Currency, Customer, Product, ProductSaleItem, ProductStatus, ProductType } from "../api/types";
import { TopBar } from "../components/TopBar";
import { Modal } from "../components/Modal";
import { ComboBox } from "../components/ComboBox";
import { SellModal } from "../components/SellModal";
import { PayModal } from "../components/PayModal";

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
  player: string[];
  set: string[];
  insertName: string[];
  parallel: string[];
}

const CURRENCY_SYMBOL: Record<Currency, string> = { CNY: "¥", USD: "US$", ARS: "$" };

// La venta activa de una carta: la reserva pendiente, o la venta cobrada.
const ventaDe = (p: Product) => p.saleItems?.[0];

export function Inventario() {
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState("");
  const [type, setType] = useState<ProductType | "">("");
  const [status, setStatus] = useState<ProductStatus | "">("");
  const [player, setPlayer] = useState("");
  const [sport, setSport] = useState("");
  const [set, setSet] = useState("");
  const [insertName, setInsertName] = useState("");
  const [parallel, setParallel] = useState("");
  const [facets, setFacets] = useState<Facets>({ player: [], set: [], insertName: [], parallel: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Product | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sellFor, setSellFor] = useState<{ productId: string; card: string } | null>(null);
  const [payFor, setPayFor] = useState<{ saleId: string; buyer: string; card: string } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  function load() {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (type) params.set("type", type);
    if (status) params.set("status", status);
    if (player) params.set("player", player);
    if (sport) params.set("sport", sport);
    if (set) params.set("set", set);
    if (insertName) params.set("insertName", insertName);
    if (parallel) params.set("parallel", parallel);
    setLoading(true);
    setError(null);
    api
      .get<Product[]>(`/products?${params.toString()}`)
      .then(setProducts)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudo cargar el inventario."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    api.get<Facets>("/products/facets").catch(() => undefined).then((f) => f && setFacets(f));
    loadCustomers();
  }, []);

  function loadCustomers() {
    api.get<Customer[]>("/customers").then(setCustomers).catch(() => undefined);
  }

  const avisar = (msg: string) => {
    setFlash(msg);
    setTimeout(() => setFlash(null), 3000);
  };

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

  useEffect(() => {
    const t = setTimeout(load, 250); // debounce de la búsqueda
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, type, status, player, sport, set, insertName, parallel]);

  const limpiarFiltros = () => {
    setPlayer("");
    setSport("");
    setSet("");
    setInsertName("");
    setParallel("");
  };
  const hayFiltrosDeCarta = player || sport || set || insertName || parallel;

  async function guardarEdicion(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    try {
      await api.put(`/products/${editing.id}`, {
        name: editing.name,
        quantity: editing.quantity,
        status: editing.status,
      });
      setEditing(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el producto.");
    }
  }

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

  async function eliminar(p: Product) {
    setError(null);
    if (!confirm(`¿Eliminar "${p.name}"? Esta acción no se puede deshacer.`)) return;
    try {
      await api.del(`/products/${p.id}`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar el producto.");
    }
  }

  return (
    <div>
      <TopBar title="Inventario" subtitle={`${products.length} productos`} />

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por jugador, set, insert..."
          className="flex-1 border border-border rounded-md px-3 py-2 text-sm bg-surface focus:outline-none focus:ring-2 focus:ring-gold/40"
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value as ProductType | "")}
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface"
        >
          <option value="">Todos los tipos</option>
          <option value="CARTA">Cartas</option>
          <option value="ACCESORIO">Accesorios</option>
          <option value="GENERAL">General</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as ProductStatus | "")}
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface"
        >
          <option value="">Todos los estados</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-3 mb-4">
        <ComboBox
          value={player}
          onChange={setPlayer}
          options={facets.player}
          placeholder="Jugador"
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-full sm:w-44 focus:outline-none focus:ring-2 focus:ring-gold/40"
        />
        <select
          value={sport}
          onChange={(e) => setSport(e.target.value)}
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface"
        >
          <option value="">Todas las categorías</option>
          {CARD_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <ComboBox
          value={set}
          onChange={setSet}
          options={facets.set}
          placeholder="Colección"
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-full sm:w-44 focus:outline-none focus:ring-2 focus:ring-gold/40"
        />
        <ComboBox
          value={insertName}
          onChange={setInsertName}
          options={facets.insertName}
          placeholder="Insert"
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-full sm:w-40 focus:outline-none focus:ring-2 focus:ring-gold/40"
        />
        <ComboBox
          value={parallel}
          onChange={setParallel}
          options={facets.parallel}
          placeholder="Paralela"
          className="border border-border rounded-md px-3 py-2 text-sm bg-surface w-full sm:w-40 focus:outline-none focus:ring-2 focus:ring-gold/40"
        />
        {hayFiltrosDeCarta && (
          <button
            onClick={limpiarFiltros}
            className="text-xs text-ink-muted hover:text-ink px-2"
          >
            Limpiar filtros de carta
          </button>
        )}
        <button
          onClick={sincronizar}
          disabled={syncing}
          className="col-span-2 sm:ml-auto text-xs text-gold-dark border border-gold-soft rounded-md px-3 py-2 hover:bg-gold-soft/40 disabled:opacity-50"
          title="Recalcula estado y cantidad de cada carta según Compras"
        >
          {syncing ? "Sincronizando..." : "Sincronizar con Compras"}
        </button>
      </div>

      {syncMsg && <p className="mb-4 text-sm text-positive">✓ {syncMsg}</p>}
      {flash && <p className="mb-4 text-sm text-positive">✓ {flash}</p>}

      {error && (
        <div className="mb-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {error}
        </div>
      )}

      <div className="bg-surface border border-border rounded-lg overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-paper border-b border-border text-left text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">Producto</th>
              <th className="px-4 py-2.5 font-medium">Jugador / detalle</th>
              <th className="px-4 py-2.5 font-medium">Cantidad</th>
              <th className="px-4 py-2.5 font-medium">Estado</th>
              <th className="px-4 py-2.5 font-medium">Venta</th>
              <th className="px-4 py-2.5 font-medium text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => {
              const venta = ventaDe(p);
              const cardName = p.player || p.name;
              return (
                <tr key={p.id} className="border-b border-border last:border-0 hover:bg-paper/60">
                  <td className="px-4 py-2.5">{p.name}</td>
                  <td className="px-4 py-2.5 text-ink-muted">
                    {p.type === "ACCESORIO"
                      ? p.description || "Accesorio"
                      : [p.player, p.set, p.insertName, p.parallel].filter(Boolean).join(" · ") || "—"}
                  </td>
                  <td className="px-4 py-2.5">{p.quantity}</td>
                  <td className="px-4 py-2.5">
                    <span className="text-xs bg-gold-soft text-gold-dark px-2 py-1 rounded">
                      {STATUS_LABEL[p.status]}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <SaleCell
                      venta={venta}
                      onSell={() => setSellFor({ productId: p.id, card: cardName })}
                      onPay={() =>
                        venta &&
                        setPayFor({ saleId: venta.sale.id, buyer: venta.sale.buyerName ?? "", card: cardName })
                      }
                      onCancel={() => venta && cancelarVenta(venta.sale.id)}
                    />
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    <button
                      onClick={() => setEditing(p)}
                      className="text-ink-muted hover:text-ink mr-3"
                      title="Editar"
                    >
                      ✎
                    </button>
                    <button
                      onClick={() => eliminar(p)}
                      className="text-ink-muted hover:text-red-600"
                      title="Eliminar"
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
            {!loading && products.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-ink-muted">
                  No hay productos que coincidan con la búsqueda.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <Modal title="Editar producto" onClose={() => setEditing(null)}>
          <form onSubmit={guardarEdicion} className="space-y-3">
            <label className="block text-sm">
              <span className="text-ink-muted">Nombre</span>
              <input
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className="mt-1 w-full border border-border rounded-md px-3 py-2 text-sm bg-surface"
              />
            </label>
            <label className="block text-sm">
              <span className="text-ink-muted">Cantidad</span>
              <input
                type="number"
                min={0}
                value={editing.quantity}
                onChange={(e) => setEditing({ ...editing, quantity: Number(e.target.value) })}
                className="mt-1 w-full border border-border rounded-md px-3 py-2 text-sm bg-surface"
              />
            </label>
            <label className="block text-sm">
              <span className="text-ink-muted">Estado</span>
              <select
                value={editing.status}
                onChange={(e) => setEditing({ ...editing, status: e.target.value as ProductStatus })}
                className="mt-1 w-full border border-border rounded-md px-3 py-2 text-sm bg-surface"
              >
                {Object.entries(STATUS_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="border border-border rounded-md px-4 py-2 text-sm hover:bg-paper"
              >
                Cancelar
              </button>
              <button className="bg-ink text-white rounded-md px-4 py-2 text-sm font-medium hover:bg-ink-soft">
                Guardar
              </button>
            </div>
          </form>
        </Modal>
      )}

      {sellFor && (
        <SellModal
          card={sellFor.card}
          productId={sellFor.productId}
          customers={customers}
          onClose={() => setSellFor(null)}
          onDone={() => {
            setSellFor(null);
            load();
            loadCustomers();
            avisar("Venta anotada (pendiente de pago)");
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

/**
 * Estado de venta de una carta: se puede vender, está reservada esperando el
 * pago, o ya se cobró.
 */
function SaleCell({
  venta,
  onSell,
  onPay,
  onCancel,
}: {
  venta: ProductSaleItem | undefined;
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
        ✓ {sale.buyerName ?? "Vendida"} · US$ {Number(venta.unitPriceUsd).toFixed(2)}
      </span>
      <button onClick={onCancel} className="text-xs text-ink-muted hover:text-negative" title="Anular venta">
        ✕
      </button>
    </div>
  );
}
