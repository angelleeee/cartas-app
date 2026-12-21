import { Prisma } from "../generated/prisma/client";
import { cancelarVenta } from "./sales.service";

/**
 * Bloquea a un cliente que no cumplió: queda marcado como bloqueado y se dan
 * de baja TODAS sus ventas pendientes de pago (las cartas vuelven a estar
 * disponibles para venderle a otra persona). Las ventas ya cobradas no se
 * tocan: quedan en su historial.
 */
export async function bloquearCliente(tx: Prisma.TransactionClient, customerId: string) {
  const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId } });
  const pendientes = await tx.sale.findMany({
    where: { customerId, status: "PENDIENTE" },
    select: { id: true },
  });

  for (const venta of pendientes) {
    await cancelarVenta(tx, venta.id, `Cliente bloqueado: ${customer.name}`);
  }
  await tx.customer.update({ where: { id: customerId }, data: { blocked: true } });

  return { name: customer.name, ventasCanceladas: pendientes.length };
}
