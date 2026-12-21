import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler, httpError } from "../middleware/errorHandler";
import { ajustarPagina, leerPagina, paginado } from "../lib/paginacion";
import { cancelarVenta, crearVenta, gananciaDeVenta, resolverCliente } from "../services/sales.service";
import { cardProductData, type CardInput } from "../services/cards.service";
import { registerCardChecklist } from "../services/checklist.service";
import { bloquearCliente } from "../services/customers.service";
import { calcularCostoReal, costosUnitarios } from "../services/distribution.service";
import { precioPorUnidad, repartirProporcional, round2, round4 } from "../services/currency.service";
import { exigirLlegadas, sinLlegar } from "../services/llegadas.service";
import { TX_MARCAR } from "../services/status.service";
import { actualizarEstadoPorVentas, unidadesDisponibles } from "../services/inventory-sync.service";
import { Prisma, ProductStatus, Currency, SaleChannel, PurchaseItemStatus } from "../generated/prisma/client";

export const salesRouter = Router();

/**
 * Cuántas unidades pide la venta: 1 si no se dice. Tiene que ser un entero
 * positivo y no pasar de lo que queda sin reservar del producto.
 */
async function validarCantidad(tx: Prisma.TransactionClient, productId: string, cantidad: unknown) {
  const n = cantidad === undefined || cantidad === null || cantidad === "" ? 1 : Number(cantidad);
  if (!Number.isInteger(n) || n < 1) throw httpError(400, "La cantidad tiene que ser un número entero mayor que 0.");
  const disponibles = await unidadesDisponibles(tx, productId);
  if (n > disponibles) {
    const p = await tx.product.findUnique({ where: { id: productId }, select: { name: true, player: true } });
    const nombre = p?.player || p?.name || "El producto";
    throw httpError(
      409,
      disponibles === 0
        ? `${nombre} ya no está disponible para vender.`
        : `De ${nombre} quedan ${disponibles} sin reservar (pediste ${n}).`
    );
  }
  return n;
}

// Una venta anotada a alguien: queda PENDIENTE de pago y esas unidades
// reservadas. Una carta queda RESERVADA; un producto con stock solo si ya no
// le queda ninguna unidad libre.
async function reservarCarta(
  tx: Prisma.TransactionClient,
  venta: {
    productId: string;
    cantidad: number;
    amountOriginal: number;
    costoUnitarioUsd: number;
    comprador: { customerId: string | null; name: string | null; contact: string | null };
    currency: Currency;
    date?: string;
  }
) {
  const { productId, comprador } = venta;
  const created = await tx.sale.create({
    data: {
      date: venta.date ? new Date(venta.date) : new Date(),
      customerId: comprador.customerId,
      buyerName: comprador.name,
      buyerContact: comprador.contact,
      currency: venta.currency,
      channel: SaleChannel.WHATSAPP,
      status: "PENDIENTE",
      items: {
        create: {
          productId,
          quantity: venta.cantidad,
          // Precio por unidad: con varias, lo acordado es este precio × cantidad.
          unitPriceOriginal: venta.amountOriginal,
          unitPriceUsd: 0, // se completa al cobrar
          costRealUsdSnapshot: venta.costoUnitarioUsd,
          profitUsd: 0,
          marginPct: 0,
        },
      },
    },
    include: { items: true },
  });
  await actualizarEstadoPorVentas(tx, productId);
  await tx.productHistory.create({
    data: {
      productId,
      event: "RESERVADO",
      detail: `${venta.cantidad > 1 ? `${venta.cantidad} unidades vendidas` : "Vendida"} a ${comprador.name} (pendiente de pago)`,
    },
  });
  return created;
}

/**
 * POST /sales/quick -> "Se la vendí a alguien": anota comprador + monto
 * acordado y deja la venta PENDIENTE de pago. Todavía NO cuenta como ingreso
 * (unitPriceUsd = 0 hasta que pague). La carta queda RESERVADA.
 * body: { productId, buyerName, buyerContact?, amountOriginal, currency, date? }
 */
