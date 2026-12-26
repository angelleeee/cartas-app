import { Router } from "express";
import { Prisma } from "../generated/prisma/client";
import { prisma } from "../lib/prisma";
import { ajustarPagina, leerPagina, paginado, pidePagina } from "../lib/paginacion";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { coincideTexto, hayFiltroDeTexto } from "../services/busqueda.service";
import { rangoDelMes } from "../lib/mes";
import { costoCompraUsd } from "../services/maritimo.service";
import { calcularCostoReal, costoVacio, costosReales } from "../services/distribution.service";
import { PRODUCT_STATUS_FOR, PURCHASE_STATUS_FOR, removeIfOrphan, syncProductFromPurchase } from "../services/inventory-sync.service";
import { GASTOS_REPARTIBLES } from "../services/lots.service";
import { antiguedades, type Antiguedad } from "../services/antiguedad.service";

export const productsRouter = Router();

const ENVIO_SELECT = { id: true, date: true, seller: { select: { name: true } } } as const;

const PRODUCT_SELECT = {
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
  isGift: true,
  insertName: true,
  parallel: true,
  description: true,
  salePrice: true,
  salePriceCurrency: true,
} as const;
type ProductoBase = Prisma.ProductGetPayload<{ select: typeof PRODUCT_SELECT }>;

/** Los filtros de Inventario (y `lote`: solo las cartas de esa compra). */
async function filtrosDeInventario(q: Record<string, string>): Promise<Prisma.ProductWhereInput> {
  const where = await filtrosDeLaCarta(q);
  const dias = masDeDias(q);
  if (dias === null) return where;
  // Los días sin vender salen del historial: se calculan acá y se sigue la
  // consulta con las que pasan, así la paginación y los totales ya las cuentan.
  const edades = await antiguedades(where);
  return { id: { in: [...edades].filter(([, a]) => a.dias !== null && a.dias > dias).map(([id]) => id) } };
}

/** `masDeDias=90`: solo lo que lleva más de 90 días en Argentina sin venderse. */
function masDeDias(q: Record<string, string>): number | null {
  if (!q.masDeDias) return null;
  const dias = Number(q.masDeDias);
  if (!Number.isInteger(dias) || dias < 0) throw httpError(400, "Los días tienen que ser un número entero.");
  return dias;
}

async function filtrosDeLaCarta(q: Record<string, string>): Promise<Prisma.ProductWhereInput> {
  const { type, status, lote, mes } = q;
  const base: Prisma.ProductWhereInput = {
    // Por mes de compra (YYYY-MM).
    ...(mes ? { AND: [{ purchaseItems: { some: { purchase: { date: rangoDelMes(mes) } } } }] } : {}),
    ...(type ? { type: type as any } : {}),
    ...(status ? { status: status as any } : {}),
    ...(lote ? { purchaseItems: { some: { purchaseId: lote } } } : {}),
  };
  if (!hayFiltroDeTexto(q)) return base;
  // La búsqueda y los filtros de texto ignoran tildes: se comparan acá, sobre
  // las que pasan los demás filtros, y se sigue la consulta con esas ids.
  const candidatas = await prisma.product.findMany({
    where: base,
    select: {
      id: true,
      name: true,
      player: true,
      sport: true,
      set: true,
      insertName: true,
      parallel: true,
      cardNumber: true,
      language: true,
      year: true,
      brand: true,
      team: true,
      description: true,
    },
  });
  return { ...base, id: { in: candidatas.filter((p) => coincideTexto(q, p)).map((p) => p.id) } };
}

/**
 * Los lotes comprados que todavía no tienen ninguna carta cargada y coinciden
 * con los filtros. Inventario lista cartas, así que sin esto no figuraban.
 */
async function lotesSinCartas(q: Record<string, string>) {
  // La antigüedad es de cada carta: un lote sin cartas cargadas no la tiene.
  if (q.lote || q.masDeDias || (q.type && q.type !== "CARTA")) return [];
  const lotes = await prisma.purchase.findMany({
    where: {
      isLot: true,
      lotDisassembledAt: null,
      items: { none: {} },
      ...(q.mes ? { date: rangoDelMes(q.mes) } : {}),
    },
    select: {
      id: true,
      status: true,
      createdAt: true,
      lotName: true,
      lotSport: true,
      lotSet: true,
      lotInsert: true,
      lotParallel: true,
      lotQuantity: true,
      lotMissingQty: true,
    },
  });
  return lotes.filter(
    (l) =>
      // Si no llegó ninguna, no queda nada por cargar.
      (l.lotQuantity == null || l.lotQuantity > l.lotMissingQty) &&
      (!q.status || PRODUCT_STATUS_FOR[l.status] === q.status) &&
      coincideTexto(q, {
        name: l.lotName ?? "",
        player: null,
        sport: l.lotSport,
        set: l.lotSet,
        insertName: l.lotInsert,
        parallel: l.lotParallel,
      })
  );
}

