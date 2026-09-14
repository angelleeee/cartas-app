import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";

export const customersRouter = Router();

customersRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    res.json(await prisma.customer.findMany({ orderBy: { name: "asc" } }));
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