salesRouter.post(
  "/quick",
  asyncHandler(async (req, res) => {
    const { productId, quantity, customerId: bodyCustomerId, buyerName, buyerContact, amountOriginal, currency, date } = req.body as {
      productId: string;
      quantity?: number;
      customerId?: string;
      buyerName?: string;
      buyerContact?: string;
      amountOriginal: number;
      currency: Currency;
      date?: string;
    };

    // Las ventas se cobran en dólares o pesos; el yuan es solo para compras y envíos.
    if (currency === "CNY") throw httpError(400, "Las ventas solo pueden ser en USD o ARS.");

    const sale = await prisma.$transaction(async (tx) => {
      const cantidad = await validarCantidad(tx, productId, quantity);
      const costo = await calcularCostoReal(productId);

      // A quién se le vendió: el cliente elegido, uno que ya exista con ese
      // nombre, o uno nuevo. El nombre/contacto queda también en la venta
      // (snapshot) para mostrarlo al lado de la carta.
      const comprador = await resolverCliente(tx, {
        customerId: bodyCustomerId,
        buyerName,
        buyerContact,
      });

      return reservarCarta(tx, {
        productId,
        cantidad,
        amountOriginal,
        costoUnitarioUsd: costo.costoRealUnitarioUsd,
        comprador,
        currency,
        date,
      });
    });

    res.status(201).json(sale);
  })
);

/**
 * POST /sales/quick-batch -> varias cartas al mismo comprador, cada una con su
 * precio. Cada carta queda en su propia venta pendiente, así se cobra o se
 * cancela por separado como cualquier otra. Se anotan todas o ninguna.
 * body: { cards: [{ productId, amountOriginal }], customerId?, buyerName?, buyerContact?, currency, date? }
 */
salesRouter.post(
  "/quick-batch",
  asyncHandler(async (req, res) => {
    const { cards = [], customerId: bodyCustomerId, buyerName, buyerContact, currency, date } = req.body as {
      cards?: { productId: string; amountOriginal: number; quantity?: number }[];
      customerId?: string;
      buyerName?: string;
      buyerContact?: string;
      currency: Currency;
      date?: string;
    };

    if (currency === "CNY") throw httpError(400, "Las ventas solo pueden ser en USD o ARS.");
    if (cards.length === 0) throw httpError(400, "Elegí al menos una carta.");
    const ids = cards.map((c) => c.productId);
    if (new Set(ids).size !== ids.length) throw httpError(400, "Hay una carta repetida en la venta.");
    if (cards.some((c) => !(Number(c.amountOriginal) > 0))) throw httpError(400, "Cada carta necesita su precio.");

    const costos = await costosUnitarios(ids);

    const ventas = await prisma.$transaction(async (tx) => {
      const encontrados = await tx.product.count({ where: { id: { in: ids } } });
      if (encontrados !== ids.length) throw httpError(404, "Una de las cartas ya no está en el inventario.");
      const cantidades: number[] = [];
      for (const c of cards) cantidades.push(await validarCantidad(tx, c.productId, c.quantity));

      const comprador = await resolverCliente(tx, { customerId: bodyCustomerId, buyerName, buyerContact });

      const creadas = [];
      for (const [idx, c] of cards.entries()) {
        creadas.push(
          await reservarCarta(tx, {
            productId: c.productId,
            cantidad: cantidades[idx],
            amountOriginal: Number(c.amountOriginal),
            costoUnitarioUsd: costos[idx],
            comprador,
            currency,
            date,
          })
        );
      }
      return creadas;
    }, TX_MARCAR);

    res.status(201).json(ventas);
  })
);

/**
 * Cobra una venta: reparte el monto entre sus cartas, congela el costo, calcula
 * la ganancia y deja las cartas VENDIDAS. Si alguna no figura como llegada no
 * se puede, salvo que se pida marcarla (`marcarLlegada`).
 */
