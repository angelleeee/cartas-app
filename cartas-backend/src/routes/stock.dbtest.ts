/**
 * Plata inmovilizada y antigüedad del stock, contra la API y la base de prueba
 * (`npm run test:db`).
 */
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import { levantarApi, prisma, vaciarBase, type ApiDePrueba } from "../testing/apiDePrueba";
import { costosReales } from "../services/distribution.service";

let api: ApiDePrueba;
let sellerId: string;
const DIA = 86_400_000;
const hace = (dias: number) => new Date(Date.now() - dias * DIA);

before(async () => {
  api = await levantarApi();
});
after(async () => {
  await api.cerrar();
  await prisma.$disconnect();
});
beforeEach(async () => {
  await vaciarBase();
  sellerId = (await api.post("/sellers", { name: "Vendedor de prueba" })).body.id;
});

async function comprar(nombre: string, { usd = 10, cantidad = 1, status = "ENVIADO_DEPOSITO", dias = 200 } = {}) {
  const r = await api.post("/purchases", {
    sellerId,
    date: hace(dias).toISOString().slice(0, 10),
    currency: "USD",
    exchangeRate: 1,
    status,
    items: [
      {
        product: { type: "CARTA", name: nombre, player: nombre, sport: "Fútbol", set: "Prizm" },
        quantity: cantidad,
        unitPriceOriginal: usd,
      },
    ],
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const item = r.body.items[0];
  return { purchaseId: r.body.id as string, itemId: item.id as string, productId: item.productId as string };
}

/** Marca la carta como llegada y corre ese registro `dias` para atrás. */
async function llego(c: { itemId: string; productId: string }, dias: number) {
  const r = await api.put(`/purchases/items/${c.itemId}/status`, { status: "RECIBIDO_DEPOSITO" });
  assert.equal(r.status, 200);
  await prisma.productHistory.updateMany({
    where: { productId: c.productId, event: "RECIBIDO_DEPOSITO" },
    data: { date: hace(dias) },
  });
}

async function lote(precio: number, cantidad: number) {
  const r = await api.post("/purchases/lots", {
    sellerId,
    date: "2026-12-01",
    currency: "USD",
    exchangeRate: 1,
    name: "Lote",
    totalPrice: precio,
    quantity: cantidad,
    status: "ENVIADO_DEPOSITO",
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body.id as string;
}
const carta = (player: string) => ({ player, sport: "Fútbol", set: "Prizm" });
const inmovilizado = async () => (await api.get("/dashboard/summary")).body.inmovilizado;
const nombres = (r: any) => r.body.items.map((i: any) => i.name ?? i.lotName);

describe("plata inmovilizada", () => {
  it("con la base vacía da 0", async () => {
    const r = await inmovilizado();
    assert.deepEqual([r.cartas, r.usd], [0, 0]);
  });

  it("separa en camino, disponible y reservado, y lo cobrado deja de contar", async () => {
    await comprar("En camino", { usd: 5 });
    await comprar("Disponible", { usd: 7, status: "RECIBIDO_DEPOSITO" });
    const carpetas = await comprar("Carpetas", { usd: 2, cantidad: 10, status: "RECIBIDO_DEPOSITO" });
    const vender = (quantity: number) =>
      api.post("/sales/quick", { productId: carpetas.productId, quantity, buyerName: "Juan", amountOriginal: 5, currency: "USD" });
    const cobrada = await vender(3);
    await api.put(`/sales/${cobrada.body.id}/pay`, { amountUsd: 15 });
    assert.equal((await prisma.product.findUniqueOrThrow({ where: { id: carpetas.productId } })).quantity, 7);
    await vender(4);

    const r = await inmovilizado();
    assert.deepEqual(r.enCamino, { cartas: 1, usd: 5 });
    assert.deepEqual(r.disponible, { cartas: 1 + 3, usd: 7 + 6 });
    assert.deepEqual(r.reservado, { cartas: 4, usd: 8 });
    assert.deepEqual([r.cartas, r.usd], [9, 26]);
  });

  it("lotes a medio cargar, con envío de Card Hobby y barco: cargado + sin cargar + no llegó = lo pagado", async () => {
    const id = await lote(100, 10);
    const suelta = await comprar("Suelta", { usd: 10 });
    const gasto = await api.post("/expenses", {
      category: "CARDHOBBY", sellerId, amount: 22, currency: "USD", exchangeRate: 1, date: "2026-12-05",
    });
    assert.equal(gasto.status, 201, JSON.stringify(gasto.body));
    const rep = await api.post(`/expenses/${gasto.body.id}/distribute`, { productIds: [suelta.productId], lotIds: [id] });
    assert.ok(rep.status < 300, JSON.stringify(rep.body));
    const barco = await api.post("/shipments", { name: "Barco" });
    assert.equal(barco.status, 201, JSON.stringify(barco.body));
    await api.post(`/shipments/${barco.body.id}/purchases`, { purchaseIds: [id] });
    const flete = await api.post("/expenses", {
      category: "ENVIO_MARITIMO", shipmentId: barco.body.id, amount: 30, currency: "USD", exchangeRate: 1, date: "2026-12-06",
    });
    assert.equal(flete.status, 201, JSON.stringify(flete.body));

    // Sin cargar: 100 + 20 (envío) + 30 (barco); la suelta, 10 + 2.
    let r = await inmovilizado();
    assert.deepEqual([r.cartas, r.usd], [11, 162]);
    assert.deepEqual(r.sinCargar, { cartas: 10, usd: 150 });

    // Con 4 cargadas y 1 que no llegó, solo se pierde la parte de esa (15).
    const c = await api.post(`/purchases/lots/${id}/cards`, { cards: ["A", "B", "C", "D"].map(carta), noLlegaron: 1 });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    r = await inmovilizado();
    assert.deepEqual([r.cartas, r.usd], [10, 147]);
    assert.deepEqual(r.sinCargar, { cartas: 5, usd: 75 });

    // Lo cargado usa el mismo costo que la venta.
    const costos = [...(await costosReales()).values()].reduce((a, x) => a + x.costoRealUnitarioUsd, 0);
    assert.equal(Math.round((costos + 75) * 100) / 100, 147);
  });

  it("lo marcado como que no llegó va aparte", async () => {
    await comprar("Perdida", { usd: 9, status: "NO_LLEGADO" });
    const r = await inmovilizado();
    assert.equal(r.usd, 0);
    assert.deepEqual(r.noLlegaron, { cartas: 1, usd: 9 });
  });

  it("no hace más consultas por tener más cartas", async () => {
    const { plataInmovilizada } = await import("../services/inmovilizado.service");
    const pool = (await import("pg")).default.Client.prototype as any;
    const original = pool.query;
    const contar = async () => {
      let n = 0;
      pool.query = function (...a: unknown[]) {
        n++;
        return original.apply(this, a);
      };
      try {
        await plataInmovilizada();
      } finally {
        pool.query = original;
      }
      return n;
    };
    await comprar("Una");
    const conUna = await contar();
    for (let i = 0; i < 15; i++) await comprar(`Otra ${i}`);
    assert.ok(conUna > 0);
    assert.equal(await contar(), conUna);
  });
});

describe("antigüedad en Inventario", () => {
  const listar = (q: string) => api.get(`/products?agruparLotes=true&ocultarVendidas=true&page=1&pageSize=2&${q}`);

  async function stock() {
    await llego(await comprar("Vieja"), 120);
    await llego(await comprar("Media"), 45);
    await llego(await comprar("Nueva"), 3);
    await comprar("Viajando");
    await comprar("Sin registro", { status: "RECIBIDO_DEPOSITO", dias: 100 });
  }

  it("dice cuántos días y desde cuándo", async () => {
    await stock();
    const { body } = await api.get("/products");
    const de = (n: string) => body.find((p: any) => p.name === n).antiguedad;
    assert.deepEqual([de("Vieja").dias, de("Vieja").desde], [120, "LLEGADA"]);
    assert.equal(de("Sin registro").desde, "COMPRA");
    assert.equal(de("Viajando").situacion, "EN_CAMINO");
  });

  it("ordena por antigüedad a través de las páginas y deja al final lo que está en camino", async () => {
    await stock();
    const paginas = [];
    for (const page of [1, 2, 3]) paginas.push(...nombres(await api.get(`/products?agruparLotes=true&page=${page}&pageSize=2&orden=antiguas`)));
    assert.deepEqual(paginas, ["Vieja", "Sin registro", "Media", "Nueva", "Viajando"]);
    const sinAgrupar = await api.get("/products?page=2&pageSize=2&orden=antiguas");
    assert.deepEqual(nombres(sinAgrupar), ["Media", "Nueva"]);
  });

  it("filtra por días antes de paginar, junto con los demás filtros", async () => {
    await stock();
    const r = await listar("masDeDias=30&orden=antiguas");
    assert.deepEqual([r.body.total, nombres(r)], [3, ["Vieja", "Sin registro"]]);
    assert.deepEqual(nombres(await listar("masDeDias=90&search=vieja")), ["Vieja"]);
    assert.equal((await listar("masDeDias=180")).body.total, 0);
    assert.equal((await listar("masDeDias=hola")).status, 400);
  });

  it("el Dashboard cuenta lo mismo que la lista de más de 90 días", async () => {
    await stock();
    const { viejas } = await inmovilizado();
    assert.deepEqual(viejas, { cartas: 2, usd: 20, productos: 2, dias: 90 });
    assert.equal((await listar("masDeDias=90")).body.totalProductos, viejas.productos);
  });

  it("un lote lleva los días de su carta más vieja y se despliega con el mismo filtro", async () => {
    const id = await lote(20, 3);
    await api.post(`/purchases/lots/${id}/cards`, { cards: [carta("A"), carta("B")] });
    const items = await prisma.purchaseItem.findMany({ where: { purchaseId: id }, include: { product: true } });
    for (const i of items) await llego({ itemId: i.id, productId: i.productId }, i.product.player === "A" ? 100 : 10);
    const r = await listar("masDeDias=90");
    assert.equal(r.body.items[0].antiguedad.dias, 100);
    assert.equal(r.body.items[0].cartas, 1);
    const cartas = await api.get(`/products?lote=${id}&masDeDias=90`);
    assert.deepEqual(cartas.body.map((p: any) => p.player), ["A"]);
  });
});
