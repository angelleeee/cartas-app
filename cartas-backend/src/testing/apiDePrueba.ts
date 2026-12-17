/**
 * Para los tests de integración (*.dbtest.ts): la API de verdad (crearApp)
 * escuchando en un puerto libre, con una clave de prueba y ya logueada, sobre
 * la base de prueba. Se corren con `npm run test:db`.
 */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { validarBaseDePrueba } from "./baseDePrueba";

// Antes de cargar Prisma: si DATABASE_URL no es una base de prueba, se corta
// acá. (Prisma no pisa una variable que ya está en el entorno, así que no
// llega a leer la del .env.)
validarBaseDePrueba(process.env.DATABASE_URL, undefined);
if (process.env.TEST_DATABASE_URL !== process.env.DATABASE_URL) {
  throw new Error("Corré los tests de integración con `npm run test:db`.");
}

// Recién ahora: la app importa el cliente de Prisma.
const { crearApp } = require("../app") as typeof import("../app");
const { prisma } = require("../lib/prisma") as typeof import("../lib/prisma");
const { secretoDeFirma } = require("../lib/auth") as typeof import("../lib/auth");

export { prisma };

export const CLAVE_DE_PRUEBA = "clave-de-prueba";

export interface Respuesta<T = any> {
  status: number;
  body: T;
}

export interface ApiDePrueba {
  /** Dirección de la API, para pedir algo sin la sesión. */
  url: string;
  get<T = any>(ruta: string): Promise<Respuesta<T>>;
  post<T = any>(ruta: string, body?: unknown): Promise<Respuesta<T>>;
  put<T = any>(ruta: string, body?: unknown): Promise<Respuesta<T>>;
  delete<T = any>(ruta: string): Promise<Respuesta<T>>;
  cerrar(): Promise<void>;
}

/** Levanta la API, entra con la clave de prueba y devuelve un cliente con la sesión. */
export async function levantarApi(): Promise<ApiDePrueba> {
  const app = crearApp({ clave: CLAVE_DE_PRUEBA, secreto: secretoDeFirma(CLAVE_DE_PRUEBA) });
  const server: Server = await new Promise((ok) => {
    const s = app.listen(0, () => ok(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function pedir(metodo: string, ruta: string, body?: unknown, token?: string): Promise<Respuesta> {
    const r = await fetch(base + ruta, {
      method: metodo,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const texto = await r.text();
    return { status: r.status, body: texto ? JSON.parse(texto) : null };
  }

  const login = await pedir("POST", "/auth/login", { password: CLAVE_DE_PRUEBA });
  if (login.status !== 200) throw new Error(`No se pudo entrar con la clave de prueba (${login.status}).`);
  const token: string = login.body.token;

  return {
    url: base,
    get: (ruta) => pedir("GET", ruta, undefined, token),
    post: (ruta, body = {}) => pedir("POST", ruta, body, token),
    put: (ruta, body = {}) => pedir("PUT", ruta, body, token),
    delete: (ruta) => pedir("DELETE", ruta, undefined, token),
    cerrar: () => new Promise((ok, mal) => server.close((e) => (e ? mal(e) : ok()))),
  };
}

/** Deja la base de prueba vacía (todas las tablas menos las migraciones). */
export async function vaciarBase() {
  // Última comprobación, ya conectados: la base tiene que ser una de prueba.
  const [{ base }] = await prisma.$queryRaw<{ base: string }[]>`SELECT current_database() AS base`;
  if (!base.endsWith("_test")) throw new Error(`Conectado a "${base}", que no es una base de prueba. No se borra nada.`);
  const tablas = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tablas.length === 0) return;
  const lista = tablas.map((t) => `"public"."${t.tablename.replace(/"/g, '""')}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${lista} RESTART IDENTITY CASCADE`);
}
