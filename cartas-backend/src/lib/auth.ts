import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Login con una sola clave (APP_PASSWORD en .env). Al entrar se entrega un
 * token firmado que el navegador manda en cada pedido
 * (`Authorization: Bearer <token>`). No se guarda nada en la base: el token
 * lleva su vencimiento adentro y la firma prueba que lo emitió esta API.
 *
 * Formato: base64url({"exp":<ms>}) + "." + base64url(HMAC-SHA256 del primero).
 */

/** Cuánto dura una sesión: 30 días, para no tener que entrar seguido desde el celular. */
export const DURACION_SESION_MS = 30 * 24 * 60 * 60 * 1000;

const b64url = (buf: Buffer) => buf.toString("base64url");
const firmar = (datos: string, secreto: string) => b64url(createHmac("sha256", secreto).update(datos).digest());

/**
 * El secreto con el que se firman los tokens: AUTH_SECRET si está, si no uno
 * derivado de la clave. Así, cambiar la clave cierra todas las sesiones abiertas.
 */
export function secretoDeFirma(clave: string, authSecret?: string) {
  return authSecret || createHmac("sha256", "cartas-auth").update(clave).digest("hex");
}

export function crearToken(secreto: string, ahora = Date.now(), duracion = DURACION_SESION_MS) {
  const exp = ahora + duracion;
  const datos = b64url(Buffer.from(JSON.stringify({ exp })));
  return { token: `${datos}.${firmar(datos, secreto)}`, expiresAt: new Date(exp).toISOString() };
}

/** true si el token lo firmó esta API y todavía no venció. */
export function tokenValido(token: string | undefined, secreto: string, ahora = Date.now()) {
  if (!token) return false;
  const [datos, firma, ...resto] = token.split(".");
  if (!datos || !firma || resto.length > 0) return false;
  if (!mismoTexto(firma, firmar(datos, secreto))) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(datos, "base64url").toString("utf8"));
    return typeof exp === "number" && exp > ahora;
  } catch {
    return false;
  }
}

/** Compara la clave tipeada con la de .env sin revelar por el tiempo cuántas letras coinciden. */
export function claveCorrecta(intento: unknown, clave: string) {
  return typeof intento === "string" && mismoTexto(intento, clave);
}

function mismoTexto(a: string, b: string) {
  // Se comparan los hash: tienen siempre el mismo largo, y timingSafeEqual lo exige.
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Freno a quien prueba claves: después de `maximo` intentos fallidos desde una
 * misma IP, se rechazan los siguientes hasta que pase `ventanaMs`.
 */
export function crearLimiteDeIntentos(maximo = 10, ventanaMs = 15 * 60 * 1000) {
  const fallos = new Map<string, { cantidad: number; desde: number }>();
  return {
    bloqueado(ip: string, ahora = Date.now()) {
      const f = fallos.get(ip);
      if (!f) return false;
      if (ahora - f.desde > ventanaMs) {
        fallos.delete(ip);
        return false;
      }
      return f.cantidad >= maximo;
    },
    fallo(ip: string, ahora = Date.now()) {
      const f = fallos.get(ip);
      if (!f || ahora - f.desde > ventanaMs) fallos.set(ip, { cantidad: 1, desde: ahora });
      else f.cantidad++;
    },
    exito(ip: string) {
      fallos.delete(ip);
    },
  };
}
