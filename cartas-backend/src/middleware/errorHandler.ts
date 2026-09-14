import { NextFunction, Request, Response } from "express";

/** Crea un Error con un código de estado HTTP para devolver respuestas claras. */
export function httpError(statusCode: number, message: string) {
  return Object.assign(new Error(message), { statusCode });
}

export function asyncHandler(fn: (req: Request, res: Response, next: NextFunction) => Promise<any>) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  console.error(err);
  const status = err.statusCode ?? 400;
  res.status(status).json({ error: err.message ?? "Error inesperado" });
}
