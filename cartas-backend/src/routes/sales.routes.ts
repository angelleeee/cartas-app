import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { crearVenta } from "../services/sales.service";

export const salesRouter = Router();

salesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { channel, customerId } = req.query as Record<string, string>;
    res.json(
      await prisma.sale.findMany({
        where: { ...(channel ? { channel: channel as any } : {}), ...(customerId ? { customerId } : {}) },
        include: { items: { include: { product: true } }, customer: true },
        orderBy: { date: "desc" },
      })
    );
  })
);

// POST /sales -> ver CrearVentaInput en sales.service.ts
salesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = req.body;
    const sale = await crearVenta({ ...body, date: new Date(body.date) });
    res.status(201).json(sale);
  })
);
