import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { claveCarta, coincide, type CartaIdentificable } from "../services/wishes.service";

export const wishesRouter = Router();

// Cartas que se le pueden ofrecer a alguien: todavía no vendidas ni reservadas
// (incluye las que están en camino, para ofrecerlas antes de que lleguen).
const cartasOfrecibles = () =>
  prisma.product.findMany({
    where: { type: "CARTA", status: { notIn: ["VENDIDO", "RESERVADO"] }, quantity: { gt: 0 } },
    select: {
      id: true,
      player: true,
      set: true,
      year: true,
      cardNumber: true,
      insertName: true,
      parallel: true,
      status: true,
    },
    orderBy: { createdAt: "desc" },
  });

// Varias copias de la misma carta (mismo jugador, colección, número, insert y
// paralela) se ofrecen una sola vez: al cliente le alcanza con saber que hay.
function sinRepetidas<T extends CartaIdentificable>(cartas: T[]) {
  const vistas = new Set<string>();
  return cartas.filter((c) => {
    const clave = claveCarta(c);
    if (vistas.has(clave)) return false;
    vistas.add(clave);
    return true;
  });
}

/** Las cartas que cada cliente ya compró o tiene reservadas (aunque sea otra copia). */
async function cartasQueYaTienen(customerIds: string[]) {
  const ventas = await prisma.sale.findMany({
    where: { customerId: { in: customerIds } },
    select: {
      customerId: true,
      items: {
        select: {
          product: {
            select: { player: true, set: true, year: true, cardNumber: true, insertName: true, parallel: true },
          },
        },
      },
    },
  });
  const tiene = new Map<string, Set<string>>();
  for (const v of ventas) {
    const claves = tiene.get(v.customerId!) ?? new Set<string>();
    for (const i of v.items) claves.add(claveCarta(i.product));
    tiene.set(v.customerId!, claves);
  }
  return tiene;
}

// Los deseos de clientes bloqueados no cuentan: no se les ofrece nada.
const deseosActivos = () =>
  prisma.customerWish.findMany({
    where: { customer: { blocked: false } },
    include: { customer: { select: { id: true, name: true, contact: true } } },
    orderBy: { createdAt: "asc" },
  });

// GET /wishes?customerId=... -> lo que busca un cliente.
wishesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const customerId = typeof req.query.customerId === "string" ? req.query.customerId : undefined;
    res.json(
      await prisma.customerWish.findMany({
        where: customerId ? { customerId } : {},
        orderBy: { createdAt: "asc" },
      })
    );
  })
);

// POST /wishes { customerId, player, set?, notes? }
wishesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { customerId, player, set, notes } = req.body ?? {};
    if (!customerId) throw httpError(400, "Falta el cliente.");
    if (typeof player !== "string" || !player.trim()) throw httpError(400, "Cargá el jugador que busca.");
    const wish = await prisma.customerWish.create({
      data: {
        customerId,
        player: player.trim(),
        set: typeof set === "string" && set.trim() ? set.trim() : null,
        notes: typeof notes === "string" && notes.trim() ? notes.trim() : null,
      },
    });
    res.status(201).json(wish);
  })
);

/**
 * GET /wishes/matches -> por cada deseo, las cartas del inventario que le
 * sirven, sin las que ese cliente ya compró o reservó. Solo vienen los deseos
 * que tienen alguna carta para ofrecer.
 */
wishesRouter.get(
  "/matches",
  asyncHandler(async (_req, res) => {
    const [wishes, cartas] = await Promise.all([deseosActivos(), cartasOfrecibles()]);
    const tiene = await cartasQueYaTienen(wishes.map((w) => w.customerId));
    res.json(
      wishes
        .map(({ customer, ...wish }) => ({
          wish,
          customer,
          products: sinRepetidas(cartas.filter((c) => coincide(wish, c) && !tiene.get(customer.id)?.has(claveCarta(c)))),
        }))
        .filter((m) => m.products.length > 0)
    );
  })
);

/**
 * POST /wishes/check { cards: [{ player, set }] } -> qué clientes buscan
 * alguna de estas cartas. Lo usa Compras para avisar apenas se carga una.
 */
wishesRouter.post(
  "/check",
  asyncHandler(async (req, res) => {
    const cards: { player?: string; set?: string | null }[] = Array.isArray(req.body?.cards) ? req.body.cards : [];
    const wishes = await deseosActivos();
    const avisos = wishes.flatMap(({ customer, ...wish }) => {
      const carta = cards.find((c) => coincide(wish, { player: c.player ?? null, set: c.set ?? null }));
      return carta ? [{ customer: { id: customer.id, name: customer.name }, wish, player: carta.player }] : [];
    });
    res.json(avisos);
  })
);

wishesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.customerWish.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
