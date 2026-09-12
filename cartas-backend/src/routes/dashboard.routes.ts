import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { ProductStatus } from "@prisma/client";

export const dashboardRouter = Router();

dashboardRouter.get(
  "/summary",
  asyncHandler(async (_req, res) => {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [inventoryProducts, purchasesThisMonth, salesThisMonth, expensesThisMonth, inTransit] = await Promise.all([
      prisma.product.findMany({ where: { status: { not: ProductStatus.VENDIDO } }, include: { purchaseItems: true } }),
      prisma.purchaseItem.findMany({ where: { purchase: { date: { gte: startOfMonth } } } }),
      prisma.saleItem.findMany({ where: { sale: { date: { gte: startOfMonth } } } }),
      prisma.expense.findMany({ where: { date: { gte: startOfMonth }, isPersonal: false } }),
      prisma.product.count({
        where: { status: { in: [ProductStatus.EN_TRANSITO_DEPOSITO, ProductStatus.EN_TRANSITO_ARGENTINA] } },
      }),
    ]);

    const valorInventarioUsd = inventoryProducts.reduce(
      (acc, p) => acc + p.purchaseItems.reduce((a, i) => a + i.quantity * Number(i.unitPriceUsd), 0),
      0
    );

    res.json({
      valorInventarioUsd: Math.round(valorInventarioUsd * 100) / 100,
      productosEnInventario: inventoryProducts.length,
      comprasDelMesUsd: purchasesThisMonth.reduce((a, i) => a + i.quantity * Number(i.unitPriceUsd), 0),
      ventasDelMesUsd: salesThisMonth.reduce((a, i) => a + i.quantity * Number(i.unitPriceUsd), 0),
      gananciaDelMesUsd: salesThisMonth.reduce((a, i) => a + Number(i.profitUsd), 0),
      gastosDelMesUsd: expensesThisMonth.reduce((a, e) => a + Number(e.amountUsd), 0),
      productosEnTransito: inTransit,
    });
  })
);

// GET /dashboard/rentabilidad?desde=&hasta=  -> por período (punto 11)
dashboardRouter.get(
  "/rentabilidad",
  asyncHandler(async (req, res) => {
    const { desde, hasta } = req.query as Record<string, string>;
    const range = {
      ...(desde ? { gte: new Date(desde) } : {}),
      ...(hasta ? { lte: new Date(hasta) } : {}),
    };

    const [purchaseItems, saleItems, expenses] = await Promise.all([
      prisma.purchaseItem.findMany({ where: { purchase: { date: range } } }),
      prisma.saleItem.findMany({ where: { sale: { date: range } } }),
      prisma.expense.findMany({ where: { date: range, isPersonal: false } }),
    ]);

    const compras = purchaseItems.reduce((a, i) => a + i.quantity * Number(i.unitPriceUsd), 0);
    const ventas = saleItems.reduce((a, i) => a + i.quantity * Number(i.unitPriceUsd), 0);
    const gastos = expenses.reduce((a, e) => a + Number(e.amountUsd), 0);
    const ganancia = saleItems.reduce((a, i) => a + Number(i.profitUsd), 0);

    res.json({
      periodo: { desde: desde ?? null, hasta: hasta ?? null },
      comprasUsd: Math.round(compras * 100) / 100,
      ventasUsd: Math.round(ventas * 100) / 100,
      gastosUsd: Math.round(gastos * 100) / 100,
      gananciaUsd: Math.round(ganancia * 100) / 100,
      dineroInvertidoUsd: Math.round((compras + gastos) * 100) / 100,
      dineroRecuperadoUsd: Math.round(ventas * 100) / 100,
    });
  })
);
