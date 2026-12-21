import { Prisma, ProductStatus, PurchaseItemStatus } from "../generated/prisma/client";
import { httpError } from "../middleware/errorHandler";
import { PRODUCT_STATUS_FOR } from "./inventory-sync.service";

type Tx = Prisma.TransactionClient;

// Estados del inventario de algo que todavía no se puede entregar.
const EN_VIAJE: ProductStatus[] = [
  ProductStatus.EN_TRANSITO_DEPOSITO,
  ProductStatus.EN_DEPOSITO,
  ProductStatus.EN_TRANSITO_ARGENTINA,
  ProductStatus.EN_ARGENTINA,
];

/**
 * Si un producto ya está para entregar. Una carta reservada figura RESERVADA
 * haya llegado o no, así que se mira su compra más nueva; lo cargado a mano
 * (sin compra), por su propio estado.
 */
export function yaLlego(p: {
  status: ProductStatus;
  purchaseItems: { status: PurchaseItemStatus; purchase: { date: Date } }[];
}) {
  if (p.purchaseItems.length === 0) return !EN_VIAJE.includes(p.status);
  const ultima = [...p.purchaseItems].sort((a, b) => +b.purchase.date - +a.purchase.date)[0];
  return !EN_VIAJE.includes(PRODUCT_STATUS_FOR[ultima.status]);
}

/** De estos productos, los que todavía no figuran como llegados. */
export async function sinLlegar(tx: Tx, productIds: string[]) {
  const productos = await tx.product.findMany({
    where: { id: { in: productIds } },
    select: {
      id: true,
      name: true,
      player: true,
      status: true,
      purchaseItems: { select: { status: true, purchase: { select: { date: true } } } },
    },
  });
  return productos.filter((p) => !yaLlego(p)).map((p) => ({ id: p.id, nombre: p.player || p.name }));
}

/**
 * Solo se vende lo que está disponible. Si alguna carta no figura como llegada,
 * con `marcarLlegada` se la marca (la tiene en la mano y se olvidó de anotarlo
 * en Gastos -> Llegadas); sin eso, no deja seguir.
 */
export async function exigirLlegadas(tx: Tx, productIds: string[], marcarLlegada: boolean) {
  const faltan = await sinLlegar(tx, productIds);
  if (faltan.length === 0) return;
  if (!marcarLlegada) {
    throw httpError(
      409,
      faltan.length === 1
        ? `${faltan[0].nombre} todavía no figura como llegada: marcá su llegada en Gastos → Llegadas para poder venderla.`
        : `${faltan.length} cartas todavía no figuran como llegadas: marcá su llegada en Gastos → Llegadas para poder venderlas.`
    );
  }

  // Todas de una: de a una, un lote de 300 cartas tardaba demasiado.
  const ids = faltan.map((f) => f.id);
  const compras = await tx.purchaseItem.findMany({
    where: { productId: { in: ids } },
    distinct: ["purchaseId"],
    select: { purchaseId: true },
  });
  await tx.purchaseItem.updateMany({
    where: { productId: { in: ids }, status: { not: PurchaseItemStatus.VENDIDO } },
    data: { status: PurchaseItemStatus.RECIBIDO_DEPOSITO },
  });
  await tx.product.updateMany({
    where: { id: { in: ids }, status: { in: EN_VIAJE } },
    data: { status: ProductStatus.DISPONIBLE },
  });
  await tx.productHistory.createMany({
    data: ids.map((productId) => ({
      productId,
      event: PurchaseItemStatus.RECIBIDO_DEPOSITO,
      detail: "Marcada como llegada al cobrarla",
    })),
  });
  await marcarLotesLlegados(tx, compras.map((c) => c.purchaseId));
}

/** Un lote con todas sus cartas llegadas también llegó (es lo que muestra Gastos -> Llegadas). */
async function marcarLotesLlegados(tx: Tx, purchaseIds: string[]) {
  const lotes = await tx.purchase.findMany({
    where: { id: { in: purchaseIds }, isLot: true },
    select: { id: true, lotQuantity: true, lotMissingQty: true, items: { select: { status: true } } },
  });
  const llegados = lotes.filter(
    (l) =>
      (l.lotQuantity == null || l.items.length + l.lotMissingQty >= l.lotQuantity) &&
      l.items.every((i) => !EN_VIAJE.includes(PRODUCT_STATUS_FOR[i.status]))
  );
  await tx.purchase.updateMany({
    where: { id: { in: llegados.map((l) => l.id) } },
    data: { status: PurchaseItemStatus.RECIBIDO_DEPOSITO },
  });
}