async function cobrarVenta(
  tx: Prisma.TransactionClient,
  saleId: string,
  amountUsd: number,
  { paidDate, marcarLlegada = false }: { paidDate?: string; marcarLlegada?: boolean }
) {
  const items = await tx.saleItem.findMany({ where: { saleId }, orderBy: { id: "asc" } });
  await exigirLlegadas(tx, items.map((i) => i.productId), marcarLlegada);
  // El costo se congela ACÁ, al cobrar, no al reservar: entre la reserva y
  // el pago puede haberse repartido el envío sobre la carta, y esa plata
  // también es costo. Después de cobrada ya no se recalcula.
  const costos = await costosUnitarios(items.map((i) => i.productId));
  // Una venta de una carta se lleva todo el monto; la de un lote lo
  // reparte entre sus cartas, en proporción a lo que costó cada una (por
  // cuántas unidades lleva). Lo que se guarda es por unidad.
  const partes = repartirProporcional(
    costos.map((c, idx) => c * items[idx].quantity),
    amountUsd
  );

  for (const [idx, item] of items.entries()) {
    const costRealUsd = costos[idx];
    // Lo que se guarda es el precio por unidad, con 4 decimales. Si la parte no
    // se divide justo entre las unidades (10 USD por 3), la línea se parte en
    // dos de la misma carta (2 × 3.3333 y 1 × 3.3334) para que lo cobrado
    // sume exacto.
    const [grupo, resto] = precioPorUnidad(partes[idx], item.quantity);
    const lineaCobrada = (unitPriceUsd: number) => ({
      unitPriceUsd,
      costRealUsdSnapshot: costRealUsd,
      ...gananciaDeVenta(unitPriceUsd, costRealUsd),
    });
    await tx.saleItem.update({
      where: { id: item.id },
      data: { quantity: grupo.cantidad, ...lineaCobrada(grupo.unitario) },
    });
    if (resto) {
      await tx.saleItem.create({
        data: {
          saleId,
          productId: item.productId,
          quantity: resto.cantidad,
          unitPriceOriginal: item.unitPriceOriginal,
          ...lineaCobrada(resto.unitario),
        },
      });
    }
    // Para el historial: ganancia por unidad, en promedio.
    const profitUsd = round4(partes[idx] / item.quantity - costRealUsd);
    const product = await tx.product.findUniqueOrThrow({ where: { id: item.productId } });
    const remaining = product.quantity - item.quantity;
    // El estado (VENDIDO solo si no sobró stock) se recalcula al final, ya
    // con la venta marcada como cobrada.
    await tx.product.update({ where: { id: item.productId }, data: { quantity: Math.max(remaining, 0) } });
    // El estado de la carta pasa automáticamente a VENDIDO al cobrar
    // (salvo que haya quedado stock de esa misma carta).
    if (remaining <= 0) {
      await tx.purchaseItem.updateMany({
        where: { productId: item.productId },
        data: { status: PurchaseItemStatus.VENDIDO },
      });
    }
    await tx.productHistory.create({
      data: {
        productId: item.productId,
        event: "VENDIDO",
        detail: `Cobrada${item.quantity > 1 ? ` (${item.quantity} unidades)` : ""}: US$ ${partes[idx]}${items.length > 1 ? ` (parte de US$ ${amountUsd} por ${items.length} cartas)` : ""} (ganancia US$ ${profitUsd})`,
      },
    });
  }
  const cobrada = await tx.sale.update({
    where: { id: saleId },
    data: { status: "PAGADO", paidDate: paidDate ? new Date(paidDate) : new Date() },
    include: { items: true },
  });
  for (const productId of new Set(items.map((i) => i.productId))) await actualizarEstadoPorVentas(tx, productId);
  return cobrada;
}

/**
 * POST /sales/gift -> vender una carta que me regalaron. No viene de ninguna
 * compra, así que se crea acá con sus datos y sin costo: todo lo cobrado es
 * ganancia. Queda a cobrar como cualquier venta, o ya cobrada si viene
 * `amountUsd` (lo recibido, en dólares).
 * body: { card: CardInput, customerId?, buyerName?, buyerContact?, amountOriginal, currency, date?, amountUsd? }
 */
