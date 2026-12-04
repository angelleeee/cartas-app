import { test } from "node:test";
import assert from "node:assert/strict";
import { coincideTexto, hayFiltroDeTexto } from "./busqueda.service";

const carta = {
  name: "Julián Álvarez",
  player: "Julián Álvarez",
  sport: "Fútbol",
  set: "Colección Mundial",
  insertName: "Base",
  parallel: null,
};

test("la búsqueda ignora tildes y mayúsculas, en los dos sentidos", () => {
  assert.ok(coincideTexto({ search: "julian alvarez" }, carta));
  assert.ok(coincideTexto({ search: "ÁLVAREZ" }, carta));
  assert.ok(coincideTexto({ search: "coleccion" }, carta));
  assert.ok(coincideTexto({ search: "Julián" }, { ...carta, name: "Julian", player: "Julian" }));
  assert.ok(!coincideTexto({ search: "messi" }, carta));
});

test("filtros: jugador por parte del nombre; los demás completos", () => {
  assert.ok(coincideTexto({ player: "julian", sport: "futbol", set: "coleccion mundial" }, carta));
  assert.ok(!coincideTexto({ insertName: "bas" }, carta));
  assert.ok(!coincideTexto({ parallel: "silver" }, carta));
});

test("sin texto no hay filtro", () => {
  assert.equal(hayFiltroDeTexto({ search: "  " }), false);
  assert.equal(hayFiltroDeTexto({ player: "a" }), true);
});
