import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { bloquearCliente } from "../services/customers.service";
import { round2 } from "../services/currency.service";

export const customersRouter = Router();

// GET /customers -> clientes con su estado (activo/bloqueado) y un resumen de
// lo que compraron, para la vista de gestión de clientes.
customersRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const customers = await prisma.customer.findMany({
      orderBy: [{ blocked: "asc" }, { name: "asc" }],
      include: {
        sales: { select: { status: true, items: { select: { quantity: true, unitPriceUsd: true } } } },
        _count: { select: { wishes: true } },
      },
    });

    res.json(
      customers.map((c) => {
        const concretadas = c.sales.filter((s) => s.status !== "PENDIENTE");
        return {
          id: c.id,
          name: c.name,
          contact: c.contact,
          notes: c.notes,
          blocked: c.blocked,
          createdAt: c.createdAt,
          deseos: c._count.wishes,
          resumen: {
            ventasConcretadas: concretadas.length,
            ventasPendientes: c.sales.length - concretadas.length,
            totalCompradoUsd: round2(
              concretadas.reduce(
                (acc, s) => acc + s.items.reduce((a, i) => a + Number(i.unitPriceUsd) * i.quantity, 0),
                0
              )
            ),
          },
        };
      })
    );
  })
);

customersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(
      await prisma.customer.findUniqueOrThrow({
        where: { id: req.params.id },
        include: { sales: { include: { items: { include: { product: true } } } } },
      })
    );
  })
);

customersRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    res.status(201).json(await prisma.customer.create({ data: req.body }));
  })
);

customersRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(await prisma.customer.update({ where: { id: req.params.id }, data: req.body }));
  })
);

/**
 * PUT /customers/:id/block -> bloquea al cliente y da de baja todas sus
 * reservas pendientes (las cartas vuelven a estar disponibles). Las ventas ya
 * cobradas quedan intactas en su historial.
 */
customersRouter.put(
  "/:id/block",
  asyncHandler(async (req, res) => {
    const resultado = await prisma.$transaction((tx) => bloquearCliente(tx, req.params.id));
    res.json({ blocked: true, ...resultado });
  })
);

// PUT /customers/:id/unblock -> vuelve a habilitar al cliente (no restaura las
// reservas que se dieron de baja al bloquearlo).
customersRouter.put(
  "/:id/unblock",
  asyncHandler(async (req, res) => {
    const customer = await prisma.customer.update({
      where: { id: req.params.id },
      data: { blocked: false },
    });
    res.json({ blocked: false, name: customer.name });
  })
);

// DELETE /customers/:id -> bloqueado si el cliente tiene ventas asociadas.
customersRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const ventas = await prisma.sale.count({ where: { customerId: req.params.id } });
    if (ventas > 0) {
      throw httpError(409, `No se puede eliminar: el cliente tiene ${ventas} venta(s) asociada(s).`);
    }
    await prisma.customer.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