// El id desempata: con fechas iguales el orden tiene que ser fijo para que
// una carta no salga en dos páginas (o en ninguna).
const ORDEN_INVENTARIO = [{ createdAt: "desc" as const }, { id: "asc" as const }];

/**
 * Para `orden=antiguas`: primero lo que más días lleva; lo que no tiene días
 * (en camino, no llegó, vendido) va al final, en el orden de siempre.
 */
const masAntiguaPrimero = (a: number | null, b: number | null) => (b ?? -1) - (a ?? -1);

/**
 * Lo que cuelga de cada carta (ventas, envío de Card Hobby, barco y costo), traído
 * aparte, tabla por tabla. Con `soloEstas` se pide solo lo de esas cartas; sin
 * eso, todo sin filtrar (pedirlo "por estas ids" con cientos de ids era más lento).
 */
async function enriquecer(products: ProductoBase[], soloEstas: boolean) {
  const ids = products.map((p) => p.id);
  const deEstas = soloEstas ? { productId: { in: ids } } : {};
  const [saleItems, enviosRepartidos, enviosDeLote, costos, enBarco, edades] = await Promise.all([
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
    // El envío de Card Hobby o de Página amarilla en el que vino la carta (su
    // grupo en Gastos): por el reparto o, si es de un lote, por el envío que
    // cubre al lote.
    prisma.expenseDistribution.findMany({
      where: { ...deEstas, expense: { category: { in: GASTOS_REPARTIBLES } } },
      select: { productId: true, expense: { select: ENVIO_SELECT } },
    }),
    prisma.purchaseItem.findMany({
      where: { ...deEstas, purchase: { lotShipping: { isNot: null } } },
      select: { productId: true, purchase: { select: { lotShipping: { select: { expense: { select: ENVIO_SELECT } } } } } },
    }),
    // Lo que costó cada carta con el envío ya repartido, vendida o no.
    costosReales(soloEstas ? ids : undefined),
    // El envío marítimo (barco) en el que viaja la compra de la carta.
    prisma.purchaseItem.findMany({
      where: { ...deEstas, purchase: { shipmentId: { not: null } } },
      select: { productId: true, purchase: { select: { date: true, shipment: { select: { id: true, name: true } } } } },
      orderBy: { purchase: { date: "desc" } },
    }),
    antiguedades(soloEstas ? { id: { in: ids } } : {}),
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

  return products.map((p) => ({
    ...p,
    saleItems: ventasDe.get(p.id) ?? [],
    costo: costos.get(p.id) ?? costoVacio,
    envio: envioDe.get(p.id) ?? null,
    barco: barcoDe.get(p.id) ?? null,
    // null: vendida.
    antiguedad: edades.get(p.id) ?? null,
  }));
}

/** Un lote lleva los días de su carta más vieja (o si no tiene ninguna acá, el estado de las demás). */
const antiguedadDelLote = (cartas: Antiguedad[]): Antiguedad | null =>
  [...cartas].sort((a, b) => masAntiguaPrimero(a.dias, b.dias))[0] ?? null;

/**
 * La fila de un lote en Inventario: el título del lote y cómo están las cartas
 * que coinciden con los filtros (`ids`), sin listarlas. Las cartas se piden
 * aparte con GET /products?lote=<id> al desplegarlo.
 */
async function filasDeLotes(lotes: { purchaseId: string; ids: string[]; vendidas: number; ocultas: number }[]) {
  const filas = new Map<string, unknown>();
  if (lotes.length === 0) return filas;
  const todas = lotes.flatMap((l) => l.ids);
  // Para «Vender lote»: las cartas libres de TODO el lote (con o sin filtros),
  // con la misma regla que POST /sales/lot (sin ninguna venta y con stock).
  const itemsDeLotes = await prisma.purchaseItem.findMany({
    where: { purchaseId: { in: lotes.map((l) => l.purchaseId) } },
    select: { purchaseId: true, productId: true, product: { select: { quantity: true, status: true, _count: { select: { saleItems: true } } } } },
  });
  const libres = itemsDeLotes.filter((i) => i.product.quantity > 0 && i.product._count.saleItems === 0);
  const [compras, productos, ventas, costos, costosLibres, edades] = await Promise.all([
    prisma.purchase.findMany({
      where: { id: { in: lotes.map((l) => l.purchaseId) } },
      select: {
        id: true,
        lotName: true,
        lotSet: true,
        status: true,
        isLot: true,
        lotQuantity: true,
        lotMissingQty: true,
        lotTotalOriginal: true,
        currency: true,
        exchangeRate: true,
        lotSalePrice: true,
        lotSalePriceCurrency: true,
        date: true,
        seller: { select: { name: true } },
        shipment: { select: { id: true, name: true } },
        lotShipping: { select: { expense: { select: ENVIO_SELECT } } },
        _count: { select: { items: true } },
      },
    }),
    prisma.product.findMany({ where: { id: { in: todas } }, select: { id: true, status: true, quantity: true } }),
    prisma.saleItem.findMany({
      where: { productId: { in: todas }, sale: { status: "PENDIENTE" } },
      select: { productId: true, quantity: true },
    }),
    costosReales(todas),
    costosReales(libres.map((i) => i.productId)),
    antiguedades({ id: { in: todas } }),
  ]);
  const libresDe = new Map<string, { cartas: number; costoUsd: number; sinLlegar: number }>();
  for (const i of libres) {
    const l = libresDe.get(i.purchaseId) ?? { cartas: 0, costoUsd: 0, sinLlegar: 0 };
    l.cartas++;
    if (i.product.status !== "DISPONIBLE") l.sinLlegar++;
    l.costoUsd += costosLibres.get(i.productId)?.costoRealUnitarioUsd ?? 0;
    libresDe.set(i.purchaseId, l);
  }
  const compraDe = new Map(compras.map((c) => [c.id, c]));
  const productoDe = new Map(productos.map((p) => [p.id, p]));
  const reservadasDe = new Map<string, number>();
  for (const v of ventas) reservadasDe.set(v.productId, (reservadasDe.get(v.productId) ?? 0) + v.quantity);

  for (const l of lotes) {
    const c = compraDe.get(l.purchaseId);
    if (!c) continue;
    const estados: Record<string, number> = {};
    let disponibles = 0;
    let costoUsd = 0;
    for (const id of l.ids) {
      const p = productoDe.get(id);
      if (!p) continue;
      estados[p.status] = (estados[p.status] ?? 0) + 1;
      if (p.quantity - (reservadasDe.get(id) ?? 0) > 0) disponibles++;
      costoUsd += costos.get(id)?.costoRealUnitarioUsd ?? 0;
    }
    // Sin ninguna carta cargada, el lote muestra su propio estado y lo que costó.
    const sinCartas = c._count.items === 0;
    if (sinCartas) {
      estados[PRODUCT_STATUS_FOR[c.status]] = 1;
      costoUsd = costoCompraUsd({ ...c, items: [] });
    }
    filas.set(l.purchaseId, {
      tipo: "lote" as const,
      purchaseId: c.id,
      lotName: c.lotName || c.lotSet || "Lote sin nombre",
      seller: c.seller,
      date: c.date,
      cartas: l.ids.length,
      // Vendidas entre las que coinciden, y cuántas de ellas quedaron ocultas.
      vendidas: l.vendidas,
      ocultas: l.ocultas,
      cartasDelLote: c._count.items,
      // Cuántas se compraron y cuántas faltan cargar (sin las que no llegaron).
      compradas: c.lotQuantity,
      porCargar: c.lotQuantity == null ? null : Math.max(c.lotQuantity - c._count.items - c.lotMissingQty, 0),
      estados,
      antiguedad: antiguedadDelLote(l.ids.flatMap((id) => edades.get(id) ?? [])),
      disponibles,
      costoUsd: Math.round(costoUsd * 100) / 100,
      // Las que se venderían con «Vender lote» y lo que costaron.
      // Precio anotado para vender el lote entero.
      precio: c.lotSalePrice != null && c.lotSalePriceCurrency ? { amount: Number(c.lotSalePrice), currency: c.lotSalePriceCurrency } : null,
      libres: libresDe.get(c.id)?.cartas ?? 0,
      // De las libres, las que no están disponibles: el lote se reserva, no se vende.
      libresSinLlegar: libresDe.get(c.id)?.sinLlegar ?? 0,
      costoLibresUsd: Math.round((libresDe.get(c.id)?.costoUsd ?? 0) * 100) / 100,
      envio: c.lotShipping?.expense ?? null,
      barco: c.shipment ?? null,
    });
  }
  return filas;
}

/**
 * GET /products?type=CARTA&status=DISPONIBLE&search=lebron&page=1&pageSize=50
 * Con `page` devuelve { items, total, page, pageSize }: solo la página que se
 * ve, con el total ya filtrado. Sin `page`, la lista entera.
 * Con `agruparLotes=true` (Inventario), las cartas de cada lote (no desarmado)
 * van juntas en una sola fila { tipo: "lote", ... } y la paginación cuenta
 * filas: un lote es una, aunque todavía no tenga cartas cargadas.
 * `totalProductos` es cuántas cartas coinciden.
 * Con `lote=<id de compra>`, solo las cartas de ese lote (para desplegarlo).
 * Con `ocultarVendidas=true` las vendidas no se listan (salvo que se filtre
 * por un estado). `masDeDias=90` deja lo que lleva más de 90 días en Argentina
 * sin venderse y `orden=antiguas` pone primero lo más viejo (sin eso, lo último
 * cargado). `vendidas` dice cuántas de las que coinciden están vendidas.
 */
productsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const q = req.query as Record<string, string>;
    const where = await filtrosDeInventario(q);
    const ocultar = q.ocultarVendidas === "true" && !q.status;
    const antiguas = q.orden === "antiguas";
    // Para las consultas que listan directo (sin agrupar por lote).
    const visibles: Prisma.ProductWhereInput = ocultar ? { AND: [where, { status: { not: "VENDIDO" } }] } : where;

    if (!pidePagina(req.query)) {
      const products = await prisma.product.findMany({ where: visibles, select: PRODUCT_SELECT, orderBy: ORDEN_INVENTARIO });
      const lista = await enriquecer(products, !!q.lote);
      if (antiguas) lista.sort((a, b) => masAntiguaPrimero(a.antiguedad?.dias ?? null, b.antiguedad?.dias ?? null));
      return res.json(lista);
    }

    if (q.agruparLotes !== "true") {
      const total = await prisma.product.count({ where: visibles });
      const pagina = ajustarPagina(leerPagina(req.query), total);
      if (antiguas) {
        // Los días no están en la base: se ordenan los ids y se trae la página.
        const [todas, edades] = await Promise.all([
          prisma.product.findMany({ where: visibles, select: { id: true }, orderBy: ORDEN_INVENTARIO }),
          antiguedades(visibles),
        ]);
        const ids = todas
          .sort((a, b) => masAntiguaPrimero(edades.get(a.id)?.dias ?? null, edades.get(b.id)?.dias ?? null))
          .slice(pagina.skip, pagina.skip + pagina.take)
          .map((p) => p.id);
        const deLaPagina = await prisma.product.findMany({ where: { id: { in: ids } }, select: PRODUCT_SELECT });
        deLaPagina.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
        return res.json(paginado(await enriquecer(deLaPagina, true), total, pagina));
      }
      const products = await prisma.product.findMany({
        where: visibles,
        select: PRODUCT_SELECT,
        orderBy: ORDEN_INVENTARIO,
        skip: pagina.skip,
        take: pagina.take,
      });
      return res.json(paginado(await enriquecer(products, true), total, pagina));
    }

    // Todas las que coinciden, livianas, con su lote si es un lote sin
    // desarmar. El lote ocupa el lugar de su carta más nueva.
    const edades = antiguas ? await antiguedades(where) : null;
    const livianas = await prisma.product.findMany({
      where,
      select: {
        id: true,
        status: true,
        createdAt: true,
        purchaseItems: {
          where: { purchase: { isLot: true, lotDisassembledAt: null } },
          select: { purchaseId: true },
          take: 1,
        },
      },
      orderBy: ORDEN_INVENTARIO,
    });
    // `fecha` ordena las filas: la de la carta, o la de la más nueva del lote.
    type Lote = { tipo: "lote"; purchaseId: string; ids: string[]; vendidas: number; ocultas: number; fecha: Date; dias: number | null };
    type Unidad = { tipo: "producto"; id: string; fecha: Date; dias: number | null } | Lote;
    const unidades: Unidad[] = [];
    const loteDe = new Map<string, Lote>();
    let vendidas = 0;
    let mostradas = 0;
    for (const p of livianas) {
      const vendida = p.status === "VENDIDO";
      if (vendida) vendidas++;
      const oculta = vendida && ocultar;
      if (!oculta) mostradas++;
      const dias = edades?.get(p.id)?.dias ?? null;
      const purchaseId = p.purchaseItems[0]?.purchaseId;
      if (!purchaseId) {
        if (!oculta) unidades.push({ tipo: "producto", id: p.id, fecha: p.createdAt, dias });
        continue;
      }
      let lote = loteDe.get(purchaseId);
      if (!lote) {
        lote = { tipo: "lote", purchaseId, ids: [], vendidas: 0, ocultas: 0, fecha: p.createdAt, dias };
        loteDe.set(purchaseId, lote);
        unidades.push(lote);
      }
      if (masAntiguaPrimero(dias, lote.dias) < 0) lote.dias = dias;
      if (vendida) lote.vendidas++;
      if (oculta) lote.ocultas++;
      else lote.ids.push(p.id);
    }
    // Un lote con todas sus cartas ocultas no ocupa fila.
    const filas = unidades.filter((u) => u.tipo === "producto" || u.ids.length > 0);
    // Los lotes sin cartas cargadas van en su lugar por fecha de carga.
    for (const l of await lotesSinCartas(q)) {
      filas.push({ tipo: "lote", purchaseId: l.id, ids: [], vendidas: 0, ocultas: 0, fecha: l.createdAt, dias: null });
    }
    filas.sort((a, b) => (antiguas && masAntiguaPrimero(a.dias, b.dias)) || b.fecha.getTime() - a.fecha.getTime());

    const pagina = ajustarPagina(leerPagina(req.query), filas.length);
    const enPagina = filas.slice(pagina.skip, pagina.skip + pagina.take);
    const idsSueltas = enPagina.flatMap((u) => (u.tipo === "producto" ? [u.id] : []));
    const [sueltas, lotes] = await Promise.all([
      prisma.product
        .findMany({ where: { id: { in: idsSueltas } }, select: PRODUCT_SELECT })
        .then((ps) => enriquecer(ps, true)),
      filasDeLotes(enPagina.filter((u): u is Lote => u.tipo === "lote")),
    ]);
    const sueltaDe = new Map(sueltas.map((p) => [p.id, p]));
    const items = enPagina
      .map((u) => (u.tipo === "producto" ? sueltaDe.get(u.id) : lotes.get(u.purchaseId)))
      .filter(Boolean);
    res.json(paginado(items, filas.length, pagina, { totalProductos: mostradas, vendidas }));
  })
);

