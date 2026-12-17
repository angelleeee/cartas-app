import { NextFunction, Request, Response, Router } from "express";
import { claveCorrecta, crearLimiteDeIntentos, crearToken, tokenValido } from "../lib/auth";

export interface ConfigAuth {
  clave: string;
  secreto: string;
}

/** Rutas que se pueden usar sin haber entrado. */
const PUBLICAS = new Set(["/health", "/auth/login"]);

const tokenDelPedido = (req: Request) => {
  const h = req.headers.authorization;
  return h?.startsWith("Bearer ") ? h.slice(7) : undefined;
};

/** Todo pedido, salvo los públicos, necesita un token válido. */
export function exigirSesion({ secreto }: ConfigAuth) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method === "OPTIONS" || PUBLICAS.has(req.path)) return next();
    if (tokenValido(tokenDelPedido(req), secreto)) return next();
    res.status(401).json({ error: "Tu sesión venció o no iniciaste sesión. Volvé a entrar." });
  };
}

/**
 * POST /auth/login { password } -> { token, expiresAt }
 * GET  /auth/me                  -> { ok: true } si la sesión sigue vigente
 */
export function authRouter({ clave, secreto }: ConfigAuth) {
  const router = Router();
  const intentos = crearLimiteDeIntentos();

  router.post("/login", (req, res) => {
    const ip = req.ip ?? "desconocida";
    if (intentos.bloqueado(ip)) {
      return res.status(429).json({ error: "Demasiados intentos. Esperá unos minutos y probá de nuevo." });
    }
    if (!claveCorrecta(req.body?.password, clave)) {
      intentos.fallo(ip);
      return res.status(401).json({ error: "Clave incorrecta." });
    }
    intentos.exito(ip);
    res.json(crearToken(secreto));
  });

  router.get("/me", (_req, res) => res.json({ ok: true }));

  return router;
}