salesRouter.post(
  "/gift",
  asyncHandler(async (req, res) => {
    const { card, customerId, buyerName, buyerContact, amountOriginal, currency, date, amountUsd } = req.body as {
      card?: Partial<CardInput>;
      customerId?: string;
      buyerName?: string;
      buyerContact?: string;
      amountOriginal: number;
      currency: Currency;
      date?: string;
      amountUsd?: number;
    };
    if (!card?.player?.trim()) throw httpError(400, "Cargá el nombre del jugador.");
    if (!card.sport?.trim()) throw httpError(400, "Elegí la categoría.");
    if (!customerId && !buyerName?.trim()) throw httpError(400, "Elegí o escribí el comprador.");
    if (!(Number(amountOriginal) > 0)) throw httpError(400, "Poné el precio de venta.");
    if (currency !== "ARS" && currency !== "USD") throw httpError(400, "Las ventas solo pueden ser en USD o ARS.");
    const cobrada = amountUsd !== undefined && amountUsd !== null;
    if (cobrada && !(Number(amountUsd) >= 0)) throw httpError(400, "El monto recibido en USD no es válido.");

    const sale = await prisma.$transaction(async (tx) => {
      const comprador = await resolverCliente(tx, { customerId, buyerName, buyerContact });
      const producto = await tx.product.create({
        data: {
          ...cardProductData({ ...card, player: card.player!, sport: card.sport!, set: card.set ?? "" }),
          type: "CARTA",
          quantity: 1,
          status: ProductStatus.DISPONIBLE,
          isGift: true,
        },
      });
      await tx.productHistory.create({ data: { productId: producto.id, event: "CREADO", detail: "Carta de regalo" } });
      await registerCardChecklist(tx, {
        sport: producto.sport,
        set: producto.set,
        insertName: producto.insertName,
        parallel: producto.parallel,
      });
      const venta = await reservarCarta(tx, {
        productId: producto.id,
        cantidad: 1,
        amountOriginal: Number(amountOriginal),
        costoUnitarioUsd: 0,
        comprador,
        currency,
        date,
      });
      return cobrada ? cobrarVenta(tx, venta.id, Number(amountUsd), { paidDate: date }) : venta;
    });
    res.status(201).json(sale);
  })
);

/** GET /sales/regalos -> las ventas de cartas de regalo, a cobrar y cobradas. Va ANTES de "/:id". */
salesRouter.get(
  "/regalos",
  asyncHandler(async (_req, res) => {
    res.json(
      await prisma.sale.findMany({
        where: { items: { some: { product: { isGift: true } } } },
        include: { items: { include: { product: true } }, customer: true },
        orderBy: [{ date: "desc" }, { id: "asc" }],
      })
    );
  })
);

/**
 * PUT /sales/:id/pay -> "Me pagó": registra el monto recibido en USD, calcula
 * la ganancia (USD − costo real) y marca la venta PAGADO. Recién acá cuenta
 * como ingreso. La carta pasa a VENDIDO.
 * Con `marcarLlegada` marca como llegadas las cartas que no lo estaban.
 * body: { amountUsd, paidDate?, marcarLlegada? }
 */
salesRouter.put(
  "/:id/pay",
  asyncHandler(async (req, res) => {
    const { amountUsd, paidDate, marcarLlegada } = req.body as {
      amountUsd: number;
      paidDate?: string;
      marcarLlegada?: boolean;
    };
    // 0 vale (carta regalada); negativo o vacío no.
    if (!(Number(amountUsd) >= 0)) throw httpError(400, "Poné el monto recibido en USD.");

    const opciones = { paidDate, marcarLlegada: marcarLlegada === true };
    const sale = await prisma.$transaction((tx) => cobrarVenta(tx, req.params.id, amountUsd, opciones), TX_MARCAR);

    res.json(sale);
  })
);

