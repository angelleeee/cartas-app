import { test } from "node:test";
import assert from "node:assert/strict";
import { ajustarPagina, leerPagina, paginado, pidePagina } from "./paginacion";
import { normalizarCardhobbyId } from "./cardhobby";

test("leerPagina: valores por defecto y límites", () => {
  assert.deepEqual(leerPagina({}), { page: 1, pageSize: 50, skip: 0, take: 50 });
  assert.deepEqual(leerPagina({ page: "3", pageSize: "25" }), { page: 3, pageSize: 25, skip: 50, take: 25 });
  assert.equal(leerPagina({ page: "0" }).page, 1);
  assert.equal(leerPagina({ page: "abc" }).page, 1);
  assert.equal(leerPagina({ pageSize: "5000" }).pageSize, 200);
  assert.equal(leerPagina({ pageSize: "-1" }).pageSize, 50);
});

test("pidePagina solo con page en la consulta", () => {
  assert.equal(pidePagina({}), false);
  assert.equal(pidePagina({ page: "1" }), true);
});

test("ajustarPagina lleva una página pasada del final a la última", () => {
  const p = leerPagina({ page: "9", pageSize: "50" });
  assert.deepEqual(ajustarPagina(p, 120), { page: 3, pageSize: 50, skip: 100, take: 50 });
  assert.equal(ajustarPagina(p, 0).page, 1);
  assert.equal(ajustarPagina(leerPagina({ page: "2" }), 120).page, 2);
});

test("paginado arma la respuesta", () => {
  const p = leerPagina({ page: "2", pageSize: "25" });
  assert.deepEqual(paginado(["a"], 26, p, { extra: 1 }), { items: ["a"], total: 26, page: 2, pageSize: 25, extra: 1 });
});

test("normalizarCardhobbyId acepta número o link del perfil", () => {
  assert.equal(normalizarCardhobbyId(" 464532 "), "464532");
  assert.equal(
    normalizarCardhobbyId("https://www.cardhobby.com.cn/market/search?sellerId=464532&statusType=Selling&sortingtype=1"),
    "464532"
  );
  assert.equal(normalizarCardhobbyId(""), null);
  assert.equal(normalizarCardhobbyId(null), null);
  assert.throws(() => normalizarCardhobbyId("保嘉拍卖宁动店"));
});
