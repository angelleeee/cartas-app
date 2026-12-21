import { Prisma, PurchaseItemStatus } from "../generated/prisma/client";
import { syncProductFromPurchase, syncProductsFromPurchase } from "./inventory-sync.service";

type Tx = Prisma.TransactionClient;

// Marcar un envío grande toca cientos de cartas (historial + inventario): por
// las dudas se da más que los 5 s que Prisma da por defecto a una transacción.
export const TX_MARCAR = { timeout: 60_000, maxWait: 10_000 };

/**
 * Estados de llegada de un envío de Card Hobby. Se marcan desde
 * Gastos -> Llegadas, que es donde se ve el envío completo de un vendedor:
 * las cartas viajan juntas, así que llegan (o no) juntas.
 */
export const ESTADOS_LLEGADA: PurchaseItemStatus[] = [
  PurchaseItemStatus.ENVIADO_DEPOSITO, // en camino
  PurchaseItemStatus.RECIBIDO_DEPOSITO, // llegó
  PurchaseItemStatus.NO_LLEGADO, // no llegó
];

export const esEstadoDeLlegada = (s: unknown): s is PurchaseItemStatus =>
  ESTADOS_LLEGADA.includes(s as PurchaseItemStatus);

/**
 * Cambia el estado de UNA carta comprada y deja el rastro: el historial del
 * producto y el estado del inventario, que se deriva del de la compra.
 */
export async function marcarItem(tx: Tx, itemId: string, status: PurchaseItemStatus, detail: string | null = null) {
  const item = await tx.purchaseItem.update({ where: { id: itemId }, data: { status } });
  await tx.productHistory.create({ data: { productId: item.productId, event: status, detail } });
  await syncProductFromPurchase(tx, item.productId);
  return item;
}

/**
 * Cambia el estado de una compra entera (un lote sin detalle o una tanda) y
 * el de todas sus cartas: viajaron juntas en el mismo envío. Las ya vendidas
 * no se tocan: su estado lo maneja la venta.
 */
export async function marcarCompra(
  tx: Tx,
  purchaseId: string,
  status: PurchaseItemStatus,
  detail: string | null = null
) {
  await tx.purchase.update({ where: { id: purchaseId }, data: { status } });
  const items = await tx.purchaseItem.findMany({
    where: { purchaseId, status: { not: PurchaseItemStatus.VENDIDO } },
    select: { id: true },
  });
  await marcarItems(tx, items.map((i) => i.id), status, detail);
  return items.length;
}

/**
 * Lo mismo que marcarItem para muchas cartas a la vez, en bloque: con un lote
 * de 300 cartas son unas pocas consultas en vez de más de mil (antes se
 * recorría carta por carta y tardaba varios segundos).
 */
export async function marcarItems(tx: Tx, itemIds: string[], status: PurchaseItemStatus, detail: string | null = null) {
  if (itemIds.length === 0) return;
  await tx.purchaseItem.updateMany({ where: { id: { in: itemIds } }, data: { status } });
  const items = await tx.purchaseItem.findMany({ where: { id: { in: itemIds } }, select: { productId: true } });
  await tx.productHistory.createMany({ data: items.map((i) => ({ productId: i.productId, event: status, detail })) });
  await syncProductsFromPurchase(tx, items.map((i) => i.productId));
}
