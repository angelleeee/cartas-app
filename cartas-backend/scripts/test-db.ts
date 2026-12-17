/**
 * npm run test:db -> tests de integración contra una base PostgreSQL de prueba.
 *
 * 1. Toma TEST_DATABASE_URL (del entorno o del .env) y se niega a seguir si
 *    no es una base "_test" distinta de la de DATABASE_URL.
 * 2. Le pregunta a Prisma a qué base se conectaría y vuelve a comprobarlo:
 *    recién ahí la resetea (borra todo y aplica las migraciones desde cero).
 * 3. Corre src/**\/*.dbtest.ts de a un archivo (comparten la base).
 *
 * DATABASE_URL se pisa con la base de prueba solo para los procesos que lanza
 * este script; el .env no se toca.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
import { nombreDeBase, validarBaseDePrueba } from "../src/testing/baseDePrueba";

const delEnv = existsSync(".env") ? parse(readFileSync(".env")) : {};
let url: string;
try {
  url = validarBaseDePrueba(
    process.env.TEST_DATABASE_URL ?? delEnv.TEST_DATABASE_URL,
    process.env.DATABASE_URL ?? delEnv.DATABASE_URL
  );
} catch (e) {
  console.error(`\n✖ ${(e as Error).message}\n`);
  process.exit(1);
}
const base = nombreDeBase(url);

const env: NodeJS.ProcessEnv = {
  ...process.env,
  DATABASE_URL: url,
  TEST_DATABASE_URL: url,
  NODE_ENV: "test",
  GOOGLE_SCRIPT_URL: "", // nunca exportar a Sheets desde los tests
};

function correr(comando: string, args: string[], capturar = false) {
  const r = spawnSync(comando, args, {
    env,
    // npx en Windows es un .cmd y necesita la consola; node no (y su ruta
    // puede tener espacios, como "C:\Program Files\nodejs\node.exe").
    shell: process.platform === "win32" && comando === "npx",
    encoding: "utf8",
    stdio: capturar ? "pipe" : "inherit",
  });
  if (r.error) throw r.error;
  return { codigo: r.status ?? 1, salida: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

// Antes de borrar nada: ¿a qué base apunta Prisma de verdad? (migrate status
// solo lee; si la base todavía no existe falla, pero igual dice cuál es.)
const estado = correr("npx", ["prisma", "migrate", "status"], true);
const apunta = /PostgreSQL database "([^"]+)"/.exec(estado.salida)?.[1];
if (apunta !== base) {
  console.error(
    `\n✖ Prisma iba a usar la base "${apunta ?? "?"}" y la de prueba es "${base}". No se resetea nada.\n`
  );
  process.exit(1);
}

console.log(`\n▶ Base de prueba: ${base}. Reseteando (migraciones desde cero)...\n`);
if (correr("npx", ["prisma", "migrate", "reset", "--force", "--skip-seed", "--skip-generate"]).codigo !== 0) {
  process.exit(1);
}

const tests = correr(process.execPath, [
  "--require",
  "ts-node/register/transpile-only",
  "--test",
  "--test-concurrency=1",
  "src/**/*.dbtest.ts",
]);
process.exit(tests.codigo);
