import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { antiguedadDe, fechaDeLlegada, situacionDe } from "./antiguedad.service";

const ev = (event: string, date: string) => ({ event, date: new Date(date) });
const HOY = new Date("2026-12-26T15:00:00Z");
const carta = (status: any, compra = "2026-09-01", producto: any = "DISPONIBLE") => ({
  status: producto,
  createdAt: new Date("2026-08-30T15:00:00Z"),
  purchaseItems: [{ status, purchase: { date: new Date(compra) } }],
});

describe("fechaDeLlegada", () => {
  it("sin registro de llegada es null", () => {
    assert.equal(fechaDeLlegada([ev("COMPRADO", "2026-09-01"), ev("RESERVADO", "2026-09-02")]), null);
  });
  it("volver a marcar «Llegó» no reinicia la cuenta", () => {
    const h = [ev("RECIBIDO_DEPOSITO", "2026-11-20"), ev("RECIBIDO_DEPOSITO", "2026-10-01")];
    assert.deepEqual(fechaDeLlegada(h), new Date("2026-10-01"));
  });
  it("si se desmarcó, vale la llegada siguiente", () => {
    const h = [ev("RECIBIDO_DEPOSITO", "2026-10-01"), ev("ENVIADO_DEPOSITO", "2026-10-02"), ev("RECIBIDO_DEPOSITO", "2026-11-20")];
    assert.deepEqual(fechaDeLlegada(h), new Date("2026-11-20"));
    assert.equal(fechaDeLlegada(h.slice(0, 2)), null);
  });
  it("reservar o anular una venta no cambia la llegada", () => {
    const h = [ev("RECIBIDO_DEPOSITO", "2026-10-01"), ev("VENDIDO", "2026-10-05"), ev("VENTA_CANCELADA", "2026-10-09")];
    assert.deepEqual(fechaDeLlegada(h), new Date("2026-10-01"));
  });
});

describe("antiguedadDe", () => {
  it("cuenta desde la llegada, no desde la compra", () => {
    const a = antiguedadDe(carta("RECIBIDO_DEPOSITO"), [ev("RECIBIDO_DEPOSITO", "2026-12-16T18:00:00Z")], HOY);
    assert.equal(a.dias, 10);
    assert.equal(a.desde, "LLEGADA");
  });
  it("los días cambian a la medianoche de Argentina", () => {
    // 01:00 UTC del 26 todavía es 25 a la noche en Argentina.
    const a = antiguedadDe(carta("RECIBIDO_DEPOSITO"), [ev("RECIBIDO_DEPOSITO", "2026-12-26T01:00:00Z")], HOY);
    assert.equal(a.dias, 1);
  });
  it("sin registro de llegada cuenta desde la compra y lo dice", () => {
    const a = antiguedadDe(carta("RECIBIDO_DEPOSITO", "2026-12-01"), [], HOY);
    assert.equal(a.dias, 25);
    assert.equal(a.desde, "COMPRA");
  });
  it("sin compra cuenta desde que se cargó", () => {
    const a = antiguedadDe({ status: "DISPONIBLE", createdAt: new Date("2026-12-24T15:00:00Z"), purchaseItems: [] }, [], HOY);
    assert.deepEqual([a.dias, a.desde], [2, "CARGA"]);
  });
  it("en camino o no llegada no tiene días, aunque esté reservada", () => {
    assert.deepEqual(antiguedadDe(carta("ENVIADO_DEPOSITO", undefined, "RESERVADO"), [], HOY).situacion, "EN_CAMINO");
    const no = antiguedadDe(carta("NO_LLEGADO", undefined, "EN_TRANSITO_DEPOSITO"), [], HOY);
    assert.deepEqual([no.situacion, no.dias], ["NO_LLEGO", null]);
  });
  it("una reservada que ya llegó sigue contando", () => {
    assert.equal(situacionDe(carta("RECIBIDO_DEPOSITO", undefined, "RESERVADO")), "EN_ARGENTINA");
  });
});
