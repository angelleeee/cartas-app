import { test } from "node:test";
import assert from "node:assert/strict";
import { round4 } from "./currency.service";
import { pasaACartasSueltas, precioDeLote, repartirEnvioEntreCartas, totalesDeLote } from "./lots.service";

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

// ---- Reparto de un envío entre cartas (Recalcular y envío marítimo) ----

const montos = (r: { assignedCostUsd: number }[]) => r.map((p) => p.assignedCostUsd);

test("un envío entre cartas sueltas suma exactamente el total", () => {
  const peso = new Map([["a", 1], ["b", 1], ["c", 1]]);
  const partes = repartirEnvioEntreCartas(peso, 3, 10);
  assert.deepEqual(montos(partes), [3.3333, 3.3333, 3.3334]);
  assert.equal(sumaLote(montos(partes)), 10);
});

test("por cantidad: una carta con 2 unidades paga el doble", () => {
  const partes = repartirEnvioEntreCartas(new Map([["a", 2], ["b", 1]]), 3, 9);
  assert.deepEqual(partes, [
    { productId: "a", assignedCostUsd: 6 },
    { productId: "b", assignedCostUsd: 3 },
  ]);
});

test("un lote con cartas sin cargar: la parte de las que faltan queda sin asignar", () => {
  // Envío de 12 USD: 2 cartas sueltas + un lote de 10 con solo 4 cargadas.
  // Cada carta vale 1; se asignan 6 (2 sueltas + 4 del lote), quedan 6 sin asignar.
  const peso = new Map([["s1", 1], ["s2", 1], ["l1", 1], ["l2", 1], ["l3", 1], ["l4", 1]]);
  const partes = repartirEnvioEntreCartas(peso, 12, 12);
  assert.deepEqual(montos(partes), [1, 1, 1, 1, 1, 1]);
});

test("con cartas sin cargar, lo asignado también suma exacto", () => {
  // 10 USD, 3 de 7 cargadas: se asignan 10 × 3/7 = 4.2857 y suman eso.
  const partes = repartirEnvioEntreCartas(new Map([["a", 1], ["b", 1], ["c", 1]]), 7, 10);
  assert.equal(sumaLote(montos(partes)), 4.2857);
});

test("sin cartas o sin peso no reparte nada", () => {
  assert.deepEqual(repartirEnvioEntreCartas(new Map(), 5, 10), []);
  assert.deepEqual(repartirEnvioEntreCartas(new Map([["a", 1]]), 0, 10), []);
});

test("una sola carta se lleva el envío entero", () => {
  assert.deepEqual(repartirEnvioEntreCartas(new Map([["a", 3]]), 3, 7.1234), [{ productId: "a", assignedCostUsd: 7.1234 }]);
});
