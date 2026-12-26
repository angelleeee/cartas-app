import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parteSinCargar, sumarInmovilizado, type CartaSinVender, type LoteParaCargar } from "./inmovilizado.service";

const carta = (c: Partial<CartaSinVender> = {}): CartaSinVender => ({
  quantity: 1,
  reservadas: 0,
  isGift: false,
  costoUnitarioUsd: 10,
  antiguedad: { situacion: "EN_ARGENTINA", dias: 5 },
  ...c,
});
const lote = (l: Partial<LoteParaCargar> = {}): LoteParaCargar => ({
  situacion: "EN_CAMINO",
  totalUsd: 100,
  cantidad: 10,
  noLlegaron: 0,
  cargadas: 0,
  cargadoUsd: 0,
  envioPorLugarUsd: 0,
  ...l,
});

describe("parteSinCargar", () => {
  it("un lote sin cartas cargadas vale entero, con su envío", () => {
    assert.deepEqual(parteSinCargar(lote({ envioPorLugarUsd: 2 })), { cartas: 10, usd: 120 });
  });
  it("a medio cargar cuenta solo lo que falta", () => {
    assert.deepEqual(parteSinCargar(lote({ cargadas: 4, cargadoUsd: 40 })), { cartas: 6, usd: 60 });
  });
  it("las que no llegaron no suman", () => {
    assert.deepEqual(parteSinCargar(lote({ cargadas: 4, cargadoUsd: 40, noLlegaron: 2 })), { cartas: 4, usd: 40 });
    assert.deepEqual(parteSinCargar(lote({ noLlegaron: 10 })), { cartas: 0, usd: 0 });
  });
  it("completo no deja nada, ni siquiera el redondeo", () => {
    assert.deepEqual(parteSinCargar(lote({ cargadas: 10, cargadoUsd: 99.99 })), { cartas: 0, usd: 0 });
  });
  it("sin cantidad cuenta el precio solo si no se cargó ninguna", () => {
    assert.deepEqual(parteSinCargar(lote({ cantidad: null })), { cartas: 1, usd: 100 });
    assert.deepEqual(parteSinCargar(lote({ cantidad: null, cargadas: 3 })), { cartas: 0, usd: 0 });
  });
});

describe("sumarInmovilizado", () => {
  it("separa en camino, disponible y reservado, y suma todo", () => {
    const r = sumarInmovilizado(
      [carta(), carta({ reservadas: 1 }), carta({ antiguedad: { situacion: "EN_CAMINO", dias: null } })],
      [lote()]
    );
    assert.deepEqual(r.disponible, { cartas: 1, usd: 10 });
    assert.deepEqual(r.reservado, { cartas: 1, usd: 10 });
    assert.deepEqual(r.enCamino, { cartas: 11, usd: 110 });
    assert.deepEqual([r.cartas, r.usd], [13, 130]);
    assert.deepEqual(r.sinCargar, { cartas: 10, usd: 100 });
  });
  it("un producto con stock cuenta sus unidades, partidas entre libres y reservadas", () => {
    const r = sumarInmovilizado([carta({ quantity: 40, reservadas: 15, costoUnitarioUsd: 0.5 })], []);
    assert.deepEqual(r.disponible, { cartas: 25, usd: 12.5 });
    assert.deepEqual(r.reservado, { cartas: 15, usd: 7.5 });
  });
  it("los regalos cuentan como carta pero valen 0", () => {
    const r = sumarInmovilizado([carta({ isGift: true })], []);
    assert.deepEqual([r.cartas, r.usd], [1, 0]);
  });
  it("lo que no llegó va aparte y no suma", () => {
    const r = sumarInmovilizado(
      [carta({ antiguedad: { situacion: "NO_LLEGO", dias: null } })],
      [lote({ situacion: "NO_LLEGO" })]
    );
    assert.deepEqual([r.cartas, r.usd, r.sinCargar.cartas], [0, 0, 0]);
    assert.deepEqual(r.noLlegaron, { cartas: 11, usd: 110 });
  });
  it("viejas: más de 90 días, sin contar las de 90 justos", () => {
    const con = (dias: number, quantity = 1) => carta({ quantity, antiguedad: { situacion: "EN_ARGENTINA", dias } });
    const r = sumarInmovilizado([con(90), con(91), con(200, 3)], []);
    assert.deepEqual(r.viejas, { cartas: 4, usd: 40, productos: 2, dias: 90 });
  });
});
