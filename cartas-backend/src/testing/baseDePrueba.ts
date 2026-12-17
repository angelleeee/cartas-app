/**
 * La base de los tests de integración (`npm run test:db`). Nunca puede ser la
 * real: estos tests la borran entera antes de cada caso.
 *
 * Reglas (si alguna no se cumple, no se corre nada):
 * - Tiene que venir de TEST_DATABASE_URL, no del DATABASE_URL del .env.
 * - El nombre de la base termina en "_test".
 * - No es cartas_db, ni la misma base que DATABASE_URL.
 */
export function validarBaseDePrueba(urlPrueba: string | undefined, urlReal: string | undefined): string {
  if (!urlPrueba?.trim()) {
    throw new Error(
      "Falta TEST_DATABASE_URL (por ejemplo postgresql://postgres:clave@localhost:5432/cartas_test). " +
        "Los tests de integración nunca usan la base de DATABASE_URL."
    );
  }
  const prueba = partes(urlPrueba);
  if (!prueba.base.endsWith("_test")) {
    throw new Error(`La base de prueba tiene que terminar en "_test" (es "${prueba.base}"). No se corre nada.`);
  }
  if (prueba.base === "cartas_db") throw new Error("La base de prueba no puede ser cartas_db.");
  if (urlReal?.trim()) {
    const real = partes(urlReal);
    if (real.base === prueba.base && real.host === prueba.host && real.port === prueba.port) {
      throw new Error("TEST_DATABASE_URL apunta a la misma base que DATABASE_URL. No se corre nada.");
    }
  }
  return urlPrueba;
}

/** Nombre de la base de una URL de Postgres (sin el "?schema=..."). */
export function nombreDeBase(url: string): string {
  return partes(url).base;
}

function partes(url: string) {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error("La URL de la base no es válida.");
  }
  return {
    base: decodeURIComponent(u.pathname.replace(/^\//, "")),
    host: u.hostname.toLowerCase().replace(/^127\.0\.0\.1$|^::1$|^\[::1\]$/, "localhost"),
    port: u.port || "5432",
  };
}
