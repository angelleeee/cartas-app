# Cartas App

ERP simple para gestionar la compra, envío e inventario de cartas coleccionables (fútbol, básquet, Pokémon, tenis, Fórmula 1, etc.) traídas desde China y vendidas en Argentina.

## Estructura del proyecto

```
cartas-backend/    API en Express + Prisma (PostgreSQL)
cartas-frontend/   SPA en React + Vite + Tailwind
```

## Backend (`cartas-backend`)

- **Stack**: Express, Prisma ORM, PostgreSQL, Zod.
- **Rutas principales**: `products`, `sellers`, `customers`, `purchases`, `orders`, `shipments`, `expenses`, `sales`, `dashboard`, `exchange-rate`, `checklists`, `stats`.

### Configuración

1. Copiá `cartas-backend/.env.example` a `cartas-backend/.env` y completá `DATABASE_URL` con tu conexión a PostgreSQL.
2. Instalá dependencias y aplicá las migraciones:

   ```bash
   cd cartas-backend
   npm install
   npx prisma migrate deploy
   npm run dev
   ```

   El servidor queda escuchando en `http://localhost:4000` (configurable con `PORT`).

> **Windows + PostgreSQL local**: si `prisma migrate` falla con un error de autenticación, el servicio de PostgreSQL puede tener una contraseña distinta a la del `.env`. El script `reset-postgres-password.ps1` (correr como Administrador) resetea la contraseña del usuario `postgres` a `postgres` y crea la base `cartas_db` si no existe.

## Frontend (`cartas-frontend`)

- **Stack**: React 19, React Router, Vite, Tailwind CSS, Recharts.
- Proxea `/api` hacia `http://localhost:4000` (ver `vite.config.ts`).

### Configuración

```bash
cd cartas-frontend
npm install
npm run dev
```

La app queda disponible en `http://localhost:5173`.

### Páginas

Dashboard, Estadísticas, Inventario, Compras, Envíos, Ventas, Gastos, Vendedores, Clientes.

## Funcionalidad destacada

- **Compras**: carga rápida de cartas por vendedor/tanda, con selectores contextuales de colección/insert/paralela basados en un checklist de referencia, y categoría fija (Fútbol, Básquet, Pokémon, Tenis, Fórmula 1, Otros).
- **Inventario**: filtro por tipo, estado, jugador, categoría, colección, insert y paralela.
- **Estadísticas**: resumen mensual de compras, ventas, gastos y ganancia neta.
