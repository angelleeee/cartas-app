import { NextFunction, Request, Response } from "express";
import { Prisma } from "../generated/prisma/client";

/** Crea un Error con un código de estado HTTP para devolver respuestas claras. */
export function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

export function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<any>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

/**
 * Errores de Prisma que en realidad son un problema del pedido, no del
 * servidor. El mensaje crudo de Prisma ("No Product found") no sirve para
 * mostrar en pantalla, así que se traduce.
 */
const POR_CODIGO_PRISMA: Record<string, { status: number; message: string }> = {
  P2025: { status: 404, message: "No se encontró lo que buscabas: puede que ya se haya borrado." },
  P2002: { status: 409, message: "Ya existe un registro con ese dato." },
  P2003: { status: 409, message: "No se puede: hay otros registros que dependen de este." },
};

/**
 * Traduce cualquier error a una respuesta HTTP:
 * - lo lanzado a propósito con httpError conserva su código y su mensaje;
 * - los errores conocidos de Prisma se traducen a 404 / 409;
 * - un cuerpo con formato inesperado es 400;
 * - todo lo demás es un bug o algo caído: 500, con el detalle SOLO en el log
 *   del servidor. Antes todo salía como 400, así que una caída de la base se
 *   reportaba como "tu pedido está mal" y filtraba el error interno a la UI.
 */
export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (typeof err?.statusCode === "number") {
    return res.status(err.statusCode).json({ error: err.message });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    const conocido = POR_CODIGO_PRISMA[err.code];
    if (conocido) {
      console.error(err);
      return res.status(conocido.status).json({ error: conocido.message });
    }
  }

  if (err instanceof Prisma.PrismaClientValidationError) {
    console.error(err);
    return res.status(400).json({ error: "Los datos enviados no tienen el formato que espera la base." });
  }

  console.error(err);
  res.status(500).json({ error: "Error inesperado en el servidor. Mirá la consola de la API." });
}
