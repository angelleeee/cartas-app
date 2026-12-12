import { test } from "node:test";
import assert from "node:assert/strict";
import { pasaACartasSueltas } from "./lots.service";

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
