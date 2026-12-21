import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { round2, round4 } from "./currency.service";
import {
  calcularSaldo,
  cambioInicial,
  costoUsdCambio,
  cuentaParaElSaldo,
  resumenPorContacto,
  tasaRazonable,
  unitsPerUsdDesdePesos,
  yuanDeCompra,
  yuanDeGasto,
  type CambioYuan,
  type ConsumoYuan,
} from "./yuan.service";

/**
 * Tests del saldo de yuanes: cuánto queda, a qué tasa promedio y qué cuenta
 * como gastado. Funciones puras, sin base.
 */

let n = 0;
/** Un cambio cargado ese día; `hora` ordena los del mismo día. */
function cambio(date: string, yuan: number, unitsPerUsd: number, extra: Partial<CambioYuan> = {}): CambioYuan {
  n += 1;
  return { id: `c${n}`, date, createdAt: `${date}T10:00:00Z`, yuan, unitsPerUsd, isInitial: false, ...extra };
}
function consumo(date: string, yuan: number, extra: Partial<ConsumoYuan> = {}): ConsumoYuan {
  n += 1;
  return { tipo: "compra", id: `g${n}`, date, createdAt: `${date}T12:00:00Z`, yuan, ...extra };
}

describe("unitsPerUsdDesdePesos", () => {
  it("1000 ¥ por $220.000 con blue 1500 da 6,8182 ¥/USD, o sea US$146,67", () => {
    const tasa = unitsPerUsdDesdePesos(1000, 220000, 1500);
    assert.equal(round4(tasa), 6.8182);
    assert.equal(round2(costoUsdCambio({ yuan: 1000, unitsPerUsd: tasa })), 146.67);
  });

  it("una tasa absurda (pesos mal leídos) no pasa el control de rango", () => {
    assert.equal(tasaRazonable(unitsPerUsdDesdePesos(1000, 220000, 1705)), true);
    // "220.000" leído como 220:
    assert.equal(tasaRazonable(unitsPerUsdDesdePesos(1000, 220, 1705)), false);
    // blue "1.705" leído como 1,705:
    assert.equal(tasaRazonable(unitsPerUsdDesdePesos(1000, 220000, 1.705)), false);
  });

  it("no acepta ceros ni negativos", () => {
    assert.throws(() => unitsPerUsdDesdePesos(1000, 0, 1500));
    assert.throws(() => unitsPerUsdDesdePesos(1000, 220000, -1));
  });
});

