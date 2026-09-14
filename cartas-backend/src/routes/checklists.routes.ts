import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../middleware/errorHandler";
import { registerCardChecklist } from "../services/checklist.service";

export const checklistsRouter = Router();

/**
 * GET /checklists/sets?sport=NBA
 * Devuelve las colecciones con sus inserts y paralelas anidadas (los datos
 * son pocos, así el frontend filtra en memoria: al elegir la colección
 * muestra solo SUS inserts y paralelas, como un checklist de Beckett).
 */
checklistsRouter.get(
  "/sets",
  asyncHandler(async (req, res) => {
    const sport = (req.query.sport as string)?.trim();
    const sets = await prisma.cardSet.findMany({
      where: sport ? { sport: { equals: sport, mode: "insensitive" } } : {},
      include: {
        inserts: { orderBy: { name: "asc" }, select: { name: true } },
        parallels: { orderBy: { name: "asc" }, select: { name: true, numbered: true } },
      },
      orderBy: { name: "asc" },
    });
    res.json(
      sets.map((s) => ({
        id: s.id,
        name: s.name,
        sport: s.sport,
        year: s.year,
        brand: s.brand,
        inserts: s.inserts.map((i) => i.name),
        parallels: s.parallels.map((p) => p.name),
      }))
    );
  })
);

// GET /checklists/sports -> lista de deportes/categorías del checklist
checklistsRouter.get(
  "/sports",
  asyncHandler(async (_req, res) => {
    const rows = await prisma.cardSet.findMany({
      where: { sport: { not: null } },
      distinct: ["sport"],
      select: { sport: true },
      orderBy: { sport: "asc" },
    });
    res.json(rows.map((r) => r.sport).filter(Boolean));
  })
);

/**
 * POST /checklists/import
 * body: { set, sport?, year?, brand?, inserts?: string[], parallels?: string[] }
 * Crea/enriquece una colección con una lista de inserts y paralelas
 * (pegada por el usuario desde un checklist de Beckett). Idempotente.
 */
checklistsRouter.post(
  "/import",
  asyncHandler(async (req, res) => {
    const { set, sport, year, brand, inserts = [], parallels = [] } = req.body as {
      set: string;
      sport?: string;
      year?: string;
      brand?: string;
      inserts?: string[];
      parallels?: string[];
    };
    if (!set || !set.trim()) {
      return res.status(400).json({ error: "Falta el nombre de la colección (set)." });
    }

    const result = await prisma.$transaction(async (tx) => {
      const setRow = await tx.cardSet.upsert({
        where: { name: set.trim() },
        update: {
          sport: sport?.trim() || undefined,
          year: year?.trim() || undefined,
          brand: brand?.trim() || undefined,
        },
        create: {
          name: set.trim(),
          sport: sport?.trim() || null,
          year: year?.trim() || null,
          brand: brand?.trim() || null,
        },
      });

      const cleanInserts = [...new Set(inserts.map((i) => i.trim()).filter(Boolean))];
      const cleanParallels = [...new Set(parallels.map((p) => p.trim()).filter(Boolean))];

      for (const name of cleanInserts) {
        await tx.cardInsert.upsert({
          where: { setId_name: { setId: setRow.id, name } },
          update: {},
          create: { setId: setRow.id, name },
        });
      }
      for (const name of cleanParallels) {
        await tx.cardParallel.upsert({
          where: { setId_name: { setId: setRow.id, name } },
          update: {},
          create: { setId: setRow.id, name },
        });
      }

      return { setId: setRow.id, set: setRow.name, inserts: cleanInserts.length, parallels: cleanParallels.length };
    });

    res.status(201).json(result);
  })
);

// DELETE /checklists/sets/:id -> elimina una colección y (en cascada) sus
// inserts y paralelas del checklist de referencia.
checklistsRouter.delete(
  "/sets/:id",
  asyncHandler(async (req, res) => {
    await prisma.cardSet.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);

// POST /checklists/register -> registrar una sola combinación suelta (usado
// también internamente al cargar compras). body: { sport?, set, insertName?, parallel? }
checklistsRouter.post(
  "/register",
  asyncHandler(async (req, res) => {
    const row = await prisma.$transaction((tx) => registerCardChecklist(tx, req.body));
    res.status(201).json(row);
  })
);
