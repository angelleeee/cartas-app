import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { toUsd } from "./currency.service";

/**
 * Conversión a USD con la convención del sistema: exchangeRate = cuántos USD
 * vale 1 unidad de la moneda original (montoUsd = monto × tasa).
 */

describe("toUsd: ARS / CNY / USD", () => {
  it("USD queda igual, con cualquier tasa", () => {
    assert.equal(toUsd(150, 1, "USD"), 150);
    assert.equal(toUsd(150, 0.139, "USD"), 150);
    assert.equal(toUsd(150, 0, "USD"), 150);
  });

  it("CNY (yuan): monto × tasa", () => {
    assert.equal(toUsd(100, 0.139, "CNY"), 13.9);
    assert.equal(toUsd(1000, 0.1385, "CNY"), 138.5);
    assert.equal(toUsd(6.7, 1 / 6.7, "CNY"), 1);
  });

  it("ARS (pesos): monto × tasa, con la tasa como 1/dólar", () => {
    assert.equal(toUsd(1230, 1 / 1230, "ARS"), 1);
    assert.equal(toUsd(61500, 1 / 1230, "ARS"), 50);
    // Un monto chico en pesos se redondea a 4 decimales.
    assert.equal(toUsd(100, 1 / 1545, "ARS"), 0.0647);
  });

  it("monto 0 da 0 en cualquier moneda", () => {
    for (const c of ["USD", "ARS", "CNY"] as const) assert.equal(toUsd(0, 0.5, c), 0);
  });

  it("montos negativos (ajustes) se convierten con el mismo signo", () => {
    assert.equal(toUsd(-100, 0.139, "CNY"), -13.9);
    assert.equal(toUsd(-12.5, 1, "USD"), -12.5);
  });

  it("ida y vuelta por la misma tasa vuelve al monto original (a 4 decimales)", () => {
    const tasa = 1 / 1545;
    const usd = toUsd(30900, tasa, "ARS");
    assert.equal(Math.round((usd / tasa) * 10000) / 10000, 30900);
  });
});
