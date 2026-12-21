import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { Currency } from "../generated/prisma/client";
import { round4 } from "../services/currency.service";
import {
  calcularSaldo,
  cambioInicial,
  costoUsdCambio,
  cuentaParaElSaldo,
  resumenPorContacto,
  tasaRazonable,
  TASA_MAXIMA,
  TASA_MINIMA,
  unitsPerUsdDesdePesos,
  yuanDeCompra,
  yuanDeGasto,
  type CambioYuan,
  type ConsumoYuan,
} from "../services/yuan.service";

export const yuanRouter = Router();

/**
 * Saldo de yuanes: los cambios que se cargan acá y lo que gastaron las compras
 * y gastos en CNY. El saldo y la tasa promedio se calculan siempre al vuelo
 * (yuan.service.ts); acá solo se juntan los registros.
 */

async function traerCambios() {
  const rows = await prisma.yuanExchange.findMany({ orderBy: [{ date: "desc" }, { createdAt: "desc" }] });
  return rows.map((r) => ({
    id: r.id,
    date: r.date,
    createdAt: r.createdAt,
    contact: r.contact,
    yuan: Number(r.yuan),
    unitsPerUsd: Number(r.unitsPerUsd),
    pesos: r.pesos == null ? null : Number(r.pesos),
    blue: r.blue == null ? null : Number(r.blue),
    isInitial: r.isInitial,
  }));
}

/** Todo lo que sacó yuanes: compras en CNY y gastos con algo en CNY. */
async function traerConsumos(): Promise<ConsumoYuan[]> {
  const [compras, gastos] = await Promise.all([
    prisma.purchase.findMany({
      where: { currency: Currency.CNY },
      select: {
        id: true,
        date: true,
        createdAt: true,
        isLot: true,
        lotTotalOriginal: true,
        items: { select: { totalPriceOriginal: true } },
      },
    }),
    prisma.expense.findMany({
      where: { OR: [{ currency: Currency.CNY }, { extras: { some: { currency: Currency.CNY } } }] },
      select: {
        id: true,
        date: true,
        createdAt: true,
        amount: true,
        currency: true,
        extras: { select: { amount: true, currency: true } },
      },
    }),
  ]);
  return [
    ...compras.map((p) => ({
      tipo: "compra" as const,
      id: p.id,
      date: p.date,
      createdAt: p.createdAt,
      yuan: yuanDeCompra({
        isLot: p.isLot,
        lotTotalOriginal: p.lotTotalOriginal == null ? null : Number(p.lotTotalOriginal),
        items: p.items.map((i) => ({ totalPriceOriginal: Number(i.totalPriceOriginal) })),
      }),
    })),
    ...gastos.map((g) => ({
      tipo: "gasto" as const,
      id: g.id,
      date: g.date,
      createdAt: g.createdAt,
      yuan: yuanDeGasto({
        amount: Number(g.amount),
        currency: g.currency,
        extras: g.extras.map((x) => ({ amount: Number(x.amount), currency: x.currency })),
      }),
    })),
  ];
}

async function saldoActual() {
  const [cambios, consumos] = await Promise.all([traerCambios(), traerConsumos()]);
  return { cambios, saldo: calcularSaldo(cambios as CambioYuan[], consumos) };
}

// GET /yuan/saldo -> { yuan, costoUsd, unitsPerUsd, faltantes }. Es lo que usan
// Compras, Gastos y Envíos para completar la tasa al elegir CNY.
yuanRouter.get(
  "/saldo",
  asyncHandler(async (_req, res) => {
    const { saldo } = await saldoActual();
    res.json(saldo);
  })
);

// GET /yuan -> saldo, historial de cambios y resumen por contacto.
yuanRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const { cambios, saldo } = await saldoActual();
    const inicial = cambioInicial(cambios);
    res.json({
      saldo,
      // cuenta = false: es anterior al saldo inicial, así que no suma (ya está dentro de él).
      cambios: cambios.map((c) => ({ ...c, usd: round4(costoUsdCambio(c)), cuenta: cuentaParaElSaldo(c, inicial) })),
      contactos: resumenPorContacto(cambios),
    });
  })
);

/**
 * Lee el cuerpo de un cambio. Dos formas:
 *  - el contacto da la tasa: { yuan, unitsPerUsd }
 *  - se pagó en pesos: { yuan, pesos, blue } y la tasa sale de ahí.
 */
function leerCambio(body: any) {
  const yuan = Number(body?.yuan);
  if (!(yuan > 0)) throw httpError(400, "Cargá cuántos yuanes entraron.");
  const contact = typeof body?.contact === "string" ? body.contact.trim() : "";
  if (!contact) throw httpError(400, "Cargá a quién le compraste los yuanes.");
  const date = body?.date ? new Date(body.date) : new Date();
  if (Number.isNaN(date.getTime())) throw httpError(400, "La fecha no es válida.");

  const enPesos = body?.pesos != null && body.pesos !== "";
  let pesos: number | null = null;
  let blue: number | null = null;
  let unitsPerUsd: number;
  if (enPesos) {
    pesos = Number(body.pesos);
    blue = Number(body.blue);
    if (!(pesos > 0)) throw httpError(400, "Cargá cuántos pesos pagaste.");
    if (!(blue > 0)) throw httpError(400, "Cargá el dólar blue de ese día.");
    unitsPerUsd = unitsPerUsdDesdePesos(yuan, pesos, blue);
  } else {
    unitsPerUsd = Number(body?.unitsPerUsd);
    if (!(unitsPerUsd > 0)) throw httpError(400, "Cargá la tasa: cuántos yuanes es 1 USD (ej: 6.7).");
  }
  if (!tasaRazonable(unitsPerUsd)) {
    throw httpError(
      400,
      `La tasa da ${round4(unitsPerUsd)} ¥ por 1 USD y tiene que estar entre ${TASA_MINIMA} y ${TASA_MAXIMA}. ` +
        (enPesos ? "Revisá los pesos y el blue." : "Revisá la tasa (ej: 6.7).")
    );
  }
  return {
    date,
    contact,
    yuan,
    unitsPerUsd: Math.round(unitsPerUsd * 1e6) / 1e6,
    pesos,
    blue,
    isInitial: body?.isInitial === true,
  };
}

// POST /yuan -> nuevo cambio. El primero que se carga es el saldo inicial.
yuanRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const data = leerCambio(req.body);
    const creado = await prisma.$transaction(async (tx) => {
      const hayOtros = (await tx.yuanExchange.count()) > 0;
      const isInitial = data.isInitial || !hayOtros;
      // Saldo inicial hay uno solo.
      if (isInitial) await tx.yuanExchange.updateMany({ where: { isInitial: true }, data: { isInitial: false } });
      return tx.yuanExchange.create({ data: { ...data, isInitial } });
    });
    res.status(201).json(creado);
  })
);

// PUT /yuan/:id -> corrige un cambio (el saldo se recalcula solo).
yuanRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const data = leerCambio(req.body);
    const actualizado = await prisma.$transaction(async (tx) => {
      if (data.isInitial) {
        await tx.yuanExchange.updateMany({
          where: { isInitial: true, NOT: { id: req.params.id } },
          data: { isInitial: false },
        });
      }
      return tx.yuanExchange.update({ where: { id: req.params.id }, data });
    });
    res.json(actualizado);
  })
);

// DELETE /yuan/:id
yuanRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.yuanExchange.delete({ where: { id: req.params.id } });
    res.status(204).end();
  })
);