/**
 * POST /sales/pay-batch -> "Me pagó todo": cobra juntas varias ventas de un
 * cliente, cada una con su monto en USD. Se cobran todas o ninguna.
 * body: { pagos: [{ saleId, amountUsd }], paidDate?, marcarLlegada? }
 */
salesRouter.post(
  "/pay-batch",
  asyncHandler(async (req, res) => {
    const { pagos = [], paidDate, marcarLlegada } = req.body as {
      pagos?: { saleId: string; amountUsd: number }[];
      paidDate?: string;
      marcarLlegada?: boolean;
    };
    if (pagos.length === 0) throw httpError(400, "No hay ventas para cobrar.");
    if (pagos.some((p) => !(Number(p.amountUsd) >= 0))) throw httpError(400, "Cada venta necesita su monto en USD.");

    const cobradas = await prisma.$transaction(async (tx) => {
      const ventas = await tx.sale.findMany({
        where: { id: { in: pagos.map((p) => p.saleId) } },
        select: { id: true, status: true },
      });
      if (ventas.length !== pagos.length) throw httpError(404, "Una de las ventas ya no existe.");
      if (ventas.some((v) => v.status !== "PENDIENTE")) throw httpError(409, "Una de las ventas ya estaba cobrada.");
      const opciones = { paidDate, marcarLlegada: marcarLlegada === true };
      for (const p of pagos) await cobrarVenta(tx, p.saleId, Number(p.amountUsd), opciones);
      return pagos.length;
    }, TX_MARCAR);

    res.json({ cobradas });
  })
);

/**
 * POST /sales/lot -> vender un lote entero en una sola venta: todas sus cartas
 * disponibles se van juntas al mismo comprador por un precio total. El precio
 * se reparte entre ellas en proporción a lo que costó cada una, así la
 * ganancia por carta queda realista.
 *
 * Igual que la venta suelta, queda PENDIENTE de pago (todavía no es ingreso) y
 * las cartas quedan RESERVADAS hasta cobrarla.
 * body: { purchaseId, customerId?, buyerName?, buyerContact?, amountOriginal, currency, date? }
 */
salesRouter.post(
  "/lot",
  asyncHandler(async (req, res) => {
    const { purchaseId, customerId: bodyCustomerId, buyerName, buyerContact, amountOriginal, currency, date } =
      req.body as {
        purchaseId: string;
        customerId?: string;
        buyerName?: string;
        buyerContact?: string;
        amountOriginal: number;
        currency: Currency;
        date?: string;
      };

    if (currency === "CNY") throw httpError(400, "Las ventas solo pueden ser en USD o ARS.");
    if (!(Number(amountOriginal) > 0)) throw httpError(400, "Cargá el precio de venta del lote.");

    const sale = await prisma.$transaction(async (tx) => {
      const purchase = await tx.purchase.findUniqueOrThrow({
        where: { id: purchaseId },
        include: {
          items: {
            orderBy: { id: "asc" },
            include: { product: { select: { id: true, quantity: true, name: true, player: true, saleItems: { select: { id: true } } } } },
          },
        },
      });
      if (!purchase.isLot) throw httpError(400, "Esta compra no es un lote.");

      // Solo las cartas que siguen libres: las ya reservadas o vendidas sueltas
      // no se pueden volver a vender con el lote.
      const disponibles = purchase.items.filter((i) => i.product.saleItems.length === 0 && i.product.quantity > 0);
      if (disponibles.length === 0) {
        throw httpError(400, "Este lote no tiene cartas disponibles para vender.");
      }

      const { customerId, name, contact } = await resolverCliente(tx, {
        customerId: bodyCustomerId,
        buyerName,
        buyerContact,
      });

      const costos = await costosUnitarios(disponibles.map((i) => i.productId));
      const partes = repartirProporcional(costos, Number(amountOriginal));

      const created = await tx.sale.create({
        data: {
          date: date ? new Date(date) : new Date(),
          customerId,
          buyerName: name,
          buyerContact: contact,
          currency,
          channel: SaleChannel.WHATSAPP,
          status: "PENDIENTE",
          notes: `Lote${purchase.lotName ? ` «${purchase.lotName}»` : ""}: ${disponibles.length} carta(s)`,
          items: {
            create: disponibles.map((item, idx) => ({
              productId: item.productId,
              quantity: 1,
              unitPriceOriginal: partes[idx],
              unitPriceUsd: 0, // se completa al cobrar
              costRealUsdSnapshot: costos[idx],
              profitUsd: 0,
              marginPct: 0,
            })),
          },
        },
        include: { items: true },
      });

      // Todas de una: de a una, un lote de 300 cartas cortaba la transacción por tiempo.
      const ids = disponibles.map((i) => i.productId);
      await tx.product.updateMany({ where: { id: { in: ids } }, data: { status: ProductStatus.RESERVADO } });
      const detail = `Vendida con el lote${purchase.lotName ? ` «${purchase.lotName}»` : ""} a ${name ?? "un comprador"} (pendiente de pago)`;
      await tx.productHistory.createMany({ data: ids.map((productId) => ({ productId, event: "RESERVADO", detail })) });

      return { ...created, cartas: disponibles.length };
    }, TX_MARCAR);

    res.status(201).json(sale);
  })
);

salesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const { channel, customerId, status } = req.query as Record<string, string>;
    const ventas = await prisma.sale.findMany({
      where: {
        ...(channel ? { channel: channel as any } : {}),
        ...(customerId ? { customerId } : {}),
        ...(status ? { status } : {}),
      },
      include: { items: { include: { product: true } }, customer: true },
      orderBy: { date: "desc" },
    });
    // Las pendientes viajan con los nombres de sus cartas que todavía no
    // llegaron: para cobrarlas hay que marcar antes su llegada.
    const pendientes = ventas.filter((v) => v.status === "PENDIENTE");
    const faltan = new Map(
      (await sinLlegar(prisma, pendientes.flatMap((v) => v.items.map((i) => i.productId)))).map((f) => [f.id, f.nombre])
    );
    res.json(
      ventas.map((v) => ({
        ...v,
        sinLlegar: v.status === "PENDIENTE" ? v.items.flatMap((i) => faltan.get(i.productId) ?? []) : [],
      }))
    );
  })
);

/**
 * GET /sales/concretadas?page=1&pageSize=50
 * Las ventas ya cobradas, agrupadas por cliente: un renglón por cliente con
 * cuántas ventas tiene, lo cobrado, la ganancia y la fecha de la última. La
 * paginación es por cliente (el más reciente primero) y cada uno trae el
 * detalle de sus ventas. Debe ir ANTES de "/:id".
 */
