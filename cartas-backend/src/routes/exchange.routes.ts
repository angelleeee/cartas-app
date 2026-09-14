import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { Currency } from "@prisma/client";

export const exchangeRouter = Router();

/**
 * Tasa de cambio configurable e historizada.
 *
 * Guardamos la tasa EXACTAMENTE como la pensás y la escribís: "cuántas
 * unidades de la moneda origen equivalen a 1 USD" (hoy CNY ≈ 6,7). Es decir,
 * `rate` = unitsPerUsd. Así no hay pérdida de precisión: lo que cargás es lo
 * que ves al recargar.
 *
 * `usdPerUnit` (= 1 / unitsPerUsd) se calcula al vuelo solo como dato
 * informativo y para mantener la convención de currency.service. Cada compra
 * guarda su propia tasa al momento, por eso cambiar la actual no recalcula
 * compras viejas.
 */
// Default solo para CNY, que se mueve poco. ARS no tiene default: se mueve
// demasiado como para inventar un número, hay que cargar la tasa a mano
// (si no hay ninguna cargada se devuelve unitsPerUsd = null).
const DEFAULT_UNITS_PER_USD: Partial<Record<Currency, number>> = { CNY: 6.7 };

// GET /exchange-rate?from=CNY -> última tasa cargada (o el default si hay uno)
exchangeRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const from = ((req.query.from as string) ?? "CNY") as Currency;
    const latest = await prisma.exchangeRate.findFirst({
      where: { fromCurrency: from, toCurrency: "USD" },
      orderBy: { date: "desc" },
    });

    const unitsPerUsd = latest ? Number(latest.rate) : DEFAULT_UNITS_PER_USD[from] ?? null;
    res.json({
      fromCurrency: from,
      toCurrency: "USD",
      unitsPerUsd,
      usdPerUnit: unitsPerUsd && unitsPerUsd > 0 ? 1 / unitsPerUsd : null,
      date: latest?.date ?? null,
      isDefault: !latest,
    });
  })
);

// POST /exchange-rate  body: { from?: "CNY", unitsPerUsd: number }
// Guarda una nueva tasa (no pisa las anteriores: queda historizada).
exchangeRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { from = "CNY", unitsPerUsd } = req.body as { from?: Currency; unitsPerUsd: number };
    if (!unitsPerUsd || unitsPerUsd <= 0) {
      return res.status(400).json({ error: "unitsPerUsd debe ser un número mayor a 0 (ej: 6.7)" });
    }
    const created = await prisma.exchangeRate.create({
      data: { fromCurrency: from, toCurrency: "USD", rate: unitsPerUsd },
    });
    res.status(201).json({
      fromCurrency: created.fromCurrency,
      toCurrency: created.toCurrency,
      unitsPerUsd,
      usdPerUnit: 1 / unitsPerUsd,
      date: created.date,
    });
  })
);

// GET /exchange-rate/history?from=CNY -> historial de tasas cargadas
exchangeRouter.get(
  "/history",
  asyncHandler(async (req, res) => {
    const from = ((req.query.from as string) ?? "CNY") as Currency;
    const rows = await prisma.exchangeRate.findMany({
      where: { fromCurrency: from, toCurrency: "USD" },
      orderBy: { date: "desc" },
    });
    res.json(
      rows.map((r) => {
        const unitsPerUsd = Number(r.rate);
        return {
          id: r.id,
          unitsPerUsd,
          usdPerUnit: unitsPerUsd > 0 ? 1 / unitsPerUsd : 0,
          date: r.date,
        };
      })
    );
  })
);
