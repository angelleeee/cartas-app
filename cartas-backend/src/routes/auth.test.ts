import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";

import { crearApp } from "../app";

/**
 * La app de verdad en un puerto libre. Solo se usan rutas que no tocan la
 * base (/health, /auth y el rechazo sin sesión, que corta antes de llegar al
 * router), así que corre sin PostgreSQL.
 */
const CLAVE = "clave-de-prueba";
let server: Server;
let base = "";

before(async () => {
  server = crearApp({ clave: CLAVE, secreto: "secreto-de-prueba" }).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

const login = (password: unknown) =>
  fetch(`${base}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });

describe("login de la API", () => {
  it("/health responde sin sesión", async () => {
    const r = await fetch(`${base}/health`);
    assert.equal(r.status, 200);
  });

  it("sin token, el resto de la API responde 401", async () => {
    for (const ruta of ["/products", "/sales", "/auth/me"]) {
      const r = await fetch(`${base}${ruta}`);
      assert.equal(r.status, 401, ruta);
    }
  });

  it("con un token inventado también es 401", async () => {
    const r = await fetch(`${base}/auth/me`, { headers: { Authorization: "Bearer abc.def" } });
    assert.equal(r.status, 401);
  });

  it("clave incorrecta: 401 y sin token", async () => {
    const r = await login("otra cosa");
    assert.equal(r.status, 401);
    assert.equal(((await r.json()) as { token?: string }).token, undefined);
  });

  it("clave correcta: devuelve un token que abre la API", async () => {
    const r = await login(CLAVE);
    assert.equal(r.status, 200);
    const { token, expiresAt } = (await r.json()) as { token?: string; expiresAt?: string };
    assert.ok(token && expiresAt);
    const me = await fetch(`${base}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(me.status, 200);
  });

  it("después de muchos intentos fallidos, frena", async () => {
    let ultimo = 0;
    for (let i = 0; i < 12; i++) ultimo = (await login("mal")).status;
    assert.equal(ultimo, 429);
  });
});
