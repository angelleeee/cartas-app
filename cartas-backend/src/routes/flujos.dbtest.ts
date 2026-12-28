/**
 * Tests de integración de los flujos principales, contra la API de verdad y
 * una base PostgreSQL de prueba. Se corren con `npm run test:db` (no con
 * `npm test`): ver scripts/test-db.ts. Cada caso arranca con la base vacía.
 */
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

// Primero: comprueba que la base sea de prueba, antes de cargar Prisma.
import { levantarApi, prisma, vaciarBase, type ApiDePrueba } from "../testing/apiDePrueba";
import { calcularCostoReal } from "../services/distribution.service";

let api: ApiDePrueba;
let sellerId: string;

before(async () => {
  api = await levantarApi();
});

after(async () => {
  await api.cerrar();
  await prisma.$disconnect();
});

beforeEach(async () => {
  await vaciarBase();
  const r = await api.post("/sellers", { name: "Vendedor de prueba" });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  sellerId = r.body.id;
});

/** Compra de una carta (o de varias unidades de un producto), ya llegada. */
async function comprar({ precioCny = 100, cantidad = 1, tasa = 0.14, vendedor = "", fecha = "2026-12-01" } = {}) {
  const r = await api.post("/purchases", {
    sellerId: vendedor || sellerId,
    date: fecha,
    currency: "CNY",
    exchangeRate: tasa,
    status: "RECIBIDO_DEPOSITO", // "Llegado": ya se puede vender
    items: [
      {
        product: { type: "CARTA", name: "Messi Prizm", player: "Messi", sport: "Fútbol", set: "Prizm" },
        quantity: cantidad,
        unitPriceOriginal: precioCny,
      },
    ],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body as { id: string; items: { id: string; productId: string; product: { id: string } }[] };
}

async function reservar(productId: string, { cantidad = 1, precio = 50 } = {}) {
  const r = await api.post("/sales/quick", {
    productId,
    quantity: cantidad,
    buyerName: "Juan Comprador",
    amountOriginal: precio,
    currency: "USD",
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body as { id: string; status: string };
}

const producto = (id: string) => prisma.product.findUniqueOrThrow({ where: { id } });
const lineas = (saleId: string) => prisma.saleItem.findMany({ where: { saleId }, orderBy: { quantity: "desc" } });
const n = (d: unknown) => Number(d);

describe("cargar una compra", () => {
  it("crea la carta, el ítem en USD y la deja disponible", async () => {
    const compra = await comprar({ precioCny: 100, tasa: 0.14 });
    assert.equal(compra.items.length, 1);

    const item = await prisma.purchaseItem.findUniqueOrThrow({ where: { id: compra.items[0].id } });
    assert.equal(n(item.unitPriceOriginal), 100);
    assert.equal(n(item.unitPriceUsd), 14); // 100 CNY × 0.14
    assert.equal(item.status, "RECIBIDO_DEPOSITO");

    const p = await producto(compra.items[0].productId);
    assert.equal(p.player, "Messi");
    assert.equal(p.status, "DISPONIBLE");
    assert.equal(p.quantity, 1);

    const historia = await prisma.productHistory.findMany({ where: { productId: p.id } });
    assert.ok(historia.some((h) => h.event === "COMPRADO"));
  });

  it("sin sesión la API no deja cargar nada", async () => {
    const r = await fetch(`${api.url}/purchases`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sellerId, date: "2026-12-01", currency: "USD", exchangeRate: 1, items: [] }),
    });
    assert.equal(r.status, 401);
    assert.equal(await prisma.purchase.count(), 0);
  });
});

describe("reservar una venta", () => {
  it("queda PENDIENTE, sin ingreso todavía, y la carta RESERVADA", async () => {
    const { items } = await comprar();
    const venta = await reservar(items[0].productId, { precio: 50 });
    assert.equal(venta.status, "PENDIENTE");

    const [linea] = await lineas(venta.id);
    assert.equal(n(linea.unitPriceOriginal), 50);
    assert.equal(n(linea.unitPriceUsd), 0); // se completa al cobrar
    assert.equal((await producto(items[0].productId)).status, "RESERVADO");
  });

  it("no deja reservar dos veces la misma carta", async () => {
    const { items } = await comprar();
    await reservar(items[0].productId);
    const r = await api.post("/sales/quick", {
      productId: items[0].productId,
      buyerName: "Otro",
      amountOriginal: 60,
      currency: "USD",
    });
    assert.equal(r.status, 409);
  });
});

describe("cobrar una venta", () => {
  it("congela el costo al cobrar (no al reservar) y calcula la ganancia", async () => {
    const { items } = await comprar({ precioCny: 100, tasa: 0.14 }); // costo 14 USD
    const venta = await reservar(items[0].productId);

    // Entre la reserva y el pago cambia el costo (ej: se repartió un envío):
    // cuenta el costo del momento del cobro.
    await prisma.purchaseItem.update({ where: { id: items[0].id }, data: { unitPriceUsd: 20 } });

    const r = await api.put(`/sales/${venta.id}/pay`, { amountUsd: 30 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.status, "PAGADO");

    const [linea] = await lineas(venta.id);
    assert.equal(n(linea.unitPriceUsd), 30);
    assert.equal(n(linea.costRealUsdSnapshot), 20);
    assert.equal(n(linea.profitUsd), 10);
    assert.equal(n(linea.marginPct), 33.33);

    const p = await producto(items[0].productId);
    assert.equal(p.status, "VENDIDO");
    assert.equal(p.quantity, 0);
    const item = await prisma.purchaseItem.findUniqueOrThrow({ where: { id: items[0].id } });
    assert.equal(item.status, "VENDIDO");

    // Después de cobrada, el costo ya no se mueve.
    await prisma.purchaseItem.update({ where: { id: items[0].id }, data: { unitPriceUsd: 25 } });
    const [despues] = await lineas(venta.id);
    assert.equal(n(despues.costRealUsdSnapshot), 20);
    assert.equal(n(despues.profitUsd), 10);
  });

  it("no cobra una carta que no figura como llegada, salvo que se la marque", async () => {
    const r = await api.post("/purchases", {
      sellerId,
      date: "2026-12-01",
      currency: "USD",
      exchangeRate: 1,
      items: [{ product: { type: "CARTA", name: "En viaje", player: "En viaje" }, quantity: 1, unitPriceOriginal: 5 }],
    });
    const productId = r.body.items[0].productId;
    // Una carta en viaje se puede reservar (es la venta anotada)...
    const venta = await reservar(productId);
    // ...pero no cobrar, salvo que se marque que llegó.
    assert.equal((await api.put(`/sales/${venta.id}/pay`, { amountUsd: 10 })).status, 409);
    const ok = await api.put(`/sales/${venta.id}/pay`, { amountUsd: 10, marcarLlegada: true });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
  });

  it("3 unidades cobradas a 10 USD suman exacto 10 (2 × 3.3333 + 1 × 3.3334)", async () => {
    const { items } = await comprar({ cantidad: 3, precioCny: 10, tasa: 0.14 });
    const venta = await reservar(items[0].productId, { cantidad: 3, precio: 4 });

    const r = await api.put(`/sales/${venta.id}/pay`, { amountUsd: 10 });
    assert.equal(r.status, 200, JSON.stringify(r.body));

    const ls = await lineas(venta.id);
    assert.deepEqual(
      ls.map((l) => [l.quantity, n(l.unitPriceUsd)]),
      [
        [2, 3.3333],
        [1, 3.3334],
      ]
    );
    const cobrado = ls.reduce((a, l) => a + l.quantity * Math.round(n(l.unitPriceUsd) * 10000), 0) / 10000;
    assert.equal(cobrado, 10);
    for (const l of ls) assert.equal(n(l.costRealUsdSnapshot), 1.4);

    const p = await producto(items[0].productId);
    assert.equal(p.quantity, 0); // las 3 unidades se descuentan una sola vez
    assert.equal(p.status, "VENDIDO");
  });
});

describe("anular una venta", () => {
  it("anular una reserva libera la carta", async () => {
    const { items } = await comprar();
    const venta = await reservar(items[0].productId);

    assert.equal((await api.delete(`/sales/${venta.id}`)).status, 204);
    assert.equal(await prisma.sale.count(), 0);
    const p = await producto(items[0].productId);
    assert.equal(p.status, "DISPONIBLE");
    assert.equal(p.quantity, 1);
  });

  it("anular una venta cobrada devuelve el stock y la carta vuelve a Llegado", async () => {
    const { items } = await comprar({ cantidad: 3, precioCny: 10 });
    const venta = await reservar(items[0].productId, { cantidad: 3 });
    await api.put(`/sales/${venta.id}/pay`, { amountUsd: 10 }); // queda en dos líneas

    assert.equal((await api.delete(`/sales/${venta.id}`)).status, 204);
    assert.equal(await prisma.sale.count(), 0);
    assert.equal(await prisma.saleItem.count(), 0);

    const p = await producto(items[0].productId);
    assert.equal(p.quantity, 3);
    assert.equal(p.status, "DISPONIBLE");
    const item = await prisma.purchaseItem.findUniqueOrThrow({ where: { id: items[0].id } });
    assert.equal(item.status, "RECIBIDO_DEPOSITO");

    const historia = await prisma.productHistory.findMany({ where: { productId: p.id } });
    assert.ok(historia.some((h) => h.event === "VENTA_CANCELADA"));
  });
});

describe("cargar un lote sin detalle", () => {
  it("se crea sin cartas y, al cargarlas, cada una se lleva su parte del precio", async () => {
    const r = await api.post("/purchases/lots", {
      sellerId,
      date: "2026-12-01",
      currency: "USD",
      exchangeRate: 1,
      name: "Lote mixto",
      totalPrice: 120,
      quantity: 10,
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const lote = r.body;
    assert.equal(lote.isLot, true);
    assert.equal(lote.lotName, "Lote mixto");
    assert.equal(lote.lotQuantity, 10);
    assert.equal(n(lote.lotTotalOriginal), 120);
    assert.equal(lote.lotSet, null); // sin detalle: sin colección
    assert.equal(lote.items.length, 0);

    const cartas = await api.post(`/purchases/lots/${lote.id}/cards`, {
      cards: [
        { player: "Di María", set: "Prizm", sport: "Fútbol" },
        { player: "Dybala", set: "Select", sport: "Fútbol" },
      ],
    });
    assert.equal(cartas.status, 201, JSON.stringify(cartas.body));
    assert.equal(cartas.body.items.length, 2);
    // El precio se divide por la cantidad comprada (10), no por las cargadas.
    for (const i of cartas.body.items) assert.equal(n(i.unitPriceUsd), 12);
  });

  it("al cargar la última carta sigue siendo un lote, hasta que se lo desarma", async () => {
    const lote = (
      await api.post("/purchases/lots", {
        sellerId,
        date: "2026-12-01",
        currency: "USD",
        exchangeRate: 1,
        totalPrice: 20,
        quantity: 2,
      })
    ).body;
    const cargado = await api.post(`/purchases/lots/${lote.id}/cards`, {
      cards: [{ player: "Di María", set: "Prizm", sport: "Fútbol" }],
      noLlegaron: 1,
    });
    assert.equal(cargado.status, 201, JSON.stringify(cargado.body));
    assert.equal(cargado.body.lotDisassembledAt, null);

    const desarmado = await api.put(`/purchases/lots/${lote.id}/disassemble`, { disassembled: true });
    assert.equal(desarmado.status, 200, JSON.stringify(desarmado.body));
    assert.ok(desarmado.body.lotDisassembledAt);
  });

  it("se puede ocultar y volver a mostrar, sin desarmarlo", async () => {
    const { id } = (
      await api.post("/purchases/lots", {
        sellerId,
        date: "2026-12-01",
        currency: "USD",
        exchangeRate: 1,
        totalPrice: 20,
        quantity: 2,
      })
    ).body;
    const oculto = await api.put(`/purchases/lots/${id}/hidden`, { hidden: true });
    assert.equal(oculto.status, 200, JSON.stringify(oculto.body));
    assert.ok(oculto.body.lotHiddenAt);
    const guardado = await prisma.purchase.findUniqueOrThrow({ where: { id } });
    assert.equal(guardado.lotDisassembledAt, null);

    const visible = await api.put(`/purchases/lots/${id}/hidden`, { hidden: false });
    assert.equal(visible.body.lotHiddenAt, null);
  });

  it("sin cantidad no se puede cargar", async () => {
    const r = await api.post("/purchases/lots", {
      sellerId,
      date: "2026-12-01",
      currency: "USD",
      exchangeRate: 1,
      totalPrice: 120,
    });
    assert.equal(r.status, 400);
    assert.equal(await prisma.purchase.count(), 0);
  });
});

describe("repartir un envío de Página amarilla", () => {
  async function otroVendedor() {
    const r = await api.post("/sellers", { name: "Otro vendedor" });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.id as string;
  }
  async function gasto(datos: Record<string, unknown>) {
    const r = await api.post("/expenses", { amount: 10, currency: "USD", exchangeRate: 1, date: "2026-12-02", ...datos });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.id as string;
  }
  const candidatas = async (expenseId: string) => {
    const r = await api.get(`/expenses/${expenseId}/distribution-candidates?days=3`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.cards as { productId: string; incluida: boolean; vendedor: string | null }[];
  };
  const envioDe = async (productId: string) => (await calcularCostoReal(productId)).envioUsd;

  it("ofrece las compras de todos los vendedores de esas fechas, sin marcar, y reparte entre las elegidas", async () => {
    const otro = await otroVendedor();
    const a = (await comprar()).items[0].productId; // 1/12, vendedor de prueba
    const b = (await comprar({ vendedor: otro, fecha: "2026-12-02" })).items[0].productId;
    const lejos = (await comprar({ fecha: "2026-11-01" })).items[0].productId; // fuera de los 3 días

    const id = await gasto({ category: "PAGINA_AMARILLA", description: "Envío Página amarilla" });
    const cards = await candidatas(id);
    assert.deepEqual(cards.map((c) => c.productId).sort(), [a, b].sort());
    assert.ok(cards.every((c) => !c.incluida), "de entrada no viene ninguna marcada");
    assert.deepEqual(cards.map((c) => c.vendedor).sort(), ["Otro vendedor", "Vendedor de prueba"]);

    const r = await api.post(`/expenses/${id}/distribute`, { productIds: [a, b], lotIds: [] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await envioDe(a), 5);
    assert.equal(await envioDe(b), 5);
    assert.equal(await envioDe(lejos), 0);

    // Al cambiar el monto del gasto, el reparto se rehace solo.
    const editado = await api.put(`/expenses/${id}`, { amount: 20 });
    assert.equal(editado.status, 200, JSON.stringify(editado.body));
    assert.equal(await envioDe(a), 10);
    assert.equal(await envioDe(b), 10);
  });

  it("una carta con el envío de Página amarilla no entra en uno de Card Hobby (ni al revés)", async () => {
    const conPagina = (await comprar()).items[0].productId;
    const libre = (await comprar()).items[0].productId;

    const pagina = await gasto({ category: "PAGINA_AMARILLA" });
    assert.equal((await api.post(`/expenses/${pagina}/distribute`, { productIds: [conPagina], lotIds: [] })).status, 200);

    // Card Hobby sigue buscando por vendedor y viene marcado, sin la ya tomada.
    const cardhobby = await gasto({ category: "CARDHOBBY", sellerId });
    const cards = await candidatas(cardhobby);
    assert.deepEqual(cards.map((c) => [c.productId, c.incluida]), [[libre, true]]);

    const doble = await api.post(`/expenses/${cardhobby}/distribute`, { productIds: [conPagina, libre], lotIds: [] });
    assert.equal(doble.status, 409, JSON.stringify(doble.body));
    assert.equal(await envioDe(conPagina), 10); // sigue con un solo envío
  });

  it("sus cartas se marcan en Llegadas, como las de Card Hobby", async () => {
    const compra = await comprar();
    await prisma.purchaseItem.updateMany({ data: { status: "ENVIADO_DEPOSITO" } }); // todavía en camino
    const id = await gasto({ category: "PAGINA_AMARILLA" });
    await api.post(`/expenses/${id}/distribute`, { productIds: [compra.items[0].productId], lotIds: [] });

    const llegadas = await api.get(`/expenses/${id}/arrivals`);
    assert.equal(llegadas.status, 200, JSON.stringify(llegadas.body));
    assert.equal(llegadas.body.expense.category, "PAGINA_AMARILLA");
    assert.deepEqual(
      llegadas.body.cards.map((c: { itemId: string }) => c.itemId),
      [compra.items[0].id]
    );

    const marcar = await api.put(`/expenses/${id}/arrivals`, {
      cards: [{ itemId: compra.items[0].id, status: "RECIBIDO_DEPOSITO" }],
    });
    assert.equal(marcar.status, 200, JSON.stringify(marcar.body));
    assert.equal(marcar.body.llegaron, 1);
    const item = await prisma.purchaseItem.findUniqueOrThrow({ where: { id: compra.items[0].id } });
    assert.equal(item.status, "RECIBIDO_DEPOSITO");
  });

  it("cuenta como envío en Estadísticas", async () => {
    await gasto({ category: "PAGINA_AMARILLA", amount: 7 });
    const r = await api.get("/stats?month=2026-12&vista=caja");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.mes.enviosUsd, 7);
  });
});
