import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { round2, round4, toUsd } from "./currency.service";
import { divisorLote } from "./lots.service";
import { repartirProporcional } from "./sales.service";

/**
 * Tests de la plata: las funciones puras que deciden cuánto costó cada carta
 * y cuánto se ganó. No tocan la base, así que corren solas y rápido.
 */

describe("round2 / round4", () => {
  it("redondea a la cantidad de decimales que guarda la base", () => {
    assert.equal(round2(12.344), 12.34);
    assert.equal(round2(12.346), 12.35);
    assert.equal(round4(0.123456), 0.1235);
  });

  it("no arrastra la basura de los flotantes", () => {
    // 0.1 + 0.2 === 0.30000000000000004
    assert.equal(round4(0.1 + 0.2), 0.3);
    assert.equal(round2(1.005 * 100) / 100, 1.005);
  });

  it("deja en paz lo que ya entra en los decimales", () => {
    assert.equal(round4(12.345), 12.345);
    assert.equal(round2(0), 0);
  });
});

describe("toUsd", () => {
  it("un monto en USD queda EXACTO, sin redondear", () => {
    // Es lo que hace que el precio que se anota sea el precio que se guarda.
    assert.equal(toUsd(12.345, 1, "USD"), 12.345);
    assert.equal(toUsd(0.00001, 999, "USD"), 0.00001);
  });

  it("convierte con la convención usdPerUnit: monto * tasa", () => {
    // 1 USD = 6,7 CNY  ->  tasa = 1/6,7
    assert.equal(toUsd(67, 1 / 6.7, "CNY"), 10);
    // 1 USD = 1545 ARS
    assert.equal(toUsd(1545, 1 / 1545, "ARS"), 1);
  });

  it("recorta a 4 decimales, que es la precisión de la base", () => {
    assert.equal(toUsd(100, 0.1493, "CNY"), 14.93);
    assert.equal(toUsd(1, 1 / 3, "CNY"), 0.3333);
  });
});

describe("divisorLote", () => {
  it("un lote se divide por la cantidad comprada, lleguen o no todas", () => {
    assert.equal(divisorLote(3, 10), 10);
  });

  it("un lote viejo sin cantidad cae a las cartas cargadas", () => {
    assert.equal(divisorLote(7, null), 7);
  });

  it("cantidad 0 es un dato real, no un faltante", () => {
    assert.equal(divisorLote(5, 0), 0);
  });
});

describe("repartirProporcional", () => {
  it("sin cartas no reparte nada", () => {
    assert.deepEqual(repartirProporcional([], 100), []);
  });

  it("una sola carta se lleva el monto EXACTO que se cargó", () => {
    // La venta suelta no puede perder ni un centésimo del precio anotado.
    for (const precio of [12.5, 99.99, 12.345, 0.0001, 15000]) {
      assert.deepEqual(repartirProporcional([7.77], precio), [precio]);
    }
  });

  it("reparte en proporción a lo que costó cada carta", () => {
    assert.deepEqual(repartirProporcional([2, 1, 1], 100), [50, 25, 25]);
  });

  it("la suma da exactamente el total aunque no se pueda partir justo", () => {
    const casos: [number[], number][] = [
      [[1, 1, 1], 10],
      [[5, 3, 2], 12.345],
      [[1, 1, 1, 1, 1, 1, 1], 99.99],
      [[3, 1], 0.03],
    ];
    for (const [pesos, total] of casos) {
      const partes = repartirProporcional(pesos, total);
      assert.equal(partes.length, pesos.length);
      assert.equal(round4(partes.reduce((a, b) => a + b, 0)), total);
    }
  });

  it("sin costos cargados divide por partes iguales", () => {
    const partes = repartirProporcional([0, 0, 0], 10);
    assert.equal(round4(partes.reduce((a, b) => a + b, 0)), 10);
    assert.deepEqual(partes.slice(0, 2), [3.3333, 3.3333]);
  });

  it("un costo negativo no le resta parte a las demás", () => {
    const partes = repartirProporcional([-5, 1, 1], 10);
    assert.equal(partes[0], 0);
    assert.equal(round4(partes.reduce((a, b) => a + b, 0)), 10);
  });
});
