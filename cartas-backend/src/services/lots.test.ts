import { test } from "node:test";
import assert from "node:assert/strict";
import { round4 } from "./currency.service";
import { pasaACartasSueltas, precioDeLote, totalesDeLote } from "./lots.service";

const lote = { lotSet: null, lotQuantity: 3, lotMissingQty: 0, lotDisassembledAt: null, cargadas: 2 };

test("un lote sin detalle pasa a cartas sueltas al cargar la última", () => {
  assert.ok(pasaACartasSueltas(lote, { ...lote, cargadas: 3 }));
  assert.ok(pasaACartasSueltas(lote, { ...lote, lotMissingQty: 1 })); // la última no llegó
  assert.ok(!pasaACartasSueltas({ ...lote, cargadas: 1 }, lote)); // todavía falta una
});

test("un lote completo (con colección) sigue siendo lote", () => {
  const completo = { ...lote, lotSet: "Prizm 2022" };
  assert.ok(!pasaACartasSueltas(completo, { ...completo, cargadas: 3 }));
});

test("no toca los que ya estaban completos, sin cartas o sin cantidad", () => {
  const lleno = { ...lote, cargadas: 3 };
  assert.ok(!pasaACartasSueltas(lleno, lleno));
  assert.ok(!pasaACartasSueltas({ ...lote, cargadas: 0 }, { ...lote, cargadas: 0, lotMissingQty: 3 }));
  assert.ok(!pasaACartasSueltas({ ...lote, lotQuantity: null }, { ...lote, lotQuantity: null, cargadas: 3 }));
});

// ---- Precio de un lote (repartirLote) ----

const sumaLote = (xs: number[]) => round4(xs.reduce((a, b) => a + b, 0));

test("el precio del lote se divide por la cantidad comprada, aunque falten cartas", () => {
  // Lote de 10 cartas a 100: llegaron 8 y 2 se anotaron como faltantes
  // (lotMissingQty = 2). Cada carta vale 10, no 100 / 8.
  const { unit, completo } = precioDeLote(100, 8, 10);
  assert.equal(unit, 10);
  assert.equal(completo, false);
  const totales = totalesDeLote(100, [1, 1, 1, 1, 1, 1, 1, 1], 10);
  assert.deepEqual(totales, [10, 10, 10, 10, 10, 10, 10, 10]);
  // La parte de las que faltan (20) queda sin asignar.
  assert.equal(sumaLote(totales), 80);
});

test("con el lote completo, la última carta absorbe la diferencia", () => {
  const totales = totalesDeLote(100, [1, 1, 1], 3).map(round4);
  assert.deepEqual(totales, [33.33, 33.33, 33.34]);
  assert.equal(sumaLote(totales), 100);
});

test("si faltan cartas por cargar, nadie absorbe la diferencia todavía", () => {
  // 100 / 3 = 33.33 (truncado a centavos), 2 cargadas de 3.
  assert.deepEqual(totalesDeLote(100, [1, 1], 3), [33.33, 33.33]);
});

test("una carta con varias unidades paga por cada una", () => {
  const totales = totalesDeLote(50, [2, 3], 5);
  assert.deepEqual(totales, [20, 30]);
});

test("un lote viejo sin cantidad se divide por las cartas cargadas", () => {
  const { unit, completo } = precioDeLote(90, 3, null);
  assert.equal(unit, 30);
  assert.equal(completo, true);
});

test("un lote de una sola carta se lleva el precio entero", () => {
  assert.deepEqual(totalesDeLote(12.99, [1], 1), [12.99]);
});