describe("calcularSaldo", () => {
  it("sin cambios cargados no hay saldo ni tasa", () => {
    assert.deepEqual(calcularSaldo([], [consumo("2026-12-01", 100)]), {
      yuan: 0,
      costoUsd: 0,
      unitsPerUsd: null,
      faltantes: [],
      inicial: null,
    });
  });

  it("un cambio pagado en pesos el mismo día, después del saldo inicial, entra al promedio", () => {
    // Como en la base: 1138,21 ¥ a 6,5 de saldo inicial, y después 1000 ¥ por
    // $220.000 con blue 1705 (= 7,75 ¥/USD).
    const inicial = cambio("2026-12-21", 1138.21, 6.5, { isInitial: true, createdAt: "2026-12-21T16:01:43Z" });
    const enPesos = cambio("2026-12-21", 1000, unitsPerUsdDesdePesos(1000, 220000, 1705), {
      createdAt: "2026-12-21T18:00:00Z",
    });
    const saldo = calcularSaldo([inicial, enPesos], []);
    assert.equal(saldo.yuan, 2138.21);
    // 175,1092 + 129,0323 = 304,1415 USD
    assert.equal(saldo.costoUsd, 304.1415);
    assert.equal(saldo.unitsPerUsd, 7.0303);
  });

  it("un cambio con fecha anterior al saldo inicial no suma (ya está dentro de él)", () => {
    const inicial = cambio("2026-12-21", 1138.21, 6.5, { isInitial: true });
    const viejo = cambio("2026-12-20", 1000, 7.75);
    const saldo = calcularSaldo([inicial, viejo], []);
    assert.equal(saldo.yuan, 1138.21);
    assert.equal(saldo.unitsPerUsd, 6.5);
    assert.equal(cuentaParaElSaldo(viejo, cambioInicial([inicial, viejo])), false);
    assert.equal(cuentaParaElSaldo(inicial, inicial), true);
  });

  it("quedan 400 ¥ a 6,8182 y entran 2000 ¥ a 6,7: 2400 ¥ a 6,7194", () => {
    const cambios = [
      cambio("2026-12-01", 400, 6.8182, { isInitial: true }),
      cambio("2026-12-05", 2000, 6.7),
    ];
    const saldo = calcularSaldo(cambios, []);
    assert.equal(saldo.yuan, 2400);
    assert.equal(saldo.unitsPerUsd, 6.7194);
  });

  it("una compra de 500 ¥ cuesta US$74,41 y quedan 1900 ¥ a la misma tasa", () => {
    const cambios = [
      cambio("2026-12-01", 400, 6.8182, { isInitial: true }),
      cambio("2026-12-05", 2000, 6.7),
    ];
    const antes = calcularSaldo(cambios, []);
    assert.equal(round2(500 / antes.unitsPerUsd!), 74.41);

    const despues = calcularSaldo(cambios, [consumo("2026-12-06", 500)]);
    assert.equal(despues.yuan, 1900);
    // Gastar no cambia el promedio.
    assert.equal(despues.unitsPerUsd, 6.7194);
    assert.equal(round2(antes.costoUsd - despues.costoUsd), 74.41);
  });

  it("un gasto saca al promedio del momento, no al del final", () => {
    // 1000 ¥ a 7, se gastan 500 (US$71,43), después entran 1000 a 6.
    const cambios = [cambio("2026-12-01", 1000, 7, { isInitial: true }), cambio("2026-12-10", 1000, 6)];
    const saldo = calcularSaldo(cambios, [consumo("2026-12-05", 500)]);
    assert.equal(saldo.yuan, 1500);
    // Quedan 500 a 7 (71,4286) + 1000 a 6 (166,6667) = 238,0952
    assert.equal(saldo.costoUsd, 238.0952);
    assert.equal(saldo.unitsPerUsd, 6.3);
  });

  it("ordena por fecha aunque se hayan cargado en otro orden", () => {
    const cambios = [cambio("2026-12-10", 1000, 6), cambio("2026-12-01", 1000, 7, { isInitial: true })];
    const saldo = calcularSaldo(cambios, [consumo("2026-12-05", 500)]);
    assert.equal(saldo.unitsPerUsd, 6.3);
  });

  it("lo anterior al saldo inicial no descuenta; el mismo día, solo lo cargado después", () => {
    const inicial = cambio("2026-12-05", 1000, 7, { isInitial: true, createdAt: "2026-12-05T10:00:00Z" });
    const saldo = calcularSaldo(
      [inicial],
      [
        consumo("2026-11-20", 300), // antes: no cuenta
        consumo("2026-12-05", 100, { createdAt: "2026-12-05T09:00:00Z" }), // mismo día, antes: no cuenta
        consumo("2026-12-05", 200, { createdAt: "2026-12-05T11:00:00Z" }), // mismo día, después: cuenta
      ]
    );
    assert.equal(saldo.yuan, 800);
    assert.deepEqual(saldo.faltantes, []);
  });

  it("sin saldo inicial marcado, arranca en el primer cambio", () => {
    const saldo = calcularSaldo([cambio("2026-12-05", 1000, 7)], [consumo("2026-12-01", 999)]);
    assert.equal(saldo.yuan, 1000);
  });

  it("un gasto mayor al saldo deja el saldo en negativo y avisa lo que falta", () => {
    const g = consumo("2026-12-06", 1500, { tipo: "gasto" });
    const saldo = calcularSaldo([cambio("2026-12-01", 1000, 7, { isInitial: true })], [g]);
    assert.equal(saldo.yuan, -500);
    assert.equal(saldo.costoUsd, 0);
    assert.equal(saldo.unitsPerUsd, null);
    assert.deepEqual(saldo.faltantes, [{ tipo: "gasto", id: g.id, date: g.date, faltan: 500 }]);
  });

  it("el cambio siguiente primero cubre lo que faltaba", () => {
    const saldo = calcularSaldo(
      [cambio("2026-12-01", 1000, 7, { isInitial: true }), cambio("2026-12-10", 2000, 6.5)],
      [consumo("2026-12-06", 1500)]
    );
    // De los 2000 nuevos, 500 tapan el agujero: quedan 1500 a 6,5.
    assert.equal(saldo.yuan, 1500);
    assert.equal(saldo.unitsPerUsd, 6.5);
    assert.equal(saldo.faltantes.length, 1);
  });

  it("gastar exactamente todo deja 0 sin faltante", () => {
    const saldo = calcularSaldo([cambio("2026-12-01", 1000, 7, { isInitial: true })], [consumo("2026-12-02", 1000)]);
    assert.equal(saldo.yuan, 0);
    assert.equal(saldo.unitsPerUsd, null);
    assert.deepEqual(saldo.faltantes, []);
  });
});

describe("yuanDeCompra", () => {
  it("una compra suelta suma el total de sus items", () => {
    assert.equal(yuanDeCompra({ isLot: false, lotTotalOriginal: null, items: [{ totalPriceOriginal: 120 }, { totalPriceOriginal: 80 }] }), 200);
  });

  it("un lote cuenta solo su precio total, no las cartas cargadas después", () => {
    assert.equal(
      yuanDeCompra({ isLot: true, lotTotalOriginal: 500, items: [{ totalPriceOriginal: 50 }, { totalPriceOriginal: 50 }] }),
      500
    );
  });
});

describe("yuanDeGasto", () => {
  it("suma el monto y los adicionales en yuanes", () => {
    assert.equal(
      yuanDeGasto({ amount: 300, currency: "CNY", extras: [{ amount: 20, currency: null }, { amount: 30, currency: "CNY" }] }),
      350
    );
  });

  it("un adicional en pesos no saca yuanes; uno en yuanes de un gasto en dólares sí", () => {
    assert.equal(yuanDeGasto({ amount: 300, currency: "CNY", extras: [{ amount: 5000, currency: "ARS" }] }), 300);
    assert.equal(yuanDeGasto({ amount: 40, currency: "USD", extras: [{ amount: 70, currency: "CNY" }] }), 70);
  });
});

describe("resumenPorContacto", () => {
  it("promedia ponderado por contacto y pone primero al que da mejor tasa", () => {
    const r = resumenPorContacto([
      { contact: "Ana", yuan: 1000, unitsPerUsd: 7 },
      { contact: "Ana", yuan: 1000, unitsPerUsd: 6 },
      { contact: "Beto", yuan: 2000, unitsPerUsd: 6.6 },
    ]);
    assert.deepEqual(
      r.map((x) => [x.contacto, x.cambios, x.yuan, x.unitsPerUsd]),
      [
        ["Beto", 1, 2000, 6.6],
        ["Ana", 2, 2000, 6.4615],
      ]
    );
  });
});
