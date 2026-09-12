# Cartas Backend

API REST (Node + TypeScript + Express + Prisma + PostgreSQL) para reemplazar el Excel de gestión de cartas coleccionables.

## Instalación

```bash
npm install
cp .env.example .env   # completar DATABASE_URL con tu Postgres
npx prisma migrate dev --name init
npm run dev
```

La API queda en `http://localhost:4000`.

> Nota: en este entorno no pude ejecutar `prisma generate` porque no tiene salida
> de red a `binaries.prisma.sh` (descarga el motor de Prisma). Corriendo esto en tu
> máquina local funciona normal — es el primer paso después de `npm install`.

## Estructura

```
prisma/schema.prisma     modelo de datos completo
src/
  lib/prisma.ts          cliente Prisma singleton
  services/
    currency.service.ts     conversión de moneda a USD
    distribution.service.ts distribución de gastos de envío + costo real (el corazón del sistema)
    sales.service.ts        registrar venta: congela costo real, calcula ganancia/margen
  routes/                un router por entidad
  server.ts              arma la app Express
```

## Cómo funciona la distribución de costos (según lo que me confirmaste)

- **Envío DEPOSITO** (Card Hobby → depósito en China): se distribuye automáticamente
  `POR_CANTIDAD` — el monto total del envío se divide por la cantidad de cartas del
  pedido. Pasa solo, no hace falta tocar nada (`shipment.autoDistribute = true` por defecto).
- **Envío INTERNACIONAL** (Marítima/Aérea, depósito → Argentina): **no se distribuye
  por defecto**, queda registrado como gasto general del negocio. Si en algún momento
  querés repartirlo entre productos, `POST /shipments/:id/distribute` con
  `{ "force": true, "method": "POR_VALOR" }` (o `POR_PESO` / `MANUAL`).

`calcularCostoReal(productId)` en `distribution.service.ts` junta: precio de compra en
USD + parte del envío DEPOSITO distribuido + gastos específicos del producto. Ese valor
es el que usa `sales.service.ts` para calcular ganancia y margen al vender, y queda
"congelado" en la venta (`costRealUsdSnapshot`) para que un cambio posterior en un envío
no altere ventas ya cerradas.

## Endpoints principales

| Método | Ruta | Uso |
|---|---|---|
| GET/POST | `/products` | inventario / alta de producto |
| GET | `/sellers/:id` | perfil de vendedor con historial y totales |
| POST | `/purchases` | registrar una compra completa (crea producto si hace falta) |
| GET | `/orders` | pedidos con totales calculados |
| POST | `/shipments/:id/distribute` | dispara/recalcula la distribución de un envío |
| POST | `/sales` | registrar venta (descuenta stock, calcula ganancia) |
| GET | `/dashboard/summary` | cards del dashboard |
| GET | `/dashboard/rentabilidad?desde=&hasta=` | rentabilidad por período |

## Siguiente paso sugerido

Con este backend anda para probar con Postman/Insomnia o un cliente HTTP. Cuando quieras,
seguimos con el frontend en React + TypeScript + Tailwind conectado a esta misma API.
