import { Prisma, ProductStatus, PurchaseItemStatus } from "@prisma/client";

type Tx = Prisma.TransactionClient;

/**
 * Compras e Inventario muestran la misma carta con dos estados distintos
 * (PurchaseItem.status y Product.status). La compra manda: el estado del
 * inventario se deriva de ella con esta tabla.
 */
export const PRODUCT_STATUS_FOR: Record<PurchaseItemStatus, ProductStatus> = {
  COMPRADO: ProductStatus.EN_TRANSITO_DEPOSITO, // "No enviado"
  PAGADO: ProductStatus.EN_TRANSITO_DEPOSITO,
  ENVIADO_DEPOSITO: ProductStatus.EN_TRANSITO_DEPOSITO, // "Enviado"
  NO_LLEGADO: ProductStatus.EN_TRANSITO_DEPOSITO, // "No llegó"
  RECIBIDO_DEPOSITO: ProductStatus.DISPONIBLE, // "Llegado": ya se puede vender
  INCLUIDO_EN_ENVIO: ProductStatus.EN_DEPOSITO,
  ENVIADO_ARGENTINA: ProductStatus.EN_TRANSITO_ARGENTINA,
  RECIBIDO_ARGENTINA: ProductStatus.EN_ARGENTINA,
  DISPONIBLE: ProductStatus.DISPONIBLE,
  VENDIDO: ProductStatus.VENDIDO,
};

/**
 * Al revés: cuando se cambia el estado desde Inventario, a qué estado de
 * compra (de los que se eligen a mano en Compras) corresponde.
 * RESERVADO no tiene equivalente: lo maneja la venta pendiente.
 */
export const PURCHASE_STATUS_FOR: Partial<Record<ProductStatus, PurchaseItemStatus>> = {
  EN_TRANSITO_DEPOSITO: PurchaseItemStatus.ENVIADO_DEPOSITO,
  EN_DEPOSITO: PurchaseItemStatus.RECIBIDO_DEPOSITO,
  EN_TRANSITO_ARGENTINA: PurchaseItemStatus.RECIBIDO_DEPOSITO,
  EN_ARGENTINA: PurchaseItemStatus.RECIBIDO_DEPOSITO,
  DISPONIBLE: PurchaseItemStatus.RECIBIDO_DEPOSITO,
  VENDIDO: PurchaseItemStatus.VENDIDO,
};

/**
 * Recalcula el estado (y la cantidad, si se pide) del producto en inventario
 * a partir de su compra y sus ventas:
 * - venta pendiente de pago -> RESERVADO
 * - sin stock y con venta cobrada -> VENDIDO
 * - si no, el estado que corresponde a la compra más reciente.
 * Los productos cargados a mano (sin compra) no se tocan.
 */
export async function syncProductFromPurchase(tx: Tx, productId: string, opts: { quantity?: boolean } = {}) {
  const product = await tx.product.findUnique({
    where: { id: productId },
    include: {
      purchaseItems: { include: { purchase: { select: { date: true } } } },
      saleItems: { include: { sale: { select: { status: true } } } },
    },
  });
  if (!product || product.purchaseItems.length === 0) return;

  const vendidas = product.saleItems
    .filter((s) => s.sale.status !== "PENDIENTE")
    .reduce((acc, s) => acc + s.quantity, 0);
  const compradas = product.purchaseItems.reduce((acc, i) => acc + i.quantity, 0);
  const quantity = opts.quantity ? Math.max(compradas - vendidas, 0) : product.quantity;

  const latest = [...product.purchaseItems].sort((a, b) => +b.purchase.date - +a.purchase.date)[0];
  // Un producto de varias unidades (ej: 40 carpetas) queda RESERVADO solo si
  // todas las que quedan están reservadas; si sobra alguna, se sigue vendiendo.
  const reservadas = product.saleItems
    .filter((s) => s.sale.status === "PENDIENTE")
    .reduce((acc, s) => acc + s.quantity, 0);
  let status: ProductStatus;
  if (reservadas > 0 && reservadas >= quantity) status = ProductStatus.RESERVADO;
  else if (vendidas > 0 && quantity <= 0) status = ProductStatus.VENDIDO;
  else status = PRODUCT_STATUS_FOR[latest.status];

  if (status !== product.status || quantity !== product.quantity) {
    await tx.product.update({ where: { id: productId }, data: { status, quantity } });
  }
}

/**
 * Unidades que todavía se pueden vender de un producto: las que quedan en
 * inventario menos las que ya están reservadas en ventas pendientes de pago.
 * Una carta es 1 o 0; un producto con stock (ej: 40 carpetas) puede tener varias.
 */
export async function unidadesDisponibles(tx: Tx, productId: string) {
  const product = await tx.product.findUnique({
    where: { id: productId },
    select: { quantity: true, saleItems: { where: { sale: { status: "PENDIENTE" } }, select: { quantity: true } } },
  });
  if (!product) return 0;
  return Math.max(product.quantity - product.saleItems.reduce((a, s) => a + s.quantity, 0), 0);
}

/**
 * El estado que le toca a un producto después de reservar, cobrar o anular una
 * venta. Si vino de una compra, lo decide la compra (syncProductFromPurchase);
 * si se cargó a mano: RESERVADO si todo lo que queda está reservado, VENDIDO si
 * no queda nada, y si no, deja de estar reservado/vendido.
 */
export async function actualizarEstadoPorVentas(tx: Tx, productId: string) {
  const product = await tx.product.findUnique({
    where: { id: productId },
    select: {
      quantity: true,
      status: true,
      _count: { select: { purchaseItems: true } },
      saleItems: { where: { sale: { status: "PENDIENTE" } }, select: { quantity: true } },
    },
  });
  if (!product) return;
  if (product._count.purchaseItems > 0) return syncProductFromPurchase(tx, productId);

  const reservadas = product.saleItems.reduce((a, s) => a + s.quantity, 0);
  let status = product.status;
  if (product.quantity <= 0) status = ProductStatus.VENDIDO;
  else if (reservadas >= product.quantity) status = ProductStatus.RESERVADO;
  else if (status === ProductStatus.RESERVADO || status === ProductStatus.VENDIDO) status = ProductStatus.DISPONIBLE;
  if (status !== product.status) await tx.product.update({ where: { id: productId }, data: { status } });
}

/**
 * Borra del inventario una carta que quedó "huérfana": vino de una compra que
 * se eliminó (tiene COMPRA_ANULADA en el historial) y ya no está en ninguna
 * compra ni venta. Las cartas cargadas a mano en Inventario no se tocan.
 * Devuelve true si la borró.
 */
export async function removeIfOrphan(tx: Tx, productId: string) {
  const [compras, ventas, anulada] = await Promise.all([
    tx.purchaseItem.count({ where: { productId } }),
    tx.saleItem.count({ where: { productId } }),
    tx.productHistory.count({ where: { productId, event: "COMPRA_ANULADA" } }),
  ]);
  if (compras > 0 || ventas > 0 || anulada === 0) return false;
  await tx.productHistory.deleteMany({ where: { productId } });
  await tx.shipmentDistribution.deleteMany({ where: { productId } });
  await tx.expenseDistribution.deleteMany({ where: { productId } });
  await tx.expense.updateMany({ where: { productId }, data: { productId: null } });
  await tx.product.delete({ where: { id: productId } });
  return true;
}