/**
 * PUT /products/:id/price  { amount: number | null, currency: "ARS" | "USD" }
 * Anota el precio al que se ofrece una unidad del producto (o lo quita con
 * amount null). Va aparte de la edición de la carta: no toca ni la compra ni el costo.
 */
productsRouter.put(
  "/:id/price",
  asyncHandler(async (req, res) => {
    const { amount, currency } = req.body as { amount?: number | string | null; currency?: string };
    if (amount === null || amount === undefined || amount === "") {
      const p = await prisma.product.update({
        where: { id: req.params.id },
        data: { salePrice: null, salePriceCurrency: null },
        select: { id: true, salePrice: true, salePriceCurrency: true },
      });
      return res.json(p);
    }
    const monto = Number(amount);
    if (!Number.isFinite(monto) || monto < 0) throw httpError(400, "El precio no es válido.");
    // Los precios al público son en pesos o en dólares; el yuan es solo para compras.
    if (currency !== "ARS" && currency !== "USD") throw httpError(400, "La moneda tiene que ser pesos (ARS) o dólares (USD).");
    const p = await prisma.product.update({
      where: { id: req.params.id },
      data: { salePrice: monto, salePriceCurrency: currency },
      select: { id: true, salePrice: true, salePriceCurrency: true },
    });
    res.json(p);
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
    // Meses en los que hubo compras (el más nuevo primero), para filtrar Inventario.
    const compras = await prisma.purchase.findMany({ select: { date: true }, orderBy: { date: "desc" } });
    const meses = [...new Set(compras.map((c) => c.date.toISOString().slice(0, 7)))];
    res.json({ ...facets, meses });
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
            // (lo de lote y cantidad de cartas lo usa la edición desde Inventario).
            purchase: {
              select: {
                date: true,
                currency: true,
                isLot: true,
                lotName: true,
                seller: { select: { name: true } },
                _count: { select: { items: true } },
              },
            },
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
