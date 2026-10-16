import { test } from "node:test";
import assert from "node:assert/strict";
import { coincide } from "./wishes.service";

test("coincide sin importar mayúsculas ni acentos", () => {
  assert.ok(coincide({ player: "mbappe", set: null }, { player: "Kylian Mbappé", set: "Prizm" }));
});

test("sin colección pedida sirve cualquier colección", () => {
  assert.ok(coincide({ player: "Messi", set: "" }, { player: "Lionel Messi", set: null }));
});

test("con colección pedida tiene que coincidir también la colección", () => {
  assert.ok(coincide({ player: "Messi", set: "prizm" }, { player: "Lionel Messi", set: "Prizm World Cup" }));
  assert.ok(!coincide({ player: "Messi", set: "Select" }, { player: "Lionel Messi", set: "Prizm" }));
});

test("otro jugador o deseo vacío no coinciden", () => {
  assert.ok(!coincide({ player: "Messi", set: null }, { player: "Neymar", set: null }));
  assert.ok(!coincide({ player: "  ", set: null }, { player: "Neymar", set: null }));
});
