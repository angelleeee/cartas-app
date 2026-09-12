import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { distributeShipmentCost } from "../services/distribution.service";

export const shipmentsRouter = Router();

shipmentsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { type, status } = req.query as Record<string, string>;
    res.json(
      await prisma.shipment.findMany({
        where: { ...(type ? { type: type as any } : {}), ...(status ? { status: status as any } : {}) },
        include: { orders: true },
        orderBy: { createdAt: "desc" },
      })
    );
  })
);

shipmentsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    res.json(
      await prisma.shipment.findUniqueOrThrow({
        where: { id: req.params.id },
        include: {
          orders: { include: { purchases: { include: { items: { include: { product: true } } } } } },
          distributions: { include: { product: true } },
          expenses: true,
        },
      })
    );
  })
);

/**
 * Crea el envío. Si type=DEPOSITO y autoDistribute=true (default),
 * dispara la distribución automáticamente apenas se crea/asocia con
 * sus pedidos (también se puede volver a llamar a /:id/distribute
 * cuando se agreguen más compras al mismo envío).
 */
shipmentsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const shipment = await prisma.shipment.create({ data: req.body });
    res.status(201).json(shipment);
  })
);

shipmentsRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const shipment = await prisma.shipment.update({ where: { id: req.params.id }, data: req.body });
    res.json(shipment);
  })
);

// POST /shipments/:id/distribute  { force?, method?, manualAssignments? }
shipmentsRouter.post(
  "/:id/distribute",
  asyncHandler(async (req, res) => {
    const result = await distributeShipmentCost(req.params.id, req.body ?? {});
    res.json(result);
  })
);
