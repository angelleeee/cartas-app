// Configuración de la línea de comandos de Prisma (migrate, generate, studio).
// Desde Prisma 7 la URL de la base va acá y no en schema.prisma, y el .env ya
// no se lee solo: dotenv lo carga, sin pisar una DATABASE_URL que ya venga
// definida (así `npm run test:db` puede apuntar a la base de prueba).
import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: env("DATABASE_URL") },
});
