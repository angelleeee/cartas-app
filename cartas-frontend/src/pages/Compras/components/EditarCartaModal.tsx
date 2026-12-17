import { useEffect, useState } from "react";
import { api } from "../../../api/client";
import { Modal } from "../../../components/Modal";
import { CURRENCY_SYMBOL, fechaCorta, montoCorto } from "../../../format";
import { esPokemon } from "../cartas";
import { modalInputCls } from "../constantes";
import { useSugerenciasDeCarta } from "../hooks/useOpcionesDeCarta";
import type { PurchaseRow, CardValues, ChecklistOpts, ItemCompra, CompraDeFila } from "../tipos";
import { CardFields } from "./CardFields";

/**
 * Editar una carta (o accesorio) desde la tabla de Compras. En un lote el
 * precio no se toca: sale del reparto. Desde acá también se puede quitar.
 */
export function EditarItemModal({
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
