import { Prisma, ShipmentMode, ShipmentType } from "../generated/prisma/client";
import { toUsd } from "./currency.service";
import { divisorLote, repartirEnvioEntreCartas } from "./lots.service";

type Tx = Prisma.TransactionClient;

// Un envío marítimo es un Shipment INTERNACIONAL / MARITIMO: el "barco" que
// junta varias compras y sus gastos (flete, embalaje, aduana...).
export const ES_MARITIMO = { type: ShipmentType.INTERNACIONAL, mode: ShipmentMode.MARITIMO };

/**
 * Reparte TODOS los gastos del envío marítimo entre las cartas de sus
 * compras: cada gasto / cantidad total de cartas del barco.
 * - Compras comunes: cada carta cuenta por su cantidad.
 * - Lotes: cuentan enteros por su cantidad comprada, aunque todavía no tengan
 *   las cartas cargadas; las que se carguen después reciben su parte cuando
 *   se vuelve a llamar a esto (ver actualizarEnviosDeCompra).
 * Reemplaza el reparto anterior de cada gasto del envío.
 */
export async function repartirEnvioMaritimo(tx: Tx, shipmentId: string) {
  const [purchases, expenses] = await Promise.all([
    tx.purchase.findMany({
      where: { shipmentId },
      select: { isLot: true, lotQuantity: true, items: { select: { productId: true, quantity: true } } },
    }),
    tx.expense.findMany({ where: { shipmentId }, select: { id: true, amountUsd: true, isPersonal: true } }),
  ]);

  const peso = new Map<string, number>();
  let pesoTotal = 0;
  for (const p of purchases) {
    const cargadas = p.items.reduce((a, i) => a + i.quantity, 0);
    pesoTotal += p.isLot ? divisorLote(cargadas, p.lotQuantity) : cargadas;
    for (const i of p.items) peso.set(i.productId, (peso.get(i.productId) ?? 0) + i.quantity);
  }

  for (const e of expenses) {
    await tx.expenseDistribution.deleteMany({ where: { expenseId: e.id } });
    if (e.isPersonal) continue;
    const partes = repartirEnvioEntreCartas(peso, pesoTotal, Number(e.amountUsd));
    if (partes.length === 0) continue;
    await tx.expenseDistribution.createMany({ data: partes.map((p) => ({ expenseId: e.id, ...p })) });
  }
  return { cartas: pesoTotal };
}

/** Lo que costó una compra en USD (un lote, por su precio total aunque falten cartas). */
export function costoCompraUsd(p: {
  isLot: boolean;
  lotTotalOriginal: Prisma.Decimal | null;
  exchangeRate: Prisma.Decimal;
  currency: Parameters<typeof toUsd>[2];
  items: { quantity: number; unitPriceUsd: Prisma.Decimal }[];
}) {
  if (p.isLot) return toUsd(Number(p.lotTotalOriginal ?? 0), Number(p.exchangeRate), p.currency);
  return p.items.reduce((a, i) => a + i.quantity * Number(i.unitPriceUsd), 0);
}
