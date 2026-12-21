import { test } from "node:test";
import assert from "node:assert/strict";
import { PurchaseItemStatus } from "../generated/prisma/client";
import { yaLlego } from "./llegadas.service";

const compra = (status: PurchaseItemStatus, fecha = "2026-12-01") => ({ status, purchase: { date: new Date(fecha) } });

test("una carta reservada llegó o no según su compra", () => {
  assert.ok(yaLlego({ status: "RESERVADO", purchaseItems: [compra("RECIBIDO_DEPOSITO")] }));
  for (const status of ["COMPRADO", "PAGADO", "ENVIADO_DEPOSITO", "NO_LLEGADO", "ENVIADO_ARGENTINA"] as const) {
    assert.ok(!yaLlego({ status: "RESERVADO", purchaseItems: [compra(status)] }), status);
  }
});

test("con varias compras manda la más nueva, como en Inventario", () => {
  const purchaseItems = [compra("RECIBIDO_DEPOSITO", "2026-10-01"), compra("COMPRADO", "2026-12-01")];
  assert.ok(!yaLlego({ status: "EN_TRANSITO_DEPOSITO", purchaseItems }));
});

test("lo cargado a mano, por su propio estado", () => {
  assert.ok(yaLlego({ status: "DISPONIBLE", purchaseItems: [] }));
  assert.ok(!yaLlego({ status: "EN_TRANSITO_ARGENTINA", purchaseItems: [] }));
});
