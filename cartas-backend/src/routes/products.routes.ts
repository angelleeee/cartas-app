import { Router } from "express";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ajustarPagina, leerPagina, paginado, pidePagina } from "../lib/paginacion";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { calcularCostoReal, costoVacio, costosReales } from "../services/distribution.service";
import { PURCHASE_STATUS_FOR, removeIfOrphan, syncProductFromPurchase } from "../services/inventory-sync.service";

export const productsRouter = Router();

const ENVIO_SELECT = { id: true, date: true, seller: { select: { name: true } } } as const;

// GET /products?type=CARTA&status=DISPONIBLE&search=lebron&page=1&pageSize=50
// Con `page` devuelve { items, total, page, pageSize }: solo la página que se
// ve, con el total ya filtrado. Sin `page`, la lista entera.
productsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { type, status, search, player, sport, set, insertName, parallel } =
      req.query as Record<string, string>;
    const where: Prisma.ProductWhereInput = {
      ...(type ? { type: type as any } : {}),
      ...(status ? { status: status as any } : {}),
      ...(player ? { player: { equals: player, mode: "insensitive" } } : {}),
      ...(sport ? { sport: { equals: sport, mode: "insensitive" } } : {}),
      ...(set ? { set: { equals: set, mode: "insensitive" } } : {}),
      ...(insertName ? { insertName: { equals: insertName, mode: "insensitive" } } : {}),
      ...(parallel ? { parallel: { equals: parallel, mode: "insensitive" } } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { player: { contains: search, mode: "insensitive" } },
              { set: { contains: search, mode: "insensitive" } },
              { insertName: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const paginar = pidePagina(req.query);
    let pagina = leerPagina(req.query);
    let total = 0;
    if (paginar) {
      total = await prisma.product.count({ where });
      pagina = ajustarPagina(pagina, total);
    }

    const products = await prisma.product.findMany({
      where,
      // Solo lo que muestra Inventario.
      select: {
        id: true,
        type: true,
        name: true,
        quantity: true,
        status: true,
        player: true,
        set: true,
        cardNumber: true,
        language: true,
        hasDetails: true,
        insertName: true,
        parallel: true,
        description: true,
      },
      // El id desempata: con fechas iguales el orden tiene que ser fijo para
      // que una carta no salga en dos páginas (o en ninguna).
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      ...(paginar ? { skip: pagina.skip, take: pagina.take } : {}),
    });

    // Lo que cuelga de cada carta se trae aparte, tabla por tabla. Con una
    // página se pide solo lo de sus cartas; con la lista entera, todo sin
    // filtrar (pedirlo "por estas ids" con cientos de ids era más lento).
    const ids = products.map((p) => p.id);
    const deEstas = paginar ? { productId: { in: ids } } : {};
    const [saleItems, enviosRepartidos, enviosDeLote, costos, enBarco] = await Promise.all([
      // La venta viaja con la carta: Inventario es donde se gestiona qué pasa
      // con ella después de comprada (disponible / reservada / vendida).
      prisma.saleItem.findMany({
        where: deEstas,
        select: {
          productId: true,
          id: true,
          quantity: true,
          unitPriceOriginal: true,
          unitPriceUsd: true,
          sale: {
            select: { id: true, status: true, buyerName: true, buyerContact: true, currency: true, paidDate: true },
          },
        },
      }),
      // El envío de Card Hobby en el que vino la carta (su grupo en Gastos):
      // por el reparto o, si es de un lote, por el envío que cubre al lote.
      prisma.expenseDistribution.findMany({
        where: { ...deEstas, expense: { category: "CARDHOBBY" } },
        select: { productId: true, expense: { select: ENVIO_SELECT } },
      }),
      prisma.purchaseItem.findMany({
        where: { ...deEstas, purchase: { lotShipping: { isNot: null } } },
        select: { productId: true, purchase: { select: { lotShipping: { select: { expense: { select: ENVIO_SELECT } } } } } },
      }),
      // Lo que costó cada carta con el envío ya repartido, vendida o no.
      costosReales(paginar ? ids : undefined),
      // El envío marítimo (barco) en el que viaja la compra de la carta.
      prisma.purchaseItem.findMany({
        where: { ...deEstas, purchase: { shipmentId: { not: null } } },
        select: { productId: true, purchase: { select: { date: true, shipment: { select: { id: true, name: true } } } } },
        orderBy: { purchase: { date: "desc" } },
      }),
    ]);

    const ventasDe = new Map<string, Omit<(typeof saleItems)[number], "productId">[]>();
    for (const { productId, ...item } of saleItems) {
      const lista = ventasDe.get(productId);
      if (lista) lista.push(item);
      else ventasDe.set(productId, [item]);
    }
    type Envio = (typeof enviosRepartidos)[number]["expense"];
    const envioDe = new Map<string, Envio>();
    for (const d of enviosRepartidos) if (!envioDe.has(d.productId)) envioDe.set(d.productId, d.expense);
    for (const i of enviosDeLote) {
      const envio = i.purchase.lotShipping?.expense;
      if (envio && !envioDe.has(i.productId)) envioDe.set(i.productId, envio);
    }
    // Si la carta está en más de una compra, vale el barco de la más reciente.
    const barcoDe = new Map<string, { id: string; name: string }>();
    for (const i of enBarco) {
      if (i.purchase.shipment && !barcoDe.has(i.productId)) barcoDe.set(i.productId, i.purchase.shipment);
    }

    const filas = products.map((p) => ({
      ...p,
      saleItems: ventasDe.get(p.id) ?? [],
      costo: costos.get(p.id) ?? costoVacio,
      envio: envioDe.get(p.id) ?? null,
      barco: barcoDe.get(p.id) ?? null,
    }));
    res.json(paginar ? paginado(filas, total, pagina) : filas);
  })
);

