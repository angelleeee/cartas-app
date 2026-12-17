import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { claveCorrecta, crearLimiteDeIntentos, crearToken, secretoDeFirma, tokenValido } from "./auth";

const SECRETO = "secreto-de-prueba";

describe("tokens de sesión", () => {
  it("un token recién creado es válido", () => {
    const { token } = crearToken(SECRETO);
    assert.ok(tokenValido(token, SECRETO));
  });

  it("vence después de la duración", () => {
    const ahora = Date.UTC(2026, 0, 1);
    const { token, expiresAt } = crearToken(SECRETO, ahora, 1000);
    assert.equal(expiresAt, new Date(ahora + 1000).toISOString());
    assert.ok(tokenValido(token, SECRETO, ahora + 999));
    assert.ok(!tokenValido(token, SECRETO, ahora + 1000));
  });

  it("no sirve con otro secreto (otra clave)", () => {
    const { token } = crearToken(SECRETO);
    assert.ok(!tokenValido(token, "otro"));
  });

  it("no se puede estirar el vencimiento a mano", () => {
    const { token } = crearToken(SECRETO, Date.UTC(2026, 0, 1), 1000);
    const [, firma] = token.split(".");
    const trucho = Buffer.from(JSON.stringify({ exp: Date.UTC(2099, 0, 1) })).toString("base64url");
    assert.ok(!tokenValido(`${trucho}.${firma}`, SECRETO, Date.UTC(2026, 0, 1)));
  });

  it("rechaza vacíos y basura", () => {
    for (const t of [undefined, "", "abc", "a.b", "a.b.c", "..", "x.".repeat(3)]) assert.ok(!tokenValido(t, SECRETO));
  });

  it("cambiar la clave cambia el secreto (cierra las sesiones)", () => {
    assert.notEqual(secretoDeFirma("clave-uno"), secretoDeFirma("clave-dos"));
    assert.equal(secretoDeFirma("clave-uno"), secretoDeFirma("clave-uno"));
    assert.equal(secretoDeFirma("clave-uno", "fijo"), "fijo");
  });
});

describe("claveCorrecta", () => {
  it("solo acepta la clave exacta", () => {
    assert.ok(claveCorrecta("mi clave larga", "mi clave larga"));
    assert.ok(!claveCorrecta("mi clave larg", "mi clave larga"));
    assert.ok(!claveCorrecta("MI CLAVE LARGA", "mi clave larga"));
    assert.ok(!claveCorrecta(undefined, "mi clave larga"));
    assert.ok(!claveCorrecta(123, "mi clave larga"));
  });
});

describe("límite de intentos", () => {
  it("bloquea después de N fallos y se libera al pasar la ventana", () => {
    const l = crearLimiteDeIntentos(3, 1000);
    for (let i = 0; i < 3; i++) l.fallo("ip", 0);
    assert.ok(l.bloqueado("ip", 10));
    assert.ok(!l.bloqueado("otra-ip", 10));
    assert.ok(!l.bloqueado("ip", 1001));
  });

  it("un acierto borra los fallos", () => {
    const l = crearLimiteDeIntentos(2, 1000);
    l.fallo("ip", 0);
    l.exito("ip");
    l.fallo("ip", 1);
    assert.ok(!l.bloqueado("ip", 2));
  });
});
