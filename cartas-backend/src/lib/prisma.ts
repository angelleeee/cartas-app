import { PrismaClient } from "@prisma/client";

// Singleton: evita abrir múltiples pools de conexión en desarrollo
// (ts-node-dev reinicia el proceso pero el módulo puede quedar cacheado).
const globalForPrisma = global as unknown as { prisma: PrismaClient };

export const prisma =
  globalForPrisma.prisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
