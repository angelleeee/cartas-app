import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { estadoDerivado, type ProductoParaEstado } from "./inventory-sync.service";

const compra = (status: ProductoParaEstado["purchaseItems"][number]["status"], fecha = "2026-01-01", quantity = 1) => ({
  status,
  quantity,
  purchase: { date: new Date(fecha) },
});
const venta = (status: string, quantity = 1) => ({ quantity, sale: { status } });
const producto = (p: Partial<ProductoParaEstado>): ProductoParaEstado => ({
  status: "EN_TRANSITO_DEPOSITO",
  quantity: 1,
  purchaseItems: [],
  saleItems: [],
  ...p,
});

describe("estadoDerivado", () => {
  it("los cargados a mano (sin compra) no se tocan", () => {
    assert.equal(estadoDerivado(producto({})), null);
  });

  it("sigue el estado de la compra: llegado -> disponible", () => {
    const r = estadoDerivado(producto({ purchaseItems: [compra("RECIBIDO_DEPOSITO")] }));
    assert.deepEqual(r, { status: "DISPONIBLE", quantity: 1 });
  });

  it("en camino y no llegó siguen en tránsito", () => {
    for (const s of ["ENVIADO_DEPOSITO", "NO_LLEGADO"] as const) {
      assert.equal(estadoDerivado(producto({ purchaseItems: [compra(s)] }))?.status, "EN_TRANSITO_DEPOSITO");
    }
  });

  it("manda la compra más reciente", () => {
    const r = estadoDerivado(
      producto({ purchaseItems: [compra("RECIBIDO_DEPOSITO", "2026-03-01"), compra("ENVIADO_DEPOSITO", "2026-01-01")] })
    );
    assert.equal(r?.status, "DISPONIBLE");
  });

  it("una venta pendiente lo deja reservado aunque llegue", () => {
    const r = estadoDerivado(producto({ purchaseItems: [compra("RECIBIDO_DEPOSITO")], saleItems: [venta("PENDIENTE")] }));
    assert.equal(r?.status, "RESERVADO");
  });

  it("de varias unidades, queda reservado solo si se reservaron todas", () => {
    const base = { quantity: 3, purchaseItems: [compra("RECIBIDO_DEPOSITO", "2026-01-01", 3)] };
    assert.equal(estadoDerivado(producto({ ...base, saleItems: [venta("PENDIENTE", 2)] }))?.status, "DISPONIBLE");
    assert.equal(estadoDerivado(producto({ ...base, saleItems: [venta("PENDIENTE", 3)] }))?.status, "RESERVADO");
  });

  it("sin stock y con venta cobrada -> vendido", () => {
    const r = estadoDerivado(
      producto({ quantity: 0, purchaseItems: [compra("RECIBIDO_DEPOSITO")], saleItems: [venta("COBRADA")] })
    );
    assert.equal(r?.status, "VENDIDO");
  });

  it("con quantity: true recalcula el stock (compradas - vendidas)", () => {
    const r = estadoDerivado(
      producto({ quantity: 9, purchaseItems: [compra("RECIBIDO_DEPOSITO", "2026-01-01", 5)], saleItems: [venta("COBRADA", 2)] }),
      { quantity: true }
    );
    assert.deepEqual(r, { status: "DISPONIBLE", quantity: 3 });
  });
});
