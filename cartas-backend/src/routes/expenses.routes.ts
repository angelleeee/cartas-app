import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { toUsd } from "../services/currency.service";

export const expensesRouter = Router();

expensesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { isPersonal, category, orderId, shipmentId } = req.query as Record<string, string>;
    res.json(
      await prisma.expense.findMany({
        where: {
          ...(isPersonal !== undefined ? { isPersonal: isPersonal === "true" } : {}),
          ...(category ? { category: category as any } : {}),
          ...(orderId ? { orderId } : {}),
          ...(shipmentId ? { shipmentId } : {}),
        },
        orderBy: { date: "desc" },
      })
    );
  })
);

expensesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { amount, currency, exchangeRate, ...rest } = req.body;
    const amountUsd = toUsd(amount, exchangeRate ?? 1, currency);
    const expense = await prisma.expense.create({
      data: { ...rest, amount, currency, exchangeRate, amountUsd },
    });
    res.status(201).json(expense);
  })
);
