import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { toUsd } from "./currency.service";
import { sumarCostoReal } from "./distribution.service";
import { gananciaDeVenta, repartirProporcional } from "./sales.service";

/**
 * Lo que se congela en una venta: el costo real del momento
 * (costRealUsdSnapshot), la ganancia y el margen. Son las cuentas de
 * crearVenta (sales.service) y cobrarVenta (sales.routes), sin la base.
 */

/** Una línea de venta tal como se guarda en SaleItem. */
const lineaDeVenta = (unitPriceUsd: number, costoUnitarioUsd: number) => ({
  unitPriceUsd,
  costRealUsdSnapshot: costoUnitarioUsd,
  ...gananciaDeVenta(unitPriceUsd, costoUnitarioUsd),
});

describe("gananciaDeVenta", () => {
  it("ganancia = precio - costo real; margen sobre el precio", () => {
    assert.deepEqual(gananciaDeVenta(20, 15), { profitUsd: 5, marginPct: 25 });
  });

  it("vender por debajo del costo da ganancia y margen negativos", () => {
    assert.deepEqual(gananciaDeVenta(10, 12.5), { profitUsd: -2.5, marginPct: -25 });
  });

  it("precio 0 (venta pendiente o regalo) da margen 0, no infinito", () => {
    assert.deepEqual(gananciaDeVenta(0, 7), { profitUsd: -7, marginPct: 0 });
  });

  it("redondea ganancia a 4 decimales y margen a 2", () => {
    assert.deepEqual(gananciaDeVenta(3, 1), { profitUsd: 2, marginPct: 66.67 });
    assert.deepEqual(gananciaDeVenta(0.3, 0.1), { profitUsd: 0.2, marginPct: 66.67 });
  });

  it("una venta en pesos se convierte antes de calcular la ganancia", () => {
    // 30.900 ARS con el dólar a 1545 = 20 USD; la carta costó 15 USD.
    const unit = toUsd(30900, 1 / 1545, "ARS");
    assert.equal(unit, 20);
    assert.deepEqual(gananciaDeVenta(unit, 15), { profitUsd: 5, marginPct: 25 });
  });
});

describe("costRealUsdSnapshot: el costo queda congelado en la venta", () => {
  const compra = [{ quantity: 1, unitPriceUsd: 10 }];

  it("la venta guarda el costo real del momento en que se cobra", () => {
    const costo = sumarCostoReal({
      purchaseItems: compra,
      distributions: [{ assignedCostUsd: 2 }],
      expenseDistributions: [],
      expenses: [],
    }).costoRealUnitarioUsd;
    assert.deepEqual(lineaDeVenta(20, costo), {
      unitPriceUsd: 20,
      costRealUsdSnapshot: 12,
      profitUsd: 8,
      marginPct: 40,
    });
  });

  it("un cambio posterior en un envío no altera una venta cerrada", () => {
    const costoAlVender = sumarCostoReal({
      purchaseItems: compra,
      distributions: [{ assignedCostUsd: 2 }],
      expenseDistributions: [],
      expenses: [],
    }).costoRealUnitarioUsd;
    const venta = lineaDeVenta(20, costoAlVender);
    const congelada = structuredClone(venta);

    // Después se re-reparte el envío y a la carta le toca más.
    const costoNuevo = sumarCostoReal({
      purchaseItems: compra,
      distributions: [{ assignedCostUsd: 5 }],
      expenseDistributions: [],
      expenses: [],
    }).costoRealUnitarioUsd;
    assert.equal(costoNuevo, 15);

    // La venta ya hecha no se recalcula: guarda valores, no una referencia al
    // costo. (Y en el código, costRealUsdSnapshot/profitUsd/marginPct solo se
    // escriben al crear o cobrar la venta: ver crearVenta y cobrarVenta.)
    assert.deepEqual(venta, congelada);
    assert.equal(venta.costRealUsdSnapshot, 12);
    assert.equal(venta.profitUsd, 8);

    // Una venta nueva de la misma carta sí usa el costo nuevo.
    assert.equal(lineaDeVenta(20, costoNuevo).profitUsd, 5);
  });

  it("cobrar una venta de varias cartas reparte el monto por costo y congela cada una", () => {
    // Como cobrarVenta: 30 USD por dos cartas que costaron 10 y 5.
    const costos = [10, 5];
    const partes = repartirProporcional(costos, 30);
    const lineas = partes.map((p, idx) => lineaDeVenta(p, costos[idx]));
    assert.deepEqual(lineas, [
      { unitPriceUsd: 20, costRealUsdSnapshot: 10, profitUsd: 10, marginPct: 50 },
      { unitPriceUsd: 10, costRealUsdSnapshot: 5, profitUsd: 5, marginPct: 50 },
    ]);
  });
});
