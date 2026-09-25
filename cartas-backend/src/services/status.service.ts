import { Prisma, PurchaseItemStatus } from "@prisma/client";
import { syncProductFromPurchase } from "./inventory-sync.service";

type Tx = Prisma.TransactionClient;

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
 * el de todas sus cartas: viajaron juntas en el mismo envío.
 */
export async function marcarCompra(
  tx: Tx,
  purchaseId: string,
  status: PurchaseItemStatus,
  detail: string | null = null
) {
  await tx.purchase.update({ where: { id: purchaseId }, data: { status } });
  const items = await tx.purchaseItem.findMany({ where: { purchaseId }, select: { id: true } });
  for (const item of items) await marcarItem(tx, item.id, status, detail);
  return items.length;
}