salesRouter.get(
  "/concretadas",
  asyncHandler(async (req, res) => {
    const noPendiente = { status: { not: "PENDIENTE" } };
    const ventas = await prisma.sale.findMany({
      where: noPendiente,
      select: {
        id: true,
        date: true,
        customerId: true,
        buyerName: true,
        buyerContact: true,
        customer: { select: { name: true, contact: true } },
        items: { select: { quantity: true, unitPriceUsd: true, profitUsd: true } },
      },
      orderBy: [{ date: "desc" }, { id: "asc" }],
    });

    // Las ventas de un cliente son las de su ficha; las anotadas sin cliente
    // se agrupan por el nombre que se escribió (igual que en Pendientes).
    const grupos = new Map<
      string,
      {
        key: string;
        nombre: string;
        contacto: string | null;
        cantidadVentas: number;
        cartas: number;
        cobradoUsd: number;
        gananciaUsd: number;
        ultimaVenta: Date;
        ventaIds: string[];
      }
    >();
    for (const v of ventas) {
      const key = v.customerId ?? `nombre:${(v.buyerName ?? "").trim().toLowerCase()}`;
      const g = grupos.get(key) ?? {
        key,
        nombre: v.customer?.name ?? v.buyerName ?? "Sin comprador anotado",
        contacto: null,
        cantidadVentas: 0,
        cartas: 0,
        cobradoUsd: 0,
        gananciaUsd: 0,
        ultimaVenta: v.date,
        ventaIds: [],
      };
      g.contacto = g.contacto ?? v.customer?.contact ?? v.buyerContact ?? null;
      g.cantidadVentas++;
      g.ventaIds.push(v.id);
      if (v.date > g.ultimaVenta) g.ultimaVenta = v.date;
      for (const i of v.items) {
        g.cartas += i.quantity;
        g.cobradoUsd += Number(i.unitPriceUsd) * i.quantity;
        g.gananciaUsd += Number(i.profitUsd) * i.quantity;
      }
      grupos.set(key, g);
    }
    const ordenados = [...grupos.values()].sort(
      (a, b) => b.ultimaVenta.getTime() - a.ultimaVenta.getTime() || a.key.localeCompare(b.key)
    );

    const pagina = ajustarPagina(leerPagina(req.query), ordenados.length);
    const enPagina = ordenados.slice(pagina.skip, pagina.skip + pagina.take);
    const detalle = await prisma.sale.findMany({
      where: { id: { in: enPagina.flatMap((g) => g.ventaIds) } },
      include: { items: { include: { product: true } }, customer: true },
      orderBy: [{ date: "desc" }, { id: "asc" }],
    });

    res.json(
      paginado(
        enPagina.map(({ ventaIds, ...g }) => {
          const ids = new Set(ventaIds);
          return {
            ...g,
            cobradoUsd: round2(g.cobradoUsd),
            gananciaUsd: round2(g.gananciaUsd),
            ventas: detalle.filter((s) => ids.has(s.id)),
          };
        }),
        ordenados.length,
        pagina,
        { totalVentas: ventas.length }
      )
    );
  })
);

// GET /sales/:id -> moneda y precios acordados, para cobrarla, y los nombres
// de sus cartas que todavía no figuran como llegadas.
salesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const sale = await prisma.sale.findUniqueOrThrow({
      where: { id: req.params.id },
      select: {
        id: true,
        currency: true,
        status: true,
        items: { select: { productId: true, quantity: true, unitPriceOriginal: true } },
      },
    });
    const faltan = sale.status === "PENDIENTE" ? await sinLlegar(prisma, sale.items.map((i) => i.productId)) : [];
    res.json({ ...sale, sinLlegar: faltan.map((f) => f.nombre) });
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

// DELETE /sales/:id -> cancela/anula la venta y libera la carta.
// Sirve para cuando el comprador cancela la compra. Queda en el historial.
salesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    await prisma.$transaction((tx) => cancelarVenta(tx, req.params.id), TX_MARCAR);
    res.status(204).send();
  })
);

/**
 * POST /sales/:id/block-buyer -> "este comprador no cumplió": bloquea al
 * cliente de esta venta y da de baja TODAS sus reservas pendientes (las cartas
 * vuelven a estar disponibles). Sus ventas ya cobradas quedan intactas.
 * Si la venta se había anotado sin cliente asociado, se crea/vincula uno con
 * el nombre del comprador para poder marcarlo como bloqueado.
 */
salesRouter.post(
  "/:id/block-buyer",
  asyncHandler(async (req, res) => {
    const resultado = await prisma.$transaction(async (tx) => {
      const sale = await tx.sale.findUniqueOrThrow({ where: { id: req.params.id } });

      let customerId = sale.customerId;
      if (!customerId) {
        const name = sale.buyerName?.trim();
        if (!name) throw httpError(400, "Esta venta no tiene un comprador anotado, no hay a quién bloquear.");
        const existing = await tx.customer.findFirst({ where: { name: { equals: name, mode: "insensitive" } } });
        const customer = existing ?? (await tx.customer.create({ data: { name, contact: sale.buyerContact } }));
        customerId = customer.id;
        await tx.sale.update({ where: { id: sale.id }, data: { customerId } });
      }

      return bloquearCliente(tx, customerId);
    });

    res.json({ blocked: true, ...resultado });
  })
);
