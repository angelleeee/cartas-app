/**
 * La ganancia se guarda por unidad: los totales del Dashboard y de Estadísticas
 * la tienen que multiplicar por la cantidad vendida (`npm run test:db`).
 */
import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";

import { levantarApi, prisma, vaciarBase, type ApiDePrueba } from "../testing/apiDePrueba";

let api: ApiDePrueba;
before(async () => {
  api = await levantarApi();
});
after(async () => {
  await api.cerrar();
  await prisma.$disconnect();
});
beforeEach(vaciarBase);

/** Compra `cantidad` a `costo` cada una y las vende y cobra juntas por `total`. */
async function comprarYVender(tipo: "ACCESORIO" | "CARTA", cantidad: number, costo: number, total: number) {
  const vendedor = await api.post("/sellers", { name: `Vendedor ${tipo}` });
  const compra = await api.post("/purchases", {
    sellerId: vendedor.body.id,
    date: new Date().toISOString().slice(0, 10),
    currency: "USD",
    exchangeRate: 1,
    status: "RECIBIDO_DEPOSITO",
    items: [{ product: { type: tipo, name: tipo }, quantity: cantidad, unitPriceOriginal: costo }],
  });
  assert.equal(compra.status, 201, JSON.stringify(compra.body));
  const venta = await api.post("/sales/quick", {
    productId: compra.body.items[0].productId,
    quantity: cantidad,
    buyerName: "Juan Comprador",
    amountOriginal: total,
    currency: "USD",
  });
  assert.equal(venta.status, 201, JSON.stringify(venta.body));
  const pago = await api.put(`/sales/${venta.body.id}/pay`, { amountUsd: total });
  assert.equal(pago.status, 200, JSON.stringify(pago.body));
}

describe("ganancia de ventas de varias unidades", () => {
  it("cuenta todas las unidades en Dashboard, rentabilidad y Estadísticas", async () => {
    await comprarYVender("ACCESORIO", 10, 3, 50); // gana 20 (2 por unidad)
    await comprarYVender("CARTA", 1, 10, 17); // gana 7

    const resumen = (await api.get("/dashboard/summary")).body;
    assert.equal(resumen.ventasDelMesUsd, 67);
    assert.equal(resumen.gananciaDelMesUsd, 27);
    assert.equal((await api.get("/dashboard/rentabilidad")).body.gananciaUsd, 27);

    for (const vista of ["compra", "caja"]) {
      const stats = (await api.get(`/stats?vista=${vista}`)).body;
      assert.equal(stats.mes.gananciaUsd, 27, vista);
      assert.equal(stats.series.at(-1).gananciaUsd, 27, vista);
      assert.equal(stats.porCategoria[0].gananciaUsd, 27, vista);
    }
  });
});