/**
 * GET /products/facets -> valores distintos ya cargados para alimentar los
 * selectores editables del formulario de compras (deporte/categoría,
 * colección, insert, paralela, etc.). Permite "elegir de la lista o escribir
 * uno nuevo" sin una lista cerrada. Debe ir ANTES de "/:id".
 */
productsRouter.get(
  "/facets",
  asyncHandler(async (_req, res) => {
    const fields = ["sport", "set", "insertName", "parallel", "brand", "team", "year", "player"] as const;
    const facets: Record<string, string[]> = {};
    for (const field of fields) {
      const rows = (await prisma.product.findMany({
        where: { [field]: { not: null } } as any,
        distinct: [field] as any,
        select: { [field]: true } as any,
        orderBy: { [field]: "asc" } as any,
      })) as unknown as Array<Record<string, string | null>>;
      facets[field] = rows
        .map((r) => r[field])
        .filter((v): v is string => !!v && v.trim() !== "");
    }
    res.json(facets);
  })
);

productsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findUniqueOrThrow({
      where: { id: req.params.id },
      include: {
        history: { orderBy: { date: "asc" } },
        // Con la compra incluida para poder mostrar a qué precio y en qué
        // moneda se compró la carta (ej: al venderla, sin ir a Compras).
        purchaseItems: {
          include: {
            purchase: { select: { date: true, currency: true, seller: { select: { name: true } } } },
          },
        },
      },
    });
    const costo = await calcularCostoReal(product.id);
    res.json({ ...product, costo });
  })
);

productsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const product = await prisma.product.create({ data: req.body });
    await prisma.productHistory.create({
      data: { productId: product.id, event: "CREADO", detail: product.name },
    });
    res.status(201).json(product);
  })
);

/**
 * POST /products/sync -> alinea todo el inventario con Compras: borra las
 * cartas cuya compra se eliminó (y no tienen venta) y recalcula estado y
 * cantidad de cada carta que vino de una compra. Sirve para arreglar datos
 * cargados antes de que se sincronizaran solos.
 * Debe ir ANTES de "/:id".
 */
productsRouter.post(
  "/sync",
  asyncHandler(async (_req, res) => {
    const huerfanas = await prisma.product.findMany({
      where: { purchaseItems: { none: {} }, history: { some: { event: "COMPRA_ANULADA" } } },
      select: { id: true },
    });
    let eliminados = 0;
    for (const p of huerfanas) {
      if (await prisma.$transaction((tx) => removeIfOrphan(tx, p.id))) eliminados++;
    }

    const products = await prisma.product.findMany({
      where: { purchaseItems: { some: {} } },
      select: { id: true, status: true, quantity: true },
    });
    let actualizados = 0;
    for (const p of products) {
      const after = await prisma.$transaction(async (tx) => {
        await syncProductFromPurchase(tx, p.id, { quantity: true });
        return tx.product.findUniqueOrThrow({ where: { id: p.id }, select: { status: true, quantity: true } });
      });
      if (after.status !== p.status || after.quantity !== p.quantity) actualizados++;
    }
    res.json({ revisados: products.length, actualizados, eliminados });
  })
);

productsRouter.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const product = await prisma.$transaction(async (tx) => {
      const before = await tx.product.findUniqueOrThrow({ where: { id: req.params.id }, select: { status: true } });
      const updated = await tx.product.update({ where: { id: req.params.id }, data: req.body });
      // Si se cambió el estado desde Inventario, reflejarlo en Compras.
      const purchaseStatus = updated.status !== before.status ? PURCHASE_STATUS_FOR[updated.status] : undefined;
      if (purchaseStatus) {
        await tx.purchaseItem.updateMany({ where: { productId: updated.id }, data: { status: purchaseStatus } });
      }
      return updated;
    });
    res.json(product);
  })
);

// DELETE /products/:id -> bloqueado si el producto ya está en una compra o
// una venta (se perdería info financiera). Si no, se borra junto con su
// historial y distribuciones; los gastos asociados quedan desvinculados.
productsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const [enCompras, enVentas] = await Promise.all([
      prisma.purchaseItem.count({ where: { productId: req.params.id } }),
      prisma.saleItem.count({ where: { productId: req.params.id } }),
    ]);
    if (enCompras > 0 || enVentas > 0) {
      throw httpError(
        409,
        "No se puede eliminar: el producto está asociado a una compra o venta. Eliminá esa compra/venta primero."
      );
    }
    await prisma.$transaction(async (tx) => {
      await tx.productHistory.deleteMany({ where: { productId: req.params.id } });
      await tx.shipmentDistribution.deleteMany({ where: { productId: req.params.id } });
      await tx.expenseDistribution.deleteMany({ where: { productId: req.params.id } });
      await tx.expense.updateMany({ where: { productId: req.params.id }, data: { productId: null } });
      await tx.product.delete({ where: { id: req.params.id } });
    });
    res.status(204).send();
  })
);
